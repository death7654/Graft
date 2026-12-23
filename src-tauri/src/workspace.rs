//! Projects inside a folder the user chooses. Removing only deletes files Graft wrote.
use std::fs;
use std::path::{Component, Path, PathBuf};

const LIST: &str = ".graft-files";

/// A relative path made of ordinary, non-hidden names.
pub fn safe_rel(name: &str) -> Result<PathBuf, String> {
    let ok = !name.is_empty()
        && !name.contains('\\')
        && Path::new(name).components().all(|c| matches!(c, Component::Normal(p) if !p.to_string_lossy().starts_with('.')));
    if ok { Ok(PathBuf::from(name)) } else { Err(format!("\"{name}\" is not a valid file path")) }
}

fn project(root: &Path, name: &str) -> Result<PathBuf, String> {
    if !root.is_absolute() {
        return Err("The working folder must be a full path".into());
    }
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("Use only letters, digits, - and _ in the project name".into());
    }
    Ok(root.join(name))
}

pub fn save(root: &Path, name: &str, files: &[(String, String)]) -> Result<PathBuf, String> {
    let dir = project(root, name)?;
    let text = |e: std::io::Error| e.to_string();
    let mut written = fs::read_to_string(dir.join(LIST)).unwrap_or_default();
    if written.is_empty() && dir.exists() && fs::read_dir(&dir).map_err(text)?.next().is_some() {
        return Err(format!("{} already exists and is not a Graft project", dir.display()));
    }
    for (file, content) in files {
        let path = dir.join(safe_rel(file)?);
        fs::create_dir_all(path.parent().unwrap_or(&dir)).map_err(text)?;
        fs::write(path, content).map_err(text)?;
        if !written.lines().any(|l| l == file) {
            written.push_str(file);
            written.push('\n');
        }
    }
    fs::write(dir.join(LIST), written).map_err(text)?;
    Ok(dir)
}

pub fn list(root: &Path) -> Vec<String> {
    let mut out: Vec<String> = fs::read_dir(root).into_iter().flatten().flatten()
        .filter(|e| e.path().join(LIST).is_file())
        .filter_map(|e| e.file_name().into_string().ok())
        .collect();
    out.sort();
    out
}

pub fn load(root: &Path, name: &str) -> Result<String, String> {
    fs::read_to_string(project(root, name)?.join("project.json")).map_err(|e| e.to_string())
}

/// Returns true if the folder is gone, false if other files (such as build output) were kept.
pub fn remove(root: &Path, name: &str) -> Result<bool, String> {
    let dir = project(root, name)?;
    let written = fs::read_to_string(dir.join(LIST)).map_err(|_| "Not a Graft project".to_string())?;
    for file in written.lines() {
        let rel = safe_rel(file)?;
        let _ = fs::remove_file(dir.join(&rel));
        for parent in rel.ancestors().skip(1).filter(|p| !p.as_os_str().is_empty()) {
            let _ = fs::remove_dir(dir.join(parent)); // only succeeds when empty
        }
    }
    let _ = fs::remove_file(dir.join(LIST));
    Ok(fs::remove_dir(&dir).is_ok())
}
