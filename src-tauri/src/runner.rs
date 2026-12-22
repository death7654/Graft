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
    pub ext: String,
    pub command: String,
    pub flags: Vec<String>,
    pub libs: Vec<String>,
    pub compiled: bool,
    pub stdin: String,
    pub timeout_secs: u64,
    pub extra: Vec<Extra>,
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

fn exec(mut cmd: Command, stage: &'static str, stdin: &str, limit: Duration, stop: u64, live: &Live) -> Result<RunResult, String> {
    let mut child = cmd
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Could not start {:?}: {e}", cmd.get_program()))?;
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
    let wait = Duration::from_secs(1);
    let mut stderr = err.recv_timeout(wait).unwrap_or_default();
    if status.is_none() {
        stderr.push_str(if STOP.load(Ordering::SeqCst) != stop { "\nStopped by you" } else { "\nStopped: time limit" });
    }
    Ok(RunResult { stage, code: status.and_then(|s| s.code()), stdout: out.recv_timeout(wait).unwrap_or_default(), stderr })
}

pub fn run(req: &RunRequest, dir: &Path, live: Live) -> Result<RunResult, String> {
    let stop = STOP.load(Ordering::SeqCst);
    if req.command.trim().is_empty() {
        return Err("Choose a compiler or interpreter first".into());
    }
    if req.ext.is_empty() || !req.ext.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err("Invalid file extension".into());
    }
    let src = dir.join(format!("main.{}", req.ext));
    std::fs::write(&src, &req.code).map_err(|e| e.to_string())?;
    let mut sources = Vec::new();
    for f in &req.extra {
        if !f.name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '.') || f.name.starts_with('.') {
            return Err("Invalid file name".into());
        }
        std::fs::write(dir.join(&f.name), &f.content).map_err(|e| e.to_string())?;
        if f.name.ends_with(&format!(".{}", req.ext)) {
            sources.push(dir.join(&f.name));
        }
    }
    let limit = Duration::from_secs(req.timeout_secs.clamp(1, 60));
    let mut tool = Command::new(&req.command);
    tool.current_dir(dir).args(&req.flags).arg(&src);
    if !req.compiled {
        tool.args(&req.libs);
        return exec(tool, "run", &req.stdin, limit, stop, &live);
    }
    let bin = dir.join(if cfg!(windows) { "main.exe" } else { "main.bin" });
    tool.args(&sources).arg("-o").arg(&bin).args(&req.libs);
    let built = exec(tool, "compile", "", Duration::from_secs(60), stop, &live)?;
    if built.code != Some(0) {
        return Ok(built);
    }
    let mut program = Command::new(&bin);
    program.current_dir(dir);
    let mut ran = exec(program, "run", &req.stdin, limit, stop, &live)?;
    ran.stderr.insert_str(0, &built.stderr); // keep compiler warnings visible
    Ok(ran)
}
