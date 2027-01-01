//! Local Git only. A native picker grants one repository at a time.
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::Mutex,
    time::{Duration, Instant},
};

type Answer<T> = Result<T, String>;
const LIMIT: usize = 2 * 1024 * 1024;
static SESSION: Mutex<(u64, Option<PathBuf>)> = Mutex::new((0, None));

fn git(dir: &Path, args: &[&str]) -> Answer<String> {
    let binary = if cfg!(windows) { "git.exe" } else { "git" };
    let exe = std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
        .filter(|dir| dir.is_absolute())
        .map(|dir| dir.join(binary))
        .find(|p| p.is_file())
        .ok_or("Install Git and add it to PATH.")?;
    let mut cmd = Command::new(exe);
    for (key, _) in std::env::vars_os() {
        if key
            .to_string_lossy()
            .to_ascii_uppercase()
            .starts_with("GIT_")
        {
            cmd.env_remove(key);
        }
    }
    cmd.current_dir(dir)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_NO_LAZY_FETCH", "1")
        .env("LC_ALL", "C")
        .args([
            "--no-pager",
            "--literal-pathspecs",
            "-c",
            "core.fsmonitor=false",
            "-c",
            "color.ui=false",
            "-c",
            "core.untrackedCache=false",
        ])
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    #[cfg(windows)]
    let job = crate::job::ProcessJob::new().map_err(|e| e.to_string())?;
    #[cfg(unix)]
    crate::process_group::configure(&mut cmd);
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Cannot launch Git. Check Git on PATH. {e}"))?;
    #[cfg(unix)]
    let _group = crate::process_group::Group::track(&child);
    #[cfg(windows)]
    if let Err(e) = job.attach(&child) {
        let _ = child.kill();
        let _ = child.wait();
        return Err(e.to_string());
    }
    let (tx, rx) = std::sync::mpsc::channel();
    fn drain(
        mut stream: impl Read,
        err: bool,
        tx: std::sync::mpsc::Sender<(bool, Answer<Vec<u8>>)>,
    ) {
        let mut data = Vec::new();
        let result = stream
            .by_ref()
            .take((LIMIT + 1) as u64)
            .read_to_end(&mut data)
            .map_err(|e| e.to_string())
            .and_then(|_| {
                if data.len() > LIMIT {
                    Err("Git output exceeds 2 MiB. Use Git externally for this change.".into())
                } else {
                    Ok(data)
                }
            });
        let _ = tx.send((err, result));
    }
    let out = child.stdout.take().ok_or("Git output unavailable")?;
    let err = child.stderr.take().ok_or("Git error stream unavailable")?;
    let other = tx.clone();
    std::thread::spawn(move || drain(out, false, other));
    std::thread::spawn(move || drain(err, true, tx));
    let start = Instant::now();
    let mut streams = [Vec::new(), Vec::new()];
    let result = (|| -> Answer<String> {
        for _ in 0..2 {
            let (index, bytes) = rx
                .recv_timeout(Duration::from_secs(30).saturating_sub(start.elapsed()))
                .map_err(|_| "Git timed out. Refresh to verify repository state.")?;
            streams[index as usize] = bytes?;
        }
        loop {
            if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
                if !status.success() {
                    return Err(format!(
                        "Git failed ({status}) {}",
                        String::from_utf8_lossy(&streams[1])
                            .chars()
                            .take(800)
                            .collect::<String>()
                    ));
                }
                return String::from_utf8(std::mem::take(&mut streams[0])).map_err(|_| {
                    "Git returned non-UTF-8 data. Inspect this change externally.".into()
                });
            }
            if start.elapsed() > Duration::from_secs(30) {
                return Err("Git timed out. Refresh to verify repository state.".into());
            }
            std::thread::sleep(Duration::from_millis(10));
        }
    })();
    if result.is_err() {
        let _ = child.kill();
        let _ = child.wait();
    }
    result
}

#[derive(Serialize, Debug, Clone)]
pub struct Change {
    path: String,
    xy: String,
    conflict: bool,
}
#[derive(Serialize)]
pub struct Repo {
    session: u64,
    root: String,
    branch: String,
    history: String,
    changes: Vec<Change>,
}
#[derive(Serialize)]
pub struct Preview {
    sides: Option<(String,String)>,
    text: String,
    revision: String,
    blocked: Option<String>,
}
#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Refresh,
    Stage,
    Unstage,
    Commit,
    Close,
}
#[derive(Serialize)]
#[serde(untagged)]
pub enum Reply {
    Status(Repo),
    Review(Preview),
    Closed,
}

