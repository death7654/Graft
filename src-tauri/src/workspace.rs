//! Projects inside a folder the user chooses. Removing only deletes files Graft wrote.
use std::fs;
use std::io::{ErrorKind, Write};
use std::sync::Mutex;

static WRITER: Mutex<()> = Mutex::new(());
const BACKUP: &str = ".graft-previous";
use std::path::{Component, Path, PathBuf};

const LIST: &str = ".graft-files";

/// A relative path made of ordinary, non-hidden names.
pub fn safe_rel(name: &str) -> Result<PathBuf, String> {
    let ok = !name.is_empty()
        && !name.contains(['\\', ':', '*', '?', '"', '<', '>', '|'])
        && !name.chars().any(char::is_control)
        && name
            .split('/')
            .all(|part| !part.is_empty() && !part.ends_with([' ', '.']))
        && Path::new(name)
            .components()
            .all(|c| matches!(c, Component::Normal(p) if !p.to_string_lossy().starts_with('.')));
    if ok {
        Ok(PathBuf::from(name))
    } else {
        Err(format!("\"{name}\" is not a valid file path"))
    }
}

fn project(root: &Path, name: &str) -> Result<PathBuf, String> {
    if !root.is_absolute() {
        return Err("The working folder must be a full path".into());
    }
    if name.is_empty()
        || !name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("Use only letters, digits, - and _ in the project name".into());
    }
    Ok(root.join(name))
}

