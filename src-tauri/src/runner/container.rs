//! Opt-in Linux container runs. Docker arguments and the shell script are fixed.
//! Tool arguments are positional parameters inside the container, never shell source.
use super::{exec, staging, Live, RunRequest, RunResult, STOP};
use std::{path::Path, process::Command, sync::atomic::Ordering, time::Duration};

pub fn validate(req: &RunRequest, image: &str) -> Result<(), String> {
    if image.is_empty()
        || image.len() > 255
        || !image.as_bytes()[0].is_ascii_alphanumeric()
        || !image
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-/:@".contains(&b))
    {
        return Err("Specify a local Linux image name, tag or digest.".into());
    }
    if req.debug.is_some() {
        return Err("LLDB is unavailable in container mode.".into());
    }
    if req.command.is_empty()
        || !req.command.as_bytes()[0].is_ascii_alphanumeric()
        || !req
            .command
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._+-".contains(&b))
    {
        return Err("Choose a tool name inside the image, such as python3 or g++.".into());
    }
    Ok(())
}

fn docker(exe: &Path) -> Command {
    let mut cmd = Command::new(exe);
    for (key, _) in std::env::vars_os() {
        if key
            .to_string_lossy()
            .to_ascii_uppercase()
            .starts_with("DOCKER_")
        {
            cmd.env_remove(key);
        }
    }
    cmd.arg(if cfg!(windows) {
        "--host=npipe:////./pipe/docker_engine"
    } else {
        "--host=unix:///var/run/docker.sock"
    });
    cmd
}

fn create(exe: &Path, req: &RunRequest, input: &Path, image: &str) -> Result<Command, String> {
    validate(req, image)?;
    let source = input
        .to_str()
        .ok_or("Docker needs a UTF-8 staging directory.")?;
    if source.contains([',', '"', '\r', '\n']) {
        return Err("Unsupported Docker staging path.".into());
    }
    let mut cmd = docker(exe);
    cmd.args([
        "create",
        "--pull=never",
        "--network=none",
        "--no-healthcheck",
        "--read-only",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges=true",
        "--user=65534:65534",
        "--pids-limit=128",
        "--memory=1g",
        "--memory-swap=1g",
        "--cpus=1",
        "--log-driver=none",
        "--tmpfs",
        "/tmp:rw,nosuid,nodev,size=128m,mode=1777",
        "--tmpfs",
        "/work:rw,exec,nosuid,nodev,size=512m,mode=1777",
        "--mount",
        &format!("type=bind,source={source},target=/input,readonly"),
        "--env",
        "HOME=/work",
        "--workdir=/work",
        "--interactive",
        "--entrypoint=/bin/sh",
        image,
        "-ec",
    ]);
    let compile = req.compiled && !req.project;
    cmd.arg(if compile {
        r#"cp -R /input /work/project; cd /work/project; "$@" </dev/null; exec ./main.bin"#
    } else {
        r#"cp -R /input /work/project; cd /work/project; exec "$@""#
    })
    .arg("graft")
    .arg(&req.command)
    .args(&req.flags);
    if !req.project {
        cmd.arg(format!("./{}", req.entry));
    }
    if compile {
        let ext = Path::new(&req.entry).extension();
        for f in &req.extra {
            if Path::new(&f.name).extension() == ext {
                cmd.arg(format!("./{}", f.name));
            }
        }
        cmd.args(["-o", "./main.bin"]);
    }
    cmd.args(&req.libs);
    Ok(cmd)
}

pub fn run(
    req: &RunRequest,
    dir: &Path,
    live: Live,
    exe: &Path,
    image: &str,
    stop: u64,
) -> Result<RunResult, String> {
    let input = dir.join("input");
    std::fs::create_dir(&input).map_err(|e| e.to_string())?;
    staging::prepare(req, &input)?;
    #[cfg(unix)]
    {
        // The parent remains private (0700). The read-only mount starts at input.
        use std::os::unix::fs::PermissionsExt;
        for name in std::iter::once(&req.entry).chain(req.extra.iter().map(|f| &f.name)) {
            let file = input.join(name);
            std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o644))
                .map_err(|e| e.to_string())?;
            for parent in file
                .ancestors()
                .skip(1)
                .take_while(|p| p.starts_with(&input))
            {
                std::fs::set_permissions(parent, std::fs::Permissions::from_mode(0o755))
                    .map_err(|e| e.to_string())?;
            }
        }
    }
    let quiet: Live = std::sync::Arc::new(|_| {});
    // Once create begins, collect its ID even if Stop arrives. The start
    // command checks the original generation before executing user code.
    if STOP.load(Ordering::SeqCst) != stop {
        return Err("Stopped by you".into());
    }
    let created = super::exec_with_stop(
        create(exe, req, &input, image)?,
        "run",
        "",
        Duration::from_secs(20),
        None,
        &quiet,
    )?;
    if created.code != Some(0) {
        if engine_access_denied(&created.stderr) {
            return Err(format!(
                "Docker denied access to its local engine. Check Docker access from the account and session running Graft. No host fallback was attempted. {}",
                created.stderr
            ));
        }
        return Err(format!(
            "Docker could not create the container. Start the local Linux engine and check that {image} is installed. No host fallback was attempted. {}",
            created.stderr
        ));
    }
    let id = created.stdout.trim();
    if id.len() != 64 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Invalid container ID from Docker.".into());
    }
    let mut start = docker(exe);
    start.args(["start", "--attach", "--interactive", id]);
    let result = exec(
        start,
        "run",
        &req.stdin,
        Duration::from_secs(req.timeout_secs.clamp(1, 60)),
        stop,
        &live,
    );
    // Stop may have terminated only the CLI. Always remove the exact container,
    // even if Stop is pressed again during cleanup.
    let mut remove = docker(exe);
    remove.args(["rm", "--force", "--volumes", id]);
    let cleaned = super::exec_with_stop(
        remove,
        "cleanup",
        "",
        Duration::from_secs(15),
        None,
        &quiet,
    );
    if !matches!(cleaned, Ok(RunResult { code: Some(0), .. })) {
        return Err(format!(
            "Could not confirm removal of Docker container {id}. Check Docker before retrying."
        ));
    }
    result
}