fn parse(raw: &str) -> Answer<(String, Vec<Change>)> {
    let mut lines = raw.split_terminator('\0');
    let branch = lines
        .next()
        .and_then(|h| h.strip_prefix("## "))
        .ok_or("Invalid Git branch record")?;
    let mut changes = Vec::new();
    for line in lines {
        let xy = line.get(..2).ok_or("Invalid Git status")?;
        let path = line
            .get(3..)
            .filter(|p| !p.is_empty() && line.as_bytes()[2] == b' ')
            .ok_or("Invalid Git path")?;
        changes.push(Change {
            path: path.into(),
            xy: xy.into(),
            conflict: matches!(xy, "DD" | "AU" | "UD" | "UA" | "DU" | "AA" | "UU"),
        });
    }
    changes.sort_by_key(|c| !c.conflict);
    Ok((branch.to_owned(), changes))
}

fn status(dir: &Path) -> Answer<(String, Vec<Change>)> {
    parse(&git(
        dir,
        &[
            "status",
            "--porcelain=v1",
            "--branch",
            "-z",
            "--no-renames",
            "--untracked-files=all",
            "--ignore-submodules=all",
        ],
    )?)
}
fn snapshot(dir: &Path, session: u64) -> Answer<Repo> {
    let (branch, changes) = status(dir)?;
    let history = if branch.starts_with("No commits yet on ") {
        String::new()
    } else {
        git(dir, &["log", "-8", "--format=%h %s", "--no-show-signature"])?
    };
    Ok(Repo {
        session,
        root: dir.display().to_string(),
        branch,
        history,
        changes,
    })
}

fn review(dir: &Path, action: Action, path: &str) -> Answer<Preview> {
    let (branch, changes) = status(dir)?;
    let unborn = branch.starts_with("No commits yet on ");
    let head = if unborn {
        String::new()
    } else {
        git(dir, &["rev-parse", "HEAD"])?
    };
    let mut hash = Sha256::new();
    hash.update([action as u8]);
    hash.update(format!("{branch}\0{head}\0{path}\0"));
    let mut blocked = None;
    let mut sides=None;
    let mut args = vec![
        "diff",
        "--no-ext-diff",
        "--no-textconv",
        "--no-renames",
        "--ignore-submodules=all",
        "--full-index",
    ];
    if action != Action::Stage {
        args.push("--cached");
    }
    let text = if action == Action::Commit {
        if changes.iter().any(|c| c.conflict) {
            return Err("Resolve all conflicts before committing.".into());
        }
        if !git(dir, &["ls-files", "--unmerged", "-z"])?.is_empty() {
            return Err("Unresolved index entries remain.".into());
        }
        // Include submodule pointers in the complete staged review.
        args.retain(|a| *a != "--ignore-submodules=all");
        let diff = git(dir, &args)?;
        if diff.is_empty() {
            return Err("No staged changes.".into());
        }
        hash.update(git(dir, &["write-tree"])?);
        diff
    } else {
        let row = changes
            .iter()
            .find(|c| c.path == path)
            .ok_or("File status changed. Refresh Git.")?;
        if path.chars().any(char::is_control)
            || path.contains('\\')
            || path
                .split('/')
                .any(|c| matches!(c, "" | "." | "..") || c.eq_ignore_ascii_case(".git"))
        {
            return Err("Unsupported Git path. Review externally.".into());
        }
        hash.update(row.xy.as_bytes());
        hash.update(git(dir, &["ls-files", "--stage", "-z", "--", path])?);
        args.extend(["--", path]);
        // Only the reviewed path. Git blob reads bypass filters and checkout hooks.
        let blob=|prefix:&str|git(dir,&["cat-file","blob",&format!("{prefix}:{path}")]).ok()
            .filter(|s|s.len()<=262144&&!s.contains('\0'));
        if action == Action::Unstage {
            if row.conflict || row.xy.starts_with([' ', '?']) {
                return Err("No staged file to unstage.".into());
            }
            let left=if row.xy.starts_with('A'){Some(String::new())}else{blob("HEAD")};
            let right=if row.xy.starts_with('D'){Some(String::new())}else{blob("")};
            sides=left.zip(right);
            git(dir, &args)?
        } else {
            if row.xy.ends_with(' ') && !row.conflict {
                return Err("No working change to stage.".into());
            }
            let file = dir.join(path);
            let content = match file.symlink_metadata() {
                Ok(meta) => {
                    if !meta.is_file()
                        || meta.len() > LIMIT as u64
                        || !file
                            .canonicalize()
                            .map_err(|e| e.to_string())?
                            .starts_with(dir)
                    {
                        return Err(
                            "Only regular files up to 2 MiB inside this repository are supported."
                                .into(),
                        );
                    }
                    let mut bytes = Vec::new();
                    fs::File::open(&file)
                        .map_err(|e| e.to_string())?
                        .take((LIMIT + 1) as u64)
                        .read_to_end(&mut bytes)
                        .map_err(|e| e.to_string())?;
                    if bytes.len() > LIMIT {
                        return Err("File grew during review. Refresh Git.".into());
                    }
                    hash.update(&bytes);
                    let body = String::from_utf8(bytes)
                        .map_err(|_| "Use external Git for binary files.")?;
                    if body.contains('\0') {
                        return Err("Use external Git for binary files.".into());
                    }
                    if row.conflict
                        && body.lines().any(|line| {
                            ["<<<<<<<", "=======", ">>>>>>>", "|||||||"]
                                .iter()
                                .any(|m| line.starts_with(m))
                        })
                    {
                        blocked=Some("Conflict markers remain. Edit and save the file externally, then refresh.".into());
                    }
                    Some(body)
                }
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
                Err(e) => return Err(e.to_string()),
            };
            if !row.conflict&&content.as_ref().map_or(true,|s|s.len()<=262144){
                let left=if row.xy=="??"{Some(String::new())}else{blob("")};
                sides=left.map(|old|(old,content.clone().unwrap_or_default()));
            }
            if row.conflict {
                let entries = git(dir, &["ls-files", "--unmerged", "-z", "--", path])?;
                let mut text = String::new();
                for rec in entries.split_terminator('\0') {
                    let meta = rec.split_once('\t').ok_or("Invalid conflict entry")?.0;
                    let fields: Vec<_> = meta.split_whitespace().collect();
                    let [_, oid, stage] = fields.as_slice() else {
                        return Err("Invalid conflict stage".into());
                    };
                    let title = match *stage {
                        "1" => "Base",
                        "2" => "Ours",
                        "3" => "Theirs",
                        _ => return Err("Unknown conflict side".into()),
                    };
                    let side = git(dir, &["cat-file", "blob", oid])?;
                    text.push_str(&format!("--- {title} ---\n{side}\n"));
                }
                text.push_str("--- Working file ---\n");
                text.push_str(content.as_deref().unwrap_or("[Deleted]"));
                text
            } else if row.xy == "??" {
                content.ok_or("File disappeared. Refresh Git.")?
            } else {
                git(dir, &args)?
            }
        }
    };
    hash.update(text.as_bytes());
    Ok(Preview {
        sides,
        text,
        revision: hash.finalize().iter().map(|b| format!("{b:02x}")).collect(),
        blocked,
    })
}