fn check_path(path: &Path) -> Result<(), String> {
    match fs::symlink_metadata(path) {
        Ok(meta) => {
            #[cfg(windows)]
            {
                use std::os::windows::fs::MetadataExt;
                if meta.file_attributes() & 0x400 != 0 {
                    return Err(format!("Linked project path {}", path.display()));
                }
            }
            if meta.is_symlink() {
                return Err(format!("Linked project path {}", path.display()));
            }
            Ok(())
        }
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

fn target(dir: &Path, file: &str) -> Result<PathBuf, String> {
    let mut path = dir.to_owned();
    for part in safe_rel(file)?.components() {
        path.push(part);
        check_path(&path)?;
    }
    Ok(path)
}

// The replacement stays on the destination volume. A failed write leaves the old file intact.
fn replace(path: &Path, data: &[u8]) -> Result<(), String> {
    let parent = path.parent().ok_or("Missing project directory")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let stamp = std::time::UNIX_EPOCH
        .elapsed()
        .map_err(|e| e.to_string())?
        .as_nanos();
    let temp = parent.join(format!(".graft-{}-{stamp}.tmp", std::process::id()));
    let mut f = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp)
        .map_err(|e| e.to_string())?;
    let result = (|| -> std::io::Result<()> {
        f.write_all(data)?;
        if let Ok(old) = fs::metadata(path) {
            f.set_permissions(old.permissions())?;
        }
        f.sync_all()?;
        drop(f);
        fs::rename(&temp, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(temp);
    }
    result.map_err(|e| e.to_string())
}

pub fn save(root: &Path, name: &str, files: &[(String, String)]) -> Result<PathBuf, String> {
    let _guard = WRITER.lock().map_err(|_| "Project writer unavailable")?;
    let dir = project(root, name)?;
    check_path(&dir)?;
    check_path(&dir.join(LIST))?;
    check_path(&dir.join(BACKUP))?;
    let text = |e: std::io::Error| e.to_string();
    let mut written = match fs::read_to_string(dir.join(LIST)) {
        Ok(s) => s,
        Err(e) if e.kind() == ErrorKind::NotFound => String::new(),
        Err(e) => return Err(text(e)),
    };
    if written.is_empty() && dir.exists() && fs::read_dir(&dir).map_err(text)?.next().is_some() {
        return Err(format!(
            "{} already exists and is not a Graft project",
            dir.display()
        ));
    }
    let mut tracked: std::collections::HashSet<String> =
        written.lines().map(str::to_owned).collect();
    let mut seen = std::collections::HashSet::new();
    let mut changes = Vec::new();
    let mut snapshot = None;
    for (file, content) in files {
        let path = target(&dir, file)?;
        if !seen.insert(file.to_lowercase()) {
            return Err(format!("Duplicate path {file}"));
        }
        if path.exists() && (!tracked.contains(file) || !path.is_file()) {
            return Err(format!("Refusing to overwrite untracked path {file}"));
        }
        if tracked.insert(file.clone()) {
            written.push_str(file);
            written.push('\n');
        }
        if file == "project.json" {
            snapshot = Some(content);
        } else {
            changes.push((path, content));
        }
    }
    for file in &seen {
        for parent in Path::new(file).ancestors().skip(1) {
            if seen.contains(parent.to_string_lossy().as_ref()) {
                return Err("File and directory conflict".into());
            }
        }
    }
    let snapshot = snapshot.ok_or("Missing project.json")?;
    let current = dir.join("project.json");
    if current.exists() {
        let old = fs::read(&current).map_err(text)?;
        if old != snapshot.as_bytes() {
            replace(&dir.join(BACKUP), &old)?;
        }
    }
    // Commit the authoritative project snapshot last. Generated outputs are rebuildable.
    for (path, content) in changes {
        if fs::read(&path).is_ok_and(|old| old == content.as_bytes()) {
            continue;
        }
        replace(&path, content.as_bytes())?;
    }
    replace(&dir.join(LIST), written.as_bytes())?;
    replace(&current, snapshot.as_bytes())?;
    Ok(dir)
}

pub fn previous(root: &Path, name: &str) -> Result<String, String> {
    let dir = project(root, name)?;
    check_path(&dir)?;
    check_path(&dir.join(BACKUP))?;
    fs::read_to_string(dir.join(BACKUP)).map_err(|e| format!("No readable previous save: {e}"))
}

pub fn list(root: &Path) -> Vec<String> {
    let mut out: Vec<String> = fs::read_dir(root)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().join(LIST).is_file())
        .filter_map(|e| e.file_name().into_string().ok())
        .collect();
    out.sort();
    out
}

pub fn load(root: &Path, name: &str) -> Result<String, String> {
    let dir = project(root, name)?;
    check_path(&dir)?;
    fs::read_to_string(target(&dir, "project.json")?).map_err(|e| e.to_string())
}

/// Returns true if the folder is gone, false if other files (such as build output) were kept.
pub fn remove(root: &Path, name: &str) -> Result<bool, String> {
    let dir = project(root, name)?;
    let _guard = WRITER.lock().map_err(|_| "Project writer unavailable")?;
    check_path(&dir)?;
    check_path(&dir.join(LIST))?;
    check_path(&dir.join(BACKUP))?;
    let written =
        fs::read_to_string(dir.join(LIST)).map_err(|_| "Not a Graft project".to_string())?;
    for file in written.lines() {
        target(&dir, file)?;
    }
    for file in written.lines() {
        let rel = safe_rel(file)?;
        let _ = fs::remove_file(dir.join(&rel));
        for parent in rel
            .ancestors()
            .skip(1)
            .filter(|p| !p.as_os_str().is_empty())
        {
            let _ = fs::remove_dir(dir.join(parent)); // only succeeds when empty
        }
    }
    let _ = fs::remove_file(dir.join(BACKUP));
    let _ = fs::remove_file(dir.join(LIST));
    Ok(fs::remove_dir(&dir).is_ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_previous_snapshot_and_refuses_untracked_files() {
        let root = std::env::temp_dir();
        let name = format!(
            "graft_recovery_{}_{}",
            std::process::id(),
            std::time::UNIX_EPOCH.elapsed().unwrap().as_nanos()
        );
        let project = |v: &str| ("project.json".to_string(), v.to_string());
        let dir = save(&root, &name, &[project("one")]).unwrap();
        save(&root, &name, &[project("two")]).unwrap();
        fs::write(dir.join("notes.txt"), "mine").unwrap();
        assert!(
            save(
                &root,
                &name,
                &[project("three"), ("notes.txt".into(), "overwrite".into())]
            )
            .is_err()
        );
        assert_eq!(previous(&root, &name).unwrap(), "one");
        assert_eq!(load(&root, &name).unwrap(), "two");
        assert!(!remove(&root, &name).unwrap());
        assert_eq!(fs::read_to_string(dir.join("notes.txt")).unwrap(), "mine");
        fs::remove_file(dir.join("notes.txt")).unwrap();
        fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn repeated_saves_track_each_file_once() {
        let root = std::env::temp_dir();
        let name = format!(
            "graft_test_{}_{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        );
        let dir = root.join(&name);
        fs::create_dir(&dir).unwrap();
        let mut files: Vec<_> = (0..256)
            .map(|n| (format!("src/m{n}.py"), n.to_string()))
            .collect();
        files.push(("project.json".to_owned(), "{}".to_owned()));
        save(&root, &name, &files).unwrap();
        files[0].1 = "changed".to_owned();
        save(&root, &name, &files).unwrap();
        assert_eq!(
            fs::read_to_string(dir.join(LIST)).unwrap().lines().count(),
            files.len()
        );
        assert_eq!(
            fs::read_to_string(dir.join("src/m0.py")).unwrap(),
            "changed"
        );
        assert_eq!(load(&root, &name).unwrap(), "{}");
        assert!(remove(&root, &name).unwrap());
    }
}