fn engine_access_denied(stderr: &str) -> bool {
    let message = stderr.to_ascii_lowercase();
    (message.contains("permission denied") || message.contains("access is denied"))
        && (message.contains("docker api")
            || message.contains("docker_engine")
            || message.contains("docker.sock"))
}

#[cfg(test)]
mod tests {
    #[test]
    fn distinguishes_engine_permissions_from_missing_images() {
        assert!(super::engine_access_denied("permission denied while trying to connect to the Docker API at npipe:////./pipe/docker_engine"));
        assert!(super::engine_access_denied(
            "dial unix /var/run/docker.sock: connect: permission denied"
        ));
        assert!(!super::engine_access_denied(
            "No such image: python:3.13-alpine"
        ));
        assert!(!super::engine_access_denied(
            "mount /input: permission denied"
        ));
    }
    use super::*;
    fn request() -> RunRequest {
        serde_json::from_value(serde_json::json!({
            "command":"python3","flags":[],"libs":[],"entry":"main.py","code":"print(42)",
            "compiled":false,"project":false,"timeoutSecs":15,"stdin":"","extra":[],"containerImage":"python:3.13-alpine"
        })).unwrap()
    }
    #[test]
    fn rejects_host_paths_and_option_like_images() {
        let mut req = request();
        for bad in ["", "--privileged", "name with spaces", "demo\n"] {
            assert!(validate(&req, bad).is_err());
        }
        req.command = "C:\\tools\\python.exe".into();
        assert!(validate(&req, "python").is_err());
        assert!(staging::tool(&req).is_err());
        let mut empty = request();
        empty.container_image = Some(String::new());
        assert!(staging::tool(&empty).is_err());
    }
    #[test]
    fn flags_stay_after_the_image_and_source_is_read_only() {
        let mut req = request();
        req.flags = vec!["--network=host".into(), "two words".into()];
        let cmd = create(Path::new("docker"), &req, Path::new("/stage"), "python").unwrap();
        let args: Vec<_> = cmd.get_args().map(|a| a.to_str().unwrap()).collect();
        let at = args.iter().position(|a| *a == "python").unwrap();
        for flag in [
            "--network=none",
            "--no-healthcheck",
            "--read-only",
            "--pull=never",
            "--user=65534:65534",
            "--cap-drop=ALL",
            "type=bind,source=/stage,target=/input,readonly",
        ] {
            assert!(args[..at].contains(&flag));
        }
        assert_eq!(
            &args[at + 4..],
            ["python3", "--network=host", "two words", "./main.py"]
        );
        assert!(!args[..at].contains(&"--network=host"));
    }
    #[test]
    #[ignore = "requires Docker and a local python:3.13-alpine image"]
    fn linux_container_boundary() {
        let mut req = request();
        let root = tempfile::tempdir().unwrap();
        std::fs::write(root.path().join("private"), "host only").unwrap();
        req.code = r#"from pathlib import Path
import os
assert os.getuid() == 65534
assert not Path('/private').exists()
assert set(os.listdir('/sys/class/net')) == {'lo'}
assert not os.access('/input/main.py', os.W_OK)
assert Path('/input/main.py').read_text()
Path('result').write_text('ok')
print(input())"#
            .into();
        req.stdin = "42\n".into();
        let result = run(
            &req,
            root.path(),
            std::sync::Arc::new(|_| {}),
            &staging::executable("docker").unwrap(),
            "python:3.13-alpine",
            STOP.load(Ordering::SeqCst),
        )
        .unwrap();
        assert_eq!(result.code, Some(0), "{}", result.stderr);
        assert_eq!(result.stdout.trim(), "42");
        assert!(!root.path().join("input/result").exists());
        let next = tempfile::tempdir().unwrap();
        req.code = "import time; time.sleep(120)".into();
        req.timeout_secs = 2;
        let timed = run(
            &req,
            next.path(),
            std::sync::Arc::new(|_| {}),
            &staging::executable("docker").unwrap(),
            "python:3.13-alpine",
            STOP.load(Ordering::SeqCst),
        )
        .unwrap();
        assert_eq!(timed.code, None);
        assert!(timed.stderr.contains("time limit"));

        // Cancel only after the program has started, independently of engine
        // startup speed. This test runs alone because Stop is process-wide.
        let cancelled = tempfile::tempdir().unwrap();
        req.code = "import time; print('!', flush=True); time.sleep(120)".into();
        req.timeout_secs = 20;
        let stopped = run(
            &req,
            cancelled.path(),
            std::sync::Arc::new(|chunk| {
                if chunk.contains('!') {
                    STOP.fetch_add(1, Ordering::SeqCst);
                }
            }),
            &staging::executable("docker").unwrap(),
            "python:3.13-alpine",
            STOP.load(Ordering::SeqCst),
        )
        .unwrap();
        assert_eq!(stopped.code, None);
        assert_eq!(stopped.stdout.trim(), "!");
        assert!(stopped.stderr.contains("Stopped by you"));
    }
}