fn apply(dir: &Path, action: Action, path: &str, revision: &str, message: &str) -> Answer<()> {
    let current = review(dir, action, path)?;
    if current.revision != revision {
        return Err("Repository changed after review. Refresh Git and review again.".into());
    }
    if let Some(reason) = current.blocked {
        return Err(reason);
    }
    match action {
        Action::Stage => git(dir, &["add", "--", path])?,
        Action::Unstage => {
            if status(dir)?.0.starts_with("No commits yet on ") {
                git(dir, &["rm", "--cached", "--", path])?
            } else {
                git(dir, &["restore", "--staged", "--", path])?
            }
        }
        Action::Commit => {
            if message.trim().is_empty() || message.len() > 4096 {
                return Err("Enter a commit message up to 4096 bytes.".into());
            }
            git(dir, &["commit", "-m", message.trim()])?
        }
        _ => return Err("Invalid Git action".into()),
    };
    Ok(())
}
#[tauri::command]
pub async fn git_pick(app: tauri::AppHandle) -> Answer<Option<Repo>> {
    let Some(root) = crate::pick_folder(app).await else {
        return Ok(None);
    };
    tauri::async_runtime::spawn_blocking(move || {
        let dir = PathBuf::from(root)
            .canonicalize()
            .map_err(|e| e.to_string())?;
        if !dir.join(".git").exists()
            || !git(&dir, &["rev-parse", "--show-prefix"])?
                .trim()
                .is_empty()
        {
            return Err("Choose the root of an existing Git working tree.".into());
        }
        let mut session = SESSION.lock().map_err(|_| "Git session unavailable")?;
        let id = session.0 + 1;
        let repo = snapshot(&dir, id)?;
        *session = (id, Some(dir));
        Ok(Some(repo))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn git_action(
    session: u64,
    action: Action,
    path: String,
    revision: Option<String>,
    message: String,
) -> Answer<Reply> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = SESSION.lock().map_err(|_| "Git session unavailable")?;
        if session != state.0 {
            return Err("Repository selection changed.".into());
        }
        if action == Action::Close {
            state.1 = None;
            return Ok(Reply::Closed);
        }
        let dir = state.1.as_ref().ok_or("Select a repository first.")?;
        if !dir.join(".git").exists() || dir.canonicalize().as_ref().ok() != Some(dir) {
            return Err("Repository moved. Select the folder again.".into());
        }
        if action != Action::Refresh {
            match revision {
                None => return review(dir, action, &path).map(Reply::Review),
                Some(token) => apply(dir, action, &path, &token, &message)?,
            }
        }
        snapshot(dir, session).map(Reply::Status)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    struct Temp(PathBuf);
    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn repo() -> Temp {
        let p = std::env::temp_dir().join(format!(
            "graft-git-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&p).unwrap();
        let d = Temp(p.canonicalize().unwrap());
        git(&d.0, &["init", "-b", "main"]).unwrap();
        for (k, v) in [
            ("user.name", "Test"),
            ("user.email", "test@example.invalid"),
            ("commit.gpgsign", "false"),
            ("core.hooksPath", "disabled-hooks"),
        ] {
            git(&d.0, &["config", "--local", k, v]).unwrap();
        }
        d
    }
    fn accept(d: &Path, a: Action, p: &str) {
        let r = review(d, a, p).unwrap();
        apply(d, a, p, &r.revision, "local test").unwrap();
    }
    #[test]
    fn literal_paths_review_and_stale_index() {
        let t = repo();
        let d = &t.0;
        let p = "-file [a].txt";
        fs::write(d.join(p), "first\n").unwrap();
        fs::write(d.join("-file a.txt"), "unrelated\n").unwrap();
        let first = review(d, Action::Stage, p).unwrap();
        assert_eq!(first.sides,Some((String::new(),"first\n".into())));
        fs::write(d.join(p), "second\n").unwrap();
        assert!(apply(d, Action::Stage, p, &first.revision, "").is_err());
        assert!(review(d, Action::Stage, "../other").is_err());
        accept(d, Action::Stage, p);
        assert_eq!(git(d, &["ls-files", "-z"]).unwrap(), format!("{p}\0"));
        accept(d, Action::Unstage, p);
        assert!(d.join(p).exists());
        accept(d, Action::Stage, p);
        let before = review(d, Action::Commit, "").unwrap();
        assert!(before.sides.is_none());
        fs::write(d.join(p), "third\n").unwrap();
        assert_eq!(review(d,Action::Stage,p).unwrap().sides,Some(("second\n".into(),"third\n".into())));
        accept(d, Action::Stage, p);
        assert!(apply(d, Action::Commit, "", &before.revision, "stale").is_err());
        accept(d, Action::Commit, "");
        assert!(snapshot(d, 1).unwrap().history.contains("local test"));
        fs::remove_file(d.join(p)).unwrap();
        accept(d, Action::Stage, p);
        accept(d, Action::Unstage, p);
        assert!(!d.join(p).exists());
    }
    #[test]
    fn real_merge_requires_marker_free_review() {
        let t = repo();
        let d = &t.0;
        let p = "story.txt";
        for (i, text) in ["base\n", "ours\n", "theirs\n"].iter().enumerate() {
            if i == 1 {
                git(d, &["branch", "other"]).unwrap();
            }
            if i == 2 {
                git(d, &["switch", "other"]).unwrap();
            }
            fs::write(d.join(p), text).unwrap();
            accept(d, Action::Stage, p);
            accept(d, Action::Commit, "");
        }
        assert!(git(d, &["merge", "main"]).is_err());
        assert!(status(d).unwrap().1[0].conflict);
        let preview = review(d, Action::Stage, p).unwrap();
        assert!(preview.blocked.is_some());
        assert!(
            preview.text.contains("--- Base ---\nbase") && preview.text.contains("--- Theirs ---")
        );
        assert!(apply(d, Action::Stage, p, &preview.revision, "").is_err());
        assert!(review(d, Action::Commit, "").is_err());
        fs::write(d.join(p), "combined\n").unwrap();
        accept(d, Action::Stage, p);
        assert!(!status(d).unwrap().1[0].conflict);
        assert_eq!(fs::read_to_string(d.join(p)).unwrap(), "combined\n");
    }
}
