//! Bound native IPC workloads and validate the entire file set before staging.
//! This protects the staging path. The launched program still has host permissions.
use super::RunRequest;
use std::collections::HashSet;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

const MIB: usize = 1024 * 1024;
static RUN: Mutex<()> = Mutex::new(());

pub fn acquire() -> Result<MutexGuard<'static, ()>, String> {
    RUN.try_lock()
        .map_err(|_| "Another native run is active. Stop it before starting a new one.".into())
}

pub fn create(cache: &Path) -> Result<tempfile::TempDir, String> {
    fs::create_dir_all(cache).map_err(|e| e.to_string())?;
    let mut builder = tempfile::Builder::new();
    builder.prefix("run-");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        builder.permissions(fs::Permissions::from_mode(0o700));
    }
    builder.tempdir_in(cache).map_err(|e| e.to_string())
}

// Resolve before changing the child working directory. Never search the staged files.
pub fn executable(command: &str) -> Result<PathBuf, String> {
    // A running editor can retain the PATH from before Docker Desktop was installed.
    #[cfg(windows)]
    if command == "docker" {
        if let Some(root) = std::env::var_os("ProgramFiles") {
            let cli = PathBuf::from(root).join(r"Docker\Docker\resources\bin\docker.exe");
            if cli.is_absolute() && crate::runtime_tools::executable(&cli) {
                return Ok(cli);
            }
        }
    }
    let mut name = command.to_string();
    if cfg!(windows) && !name.to_ascii_lowercase().ends_with(".exe") {
        name.push_str(".exe");
    }
    let candidate = Path::new(&name);
    if candidate.is_absolute() {
        if crate::runtime_tools::executable(candidate) {
            return Ok(candidate.to_owned());
        }
    } else if candidate.file_name() == Some(candidate.as_os_str()) {
        let path = std::env::var_os("PATH").unwrap_or_default();
        for root in std::env::split_paths(&path).filter(|p| p.is_absolute()) {
            let file = root.join(candidate);
            if crate::runtime_tools::executable(&file) {
                return Ok(file);
            }
        }
    }
    Err(format!(
        "Cannot locate {command}. {}",
        super::install_hint(command)
    ))
}

pub fn tool(req: &RunRequest) -> Result<PathBuf, String> {
    if let Some(image) = &req.container_image {
        super::container::validate(req, image)?;
        executable("docker").map_err(|_| {
            "Install Docker with a local Linux engine. No host fallback was attempted.".to_owned()
        })
    } else {
        executable(&req.command)
    }
}

pub fn review(req: &RunRequest, tool: &Path) -> String {
    let args = format!("{:?} {:?}", req.flags, req.libs);
    let preview: String = args.chars().take(600).collect();
    let suffix = if preview.len() < args.len() {
        " (truncated)"
    } else {
        ""
    };
    let mode = if req.debug.is_some() {
        "Compile and debug"
    } else if req.project {
        "Run project"
    } else if req.compiled {
        "Compile and run"
    } else {
        "Run file"
    };
    if let Some(image) = &req.container_image {
        return format!("Run in a local Linux container with networking disabled?\nUse a trusted image. Docker will read the staged files.\n\nImage: {image}\nDocker: {tool:?}\nTool: {:?}\nEntry: {:?} ({} files)\nArguments: {preview}{suffix}\nCombined time limit: {} seconds",
            req.command,req.entry,req.extra.len()+1,req.timeout_secs.clamp(1,60));
    }
    format!("Allow this one run with access to your files and network?\nOnly approve code and dependencies you trust.\n\n{mode} · {} files\nTool: {:?}\nEntry: {:?}\nArguments: {preview}{suffix}\nTime limit: {} seconds per run",
        req.extra.len()+1,tool,req.entry,req.timeout_secs.clamp(1,60))
}

