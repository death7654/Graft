//! Compiles and runs generated code with a tool installed on this machine. No shell is involved.
use std::io::{Read, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

const CAP: usize = 64 * 1024;
/// Bumped by Stop; a run ends when the number changes under it.
pub static STOP: AtomicU64 = AtomicU64::new(0);
pub type Live = std::sync::Arc<dyn Fn(&str) + Send + Sync>;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunRequest {
    pub code: String,
    pub entry: String,
    pub project: bool,
    pub command: String,
    pub flags: Vec<String>,
    pub libs: Vec<String>,
    pub compiled: bool,
    pub stdin: String,
    pub timeout_secs: u64,
    pub extra: Vec<Extra>,
    pub debug: Option<crate::debugger::Settings>,
}

#[derive(serde::Deserialize)]
pub struct Extra {
    pub name: String,
    pub content: String,
}

#[derive(serde::Serialize, Debug)]
pub struct RunResult {
    pub stage: &'static str,
    pub code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
}

fn drain(r: impl Read + Send + 'static, live: Live) -> mpsc::Receiver<String> {
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || {
        let mut r = r;
        let mut kept = Vec::new();
        let mut buf = [0u8; 4096];
        while let Ok(n @ 1..) = r.read(&mut buf) {
            let take = n.min(CAP - kept.len()); // read on past the cap so the pipe never fills
            if take > 0 {
                kept.extend_from_slice(&buf[..take]);
                live(&String::from_utf8_lossy(&buf[..take]));
            }
        }
        let _ = tx.send(String::from_utf8_lossy(&kept).into_owned());
    });
    rx
}

fn install_hint(command: &str) -> &'static str {
    match command {
        "gcc" | "g++" => "Install GCC (MinGW-w64 on Windows, build-essential on Ubuntu) and add it to PATH.",
        "clang" | "clang++" => "Install LLVM/Clang and add it to PATH.",
        "python" | "python3" => "Install Python 3. On Windows choose the \"python\" preset.",
        "node" => "Install Node.js from nodejs.org.",
        "lua" | "lua5.4" | "luajit" => "Install Lua and add it to PATH.",
        _ => "Install it, or enter its full path in Native Run.",
    }
}

fn exec(mut cmd: Command, stage: &'static str, stdin: &str, limit: Duration, stop: u64, live: &Live) -> Result<RunResult, String> {
    if STOP.load(Ordering::SeqCst) != stop { return Err("Stopped by you".into()); }
    #[cfg(windows)]
    let job = crate::job::ProcessJob::new().map_err(|e|format!("Cannot create a process job: {e}"))?;
    let mut child = cmd
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| {
            let name = cmd.get_program().to_string_lossy().into_owned();
            if e.kind() == std::io::ErrorKind::NotFound {
                format!("\"{name}\" was not found. {}", install_hint(&name))
            } else {
                format!("Could not start \"{name}\": {e}")
            }
        })?;
    #[cfg(windows)]
    if let Err(e) = job.attach(&child) {
        if !matches!(child.try_wait(), Ok(Some(_))) {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!("Could not manage the process tree: {e}"));
        }
    }
    let out = drain(child.stdout.take().unwrap(), live.clone());
    let err = drain(child.stderr.take().unwrap(), live.clone());
    let mut pipe = child.stdin.take().unwrap();
    let input = stdin.to_owned();
    thread::spawn(move || pipe.write_all(input.as_bytes()));
    let start = Instant::now();
    let status = loop {
        if let Some(s) = child.try_wait().map_err(|e| e.to_string())? {
            break Some(s);
        }
        if start.elapsed() >= limit || STOP.load(Ordering::SeqCst) != stop {
            let _ = child.kill();
            let _ = child.wait();
            break None;
        }
        thread::sleep(Duration::from_millis(15));
    };
    #[cfg(windows)]
    drop(job);
    let wait = Duration::from_secs(1);
    let mut stderr = err.recv_timeout(wait).unwrap_or_default();
    if status.is_none() {
        stderr.push_str(if STOP.load(Ordering::SeqCst) != stop { "\nStopped by you" } else { "\nStopped: time limit" });
    }
    Ok(RunResult { stage, code: status.and_then(|s| s.code()), stdout: out.recv_timeout(wait).unwrap_or_default(), stderr })
}

pub fn run(req: &RunRequest, dir: &Path, live: Live, paused: crate::debugger::Notify) -> Result<RunResult, String> {
    let stop = STOP.load(Ordering::SeqCst);
    if req.command.trim().is_empty() {
        return Err("Choose a compiler or interpreter first".into());
    }
    // Cargo would run a build script by itself, so a language pack may not supply one.
    let place = |name: &str| -> Result<std::path::PathBuf, String> {
        let rel = crate::workspace::safe_rel(name)?;
        if rel.ends_with("build.rs") {
            return Err("build.rs is not allowed".into());
        }
        let path = dir.join(rel);
        std::fs::create_dir_all(path.parent().unwrap_or(dir)).map_err(|e| e.to_string())?;
        Ok(path)
    };
    let mut names = std::collections::HashSet::new();
    for name in std::iter::once(&req.entry).chain(req.extra.iter().map(|f| &f.name)) {
        if !names.insert(name.to_lowercase()) { return Err(format!("Duplicate input path {name}")); }
        if name.split('/').any(|part|part.eq_ignore_ascii_case("build.rs")) {
            return Err("build.rs is not allowed".into());
        }
    }
    let src = place(&req.entry)?;
    std::fs::write(&src, &req.code).map_err(|e| e.to_string())?;
    let ext = src.extension().map(|e| e.to_owned());
    let mut sources = Vec::new();
    for f in &req.extra {
        let path = place(&f.name)?;
        std::fs::write(&path, &f.content).map_err(|e| e.to_string())?;
        if path.extension() == ext.as_deref() {
            sources.push(path);
        }
    }
    let limit = Duration::from_secs(req.timeout_secs.clamp(1, 60));
    let mut tool = Command::new(&req.command);
    tool.current_dir(dir).args(&req.flags);
    if Path::new(&req.command).file_stem().is_some_and(|n| n.eq_ignore_ascii_case("dotnet")) {
        tool.env("DOTNET_CLI_TELEMETRY_OPTOUT","1").env("DOTNET_NOLOGO","1");
    }
    if let Some(settings)=&req.debug {
        settings.validate(req)?;
        tool.args(["-O0","-g"]);
        #[cfg(target_env="msvc")]
        tool.args(["-gcodeview","-Xlinker","/DEBUG"]);
    }
    if !req.project {
        tool.arg(&src);
    }
    if req.project || !req.compiled {
        tool.args(&req.libs);
        return exec(tool, "run", &req.stdin, limit, stop, &live);
    }
    let bin = dir.join(if cfg!(windows) { "main.exe" } else { "main.bin" });
    tool.args(&sources).arg("-o").arg(&bin).args(&req.libs);
    let built = exec(tool, "compile", "", Duration::from_secs(60), stop, &live)?;
    if built.code != Some(0) {
        return Ok(built);
    }
    if let Some(settings)=&req.debug {
        return crate::debugger::launch(settings,&bin,&src,stop,limit,live,paused);
    }
    let mut program = Command::new(&bin);
    program.current_dir(dir);
    let mut ran = exec(program, "run", &req.stdin, limit, stop, &live)?;
    ran.stderr.insert_str(0, &built.stderr); // keep compiler warnings visible
    Ok(ran)
}
