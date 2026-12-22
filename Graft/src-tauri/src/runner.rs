//! Compiles and runs generated code with a tool installed on this machine. No shell is involved.
use std::io::{Read, Write};
use std::path::Path;
use std::process::{Child, Command, Stdio};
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
    /// Written into the run folder before anything starts.
    pub files: Vec<ProjectFile>,
    pub build: Option<Step>,
    pub run: RunStep,
    /// What `build` produces, relative to the run folder.
    pub artifact: Option<String>,
    pub stdin: String,
    pub timeout_secs: u64,
    pub build_timeout_secs: u64,
}

#[derive(serde::Deserialize)]
pub struct ProjectFile {
    pub path: String,
    pub content: String,
}

/// A program and its arguments. There is deliberately no way to pass a command line.
#[derive(serde::Deserialize)]
pub struct Step {
    pub program: String,
    pub args: Vec<String>,
}

#[derive(serde::Deserialize)]
pub struct RunStep {
    /// `None` runs the built artifact.
    pub program: Option<String>,
    pub args: Vec<String>,
}

const MAX_FILES: usize = 64;

/// Relative path made of plain names: no "..", hidden files, drive letters or backslashes.
pub fn safe_path(p: &str) -> Result<&str, String> {
    let ok = p.len() <= 200
        && p.split('/').count() <= 8
        && p.split('/').all(|s| {
            !s.is_empty()
                && !s.starts_with('.')
                && !s.starts_with('-')
                && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'))
        });
    if ok { Ok(p) } else { Err(format!("Invalid file name: \"{p}\"")) }
}

/// Writes a project into `dir`. Existing files are never replaced.
pub fn write_files(files: &[ProjectFile], dir: &Path) -> Result<(), String> {
    if files.is_empty() || files.len() > MAX_FILES {
        return Err("A project needs between 1 and 64 files".into());
    }
    for f in files {
        safe_path(&f.path)?;
    }
    for f in files {
        let path = dir.join(&f.path);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
            .and_then(|mut out| out.write_all(f.content.as_bytes()))
            .map_err(|e| format!("Could not write {}: {e}", f.path))?;
    }
    Ok(())
}

/// Ends the program and anything it started (a build tool runs compilers of its own).
fn kill_tree(child: &mut Child) {
    let id = child.id().to_string();
    #[cfg(unix)]
    let _ = Command::new("kill").args(["-KILL", "--", &format!("-{id}")]).status();
    #[cfg(windows)]
    let _ = Command::new("taskkill").args(["/T", "/F", "/PID", &id]).status();
    let _ = child.kill();
    let _ = child.wait();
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
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut cmd, 0);
    let mut child = cmd
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| {
            let missing = if e.kind() == std::io::ErrorKind::NotFound { "NOT_FOUND: " } else { "" };
            format!("{missing}Could not start {:?}: {e}", cmd.get_program())
        })?;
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
            kill_tree(&mut child);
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
    let programs = req.build.iter().map(|s| &s.program).chain(req.run.program.iter());
    if programs.into_iter().any(|p| p.trim().is_empty() || p.contains('\0')) {
        return Err("Choose a compiler or interpreter first".into());
    }
    let artifact = match &req.artifact {
        Some(a) => Some(dir.join(format!("{}{}", safe_path(a)?, std::env::consts::EXE_SUFFIX))),
        None => None,
    };
    write_files(&req.files, dir)?;
    let limit = Duration::from_secs(req.timeout_secs.clamp(1, 60));
    let mut warnings = String::new();
    if let Some(step) = &req.build {
        let mut tool = Command::new(&step.program);
        // Compilers on Windows add ".exe" to "-o name" themselves.
        tool.current_dir(dir).args(&step.args);
        let build_limit = Duration::from_secs(req.build_timeout_secs.clamp(1, 300));
        let built = exec(tool, "compile", "", build_limit, stop, &live)?;
        if built.code != Some(0) {
            return Ok(built);
        }
        warnings = built.stderr;
    }
    let mut program = match (&req.run.program, artifact) {
        (Some(p), _) => Command::new(p),
        (None, Some(a)) => Command::new(a),
        (None, None) => return Err("Nothing to run: no program or build output was given".into()),
    };
    program.current_dir(dir).args(&req.run.args);
    let mut ran = exec(program, "run", &req.stdin, limit, stop, &live)?;
    ran.stderr.insert_str(0, &warnings); // keep compiler warnings visible
    Ok(ran)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(tag: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("graft-runner-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }
    fn file(path: &str, content: &str) -> ProjectFile {
        ProjectFile { path: path.into(), content: content.into() }
    }

    #[test]
    fn project_paths_stay_inside_the_folder() {
        for good in ["Cargo.toml", "src/main.rs", "a/b/c.h"] {
            assert!(safe_path(good).is_ok(), "{good}");
        }
        for bad in ["", "/etc/passwd", "../x", "a/../../x", ".cargo/config.toml", "a\\b", "C:/x", "-o", "a//b"] {
            assert!(safe_path(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn existing_files_are_not_replaced() {
        let d = folder("keep");
        std::fs::write(d.join("main.py"), "mine").unwrap();
        assert!(write_files(&[file("main.py", "other")], &d).is_err());
        assert_eq!(std::fs::read_to_string(d.join("main.py")).unwrap(), "mine");
        std::fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn missing_tools_are_reported() {
        let d = folder("missing");
        let req = RunRequest {
            files: vec![file("main.x", "")],
            build: None,
            run: RunStep { program: Some("graft-no-such-tool".into()), args: vec![] },
            artifact: None,
            stdin: String::new(),
            timeout_secs: 5,
            build_timeout_secs: 5,
        };
        let err = run(&req, &d, std::sync::Arc::new(|_| {})).unwrap_err();
        assert!(err.starts_with("NOT_FOUND:"), "{err}");
        std::fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn cargo_projects_build_and_run() {
        let d = folder("cargo");
        let req = RunRequest {
            files: vec![
                file("Cargo.toml", "[package]\nname = \"graft_project\"\nversion = \"0.1.0\"\nedition = \"2021\"\n[workspace]\n"),
                file("src/main.rs", "mod functions;\nfn main() { println!(\"{}\", functions::twice(21)); }\n"),
                file("src/functions.rs", "pub fn twice(n: i32) -> i32 { n * 2 }\n"),
            ],
            build: Some(Step { program: "cargo".into(), args: ["build", "--quiet", "--target-dir", "target"].map(String::from).to_vec() }),
            run: RunStep { program: None, args: vec![] },
            artifact: Some("target/debug/graft_project".into()),
            stdin: String::new(),
            timeout_secs: 10,
            build_timeout_secs: 120,
        };
        let out = run(&req, &d, std::sync::Arc::new(|_| {})).unwrap();
        assert_eq!((out.code, out.stdout.as_str()), (Some(0), "42\n"), "{}", out.stderr);
        std::fs::remove_dir_all(d).unwrap();
    }
}