pub(crate) fn validate(req: &RunRequest) -> Result<(), String> {
    if let Some(image) = &req.container_image {
        super::container::validate(req, image)?;
    }
    if req.command.trim().is_empty() || req.command.chars().any(char::is_control) {
        return Err("Choose a valid compiler or interpreter.".into());
    }
    let tool = Path::new(&req.command);
    if !tool.is_absolute() && (req.command.contains(['/', '\\', ':']) || tool.file_name().is_none())
    {
        return Err("Use a tool name on PATH or an absolute executable path.".into());
    }
    if req.extra.len() >= 8192 || req.stdin.len() > MIB || req.code.len() > 128 * MIB {
        return Err(
            "Native Run accepts up to 8192 files, 128 MiB of source and 1 MiB of input.".into(),
        );
    }
    if req.flags.len() + req.libs.len() > 2048 || req.command.len() > 4096 {
        return Err("Native command or argument count exceeds the limit.".into());
    }
    let mut remaining = 128 * 1024;
    for arg in req.flags.iter().chain(&req.libs) {
        if arg.contains('\0') || arg.len() > remaining {
            return Err("Invalid or oversized native arguments.".into());
        }
        remaining -= arg.len();
    }
    if let Some(settings) = &req.debug {
        settings.validate(req)?;
    }
    let mut budget = 128 * MIB;
    let mut names = HashSet::new();
    if req.compiled && !req.project {
        names.insert(
            if cfg!(windows) && req.container_image.is_none() {
                "main.exe"
            } else {
                "main.bin"
            }
            .to_string(),
        );
    }
    for (name, body) in std::iter::once((&req.entry, &req.code))
        .chain(req.extra.iter().map(|f| (&f.name, &f.content)))
    {
        if name.len() > 4096 || name.split('/').count() > 128 {
            return Err("Input path is too long or too deep.".into());
        }
        crate::workspace::safe_rel(name)?;
        for part in name.split('/') {
            if part.eq_ignore_ascii_case("build.rs") {
                return Err("build.rs is not allowed".into());
            }
        }
        budget = budget
            .checked_sub(body.len())
            .ok_or("Native source exceeds 128 MiB.")?;
        if !names.insert(name.to_lowercase()) {
            return Err(format!("Duplicate or reserved native path {name}"));
        }
    }
    for name in &names {
        for (end, _) in name.match_indices('/') {
            if names.contains(&name[..end]) {
                return Err(format!("File and directory paths overlap at {name}"));
            }
        }
    }
    Ok(())
}

pub(super) fn companion(entry: &Path, other: &Path) -> bool {
    let cpp = |p: &Path| {
        matches!(
            p.extension().and_then(|s| s.to_str()),
            Some("cpp" | "cc" | "cxx" | "C" | "CPP" | "CXX" | "CC")
        )
    };
    if cpp(entry) {
        return cpp(other);
    }
    if matches!(
        entry.extension().and_then(|s| s.to_str()),
        Some("h" | "hh" | "hpp" | "hxx" | "ipp" | "inl" | "tpp" | "inc")
    ) {
        return false;
    }
    entry.extension() == other.extension()
}

pub fn prepare(req: &RunRequest, dir: &Path) -> Result<(PathBuf, Vec<PathBuf>), String> {
    validate(req)?;
    let write = |name: &str, body: &str| -> Result<PathBuf, String> {
        let path = dir.join(name);
        fs::create_dir_all(path.parent().ok_or("Invalid input path")?)
            .map_err(|e| e.to_string())?;
        fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
            .and_then(|mut f| f.write_all(body.as_bytes()))
            .map_err(|e| format!("Cannot stage {name}: {e}"))?;
        Ok(path)
    };
    let src = write(&req.entry, &req.code)?;
    let mut sources = Vec::new();
    for f in &req.extra {
        let path = write(&f.name, &f.content)?;
        if companion(&src, &path) {
            sources.push(path);
        }
    }
    Ok((src, sources))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::runner::Extra;
    fn request() -> RunRequest {
        RunRequest {
            container_image: None,
            entry: "src/main.cpp".into(),
            code: "int main(){}".into(),
            compiled: true,
            project: false,
            command: "clang++".into(),
            flags: vec![],
            libs: vec![],
            stdin: String::new(),
            debug: None,
            timeout_secs: 5,
            extra: vec![Extra {
                name: "include/util.hpp".into(),
                content: "header".into(),
            }],
        }
    }
    #[test]
    fn rejects_bad_last_attachment_before_first_write() {
        let dir = tempfile::tempdir().unwrap();
        for bad in [
            "../outside",
            "src/MAIN.cpp",
            "include",
            "include/util.hpp/sub",
            "build.RS",
            "nested/.config",
        ] {
            let mut req = request();
            req.extra.push(Extra {
                name: bad.into(),
                content: String::new(),
            });
            assert!(prepare(&req, dir.path()).is_err(), "{bad}");
            assert_eq!(dir.path().read_dir().unwrap().count(), 0);
        }
    }
    #[test]
    fn mixed_translation_units_exclude_headers() {
        let mut req = request();
        req.entry = "src/main.cpp".into();
        for name in ["src/a.cc", "lib/b.cxx", "lib/c.cpp", "lib/d.hpp", "lib/e.h"] {
            req.extra.push(Extra {
                name: name.into(),
                content: String::new(),
            });
        }
        let dir = tempfile::tempdir().unwrap();
        let (_, units) = prepare(&req, dir.path()).unwrap();
        assert_eq!(
            units,
            ["src/a.cc", "lib/b.cxx", "lib/c.cpp"].map(|name| dir.path().join(name))
        );
        assert!(dir.path().join("lib/d.hpp").is_file());
    }

    #[test]
    fn private_runs_cleanup_and_refuse_overwrites() {
        let root = tempfile::tempdir().unwrap();
        let dir = create(root.path()).unwrap();
        let other = create(root.path()).unwrap();
        assert_ne!(dir.path(), other.path());
        let (src, files) = prepare(&request(), dir.path()).unwrap();
        assert!(files.is_empty());
        assert!(dir.path().join("include/util.hpp").is_file());
        let mut changed = request();
        changed.code.clear();
        assert!(prepare(&changed, dir.path()).is_err());
        assert_eq!(fs::read_to_string(&src).unwrap(), "int main(){}");
        drop(dir);
        assert!(!src.exists());
        assert!(other.path().exists());
    }
    #[test]
    fn refuses_device_and_output_aliases() {
        for path in [
            "AUX.txt",
            "src/nul",
            "lpt1.cpp",
            if cfg!(windows) {
                "main.EXE"
            } else {
                "main.BIN"
            },
        ] {
            let mut req = request();
            req.extra[0].name = path.into();
            assert!(validate(&req).is_err(), "{path}");
        }
    }

    #[test]
    fn does_not_resolve_relative_tool_paths() {
        assert!(executable("./tool").is_err());
        assert!(executable("../tool").is_err());
        let current = std::env::current_exe().unwrap();
        assert_eq!(executable(current.to_str().unwrap()).unwrap(), current);
    }

    #[test]
    fn review_includes_tool_and_arguments_but_not_input() {
        let mut req = request();
        req.stdin = "private sentinel".into();
        req.flags.push("-O2".into());
        let summary = review(&req, Path::new("approved-tool"));
        assert!(
            summary.contains("approved-tool")
                && summary.contains("-O2")
                && summary.contains("2 files")
        );
        assert!(!summary.contains("private sentinel"));
    }
    #[test]
    fn bounds_and_single_run() {
        let mut req = request();
        req.command = "./local-tool".into();
        assert!(validate(&req).is_err());
        req.command = "clang++".into();
        req.stdin = "x".repeat(MIB + 1);
        assert!(validate(&req).is_err());
        let lease = acquire().unwrap();
        assert!(acquire().is_err());
        drop(lease);
        assert!(acquire().is_ok());
    }
}
