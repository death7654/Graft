//! Projects inside a folder the user chooses. Removing only deletes files Graft wrote.
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs;
use std::io::{ErrorKind, Read, Write};
use std::sync::Mutex;

static WRITER: Mutex<()> = Mutex::new(());
const BACKUP: &str = ".graft-previous";
use std::path::{Component, Path, PathBuf};

const LIST: &str = ".graft-files";

// Windows interprets device names even when they have file extensions.
fn reserved(part:&str)->bool{
    let stem=part.split('.').next().unwrap_or("").trim_end().to_ascii_uppercase();
    matches!(stem.as_str(),"CON"|"PRN"|"AUX"|"NUL"|"CONIN$"|"CONOUT$") ||
        (stem.starts_with("COM")||stem.starts_with("LPT")) &&
        matches!(&stem[3..],"1"|"2"|"3"|"4"|"5"|"6"|"7"|"8"|"9"|"\u{b9}"|"\u{b2}"|"\u{b3}")
}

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
    if name.split('/').any(reserved){return Err("Reserved Windows device path".into());}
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
    safe_rel(name)?;
    let folder=root.join(name);
    check_path(&folder)?;
    Ok(folder)
}

pub(crate) fn check_path(path: &Path) -> Result<(), String> {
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

use std::borrow::Cow;
use std::collections::HashMap;

#[derive(Clone, Copy, serde::Deserialize)]
pub enum Encoding {
    #[serde(rename = "utf8-bom")]
    Utf8Bom,
    #[serde(rename = "utf16le")]
    Little,
    #[serde(rename = "utf16be")]
    Big,
}

pub fn encode(text: &str, encoding: Option<Encoding>) -> Cow<'_, [u8]> {
    match encoding {
        None => Cow::Borrowed(text.as_bytes()),
        Some(Encoding::Utf8Bom) => {
            Cow::Owned([b"\xef\xbb\xbf".as_slice(), text.as_bytes()].concat())
        }
        Some(order) => {
            let words = std::iter::once(0xfeff).chain(text.encode_utf16());
            Cow::Owned(
                words
                    .flat_map(|w| {
                        if matches!(order, Encoding::Little) {
                            w.to_le_bytes()
                        } else {
                            w.to_be_bytes()
                        }
                    })
                    .collect(),
            )
        }
    }
}

mod recovery;
use recovery::Journal;
pub use recovery::configure as configure_recovery;

const REVISIONS: &str = ".graft-revisions";

#[derive(serde::Serialize, serde::Deserialize)]
struct Baseline {
    version: u8,
    manifest: String,
    files: BTreeMap<String, String>,
}

fn fingerprint_hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8] = b"0123456789abcdef";
    let mut result = String::with_capacity(bytes.len() * 2);
    for &byte in bytes {
        result.push(DIGITS[usize::from(byte >> 4)] as char);
        result.push(DIGITS[usize::from(byte & 15)] as char);
    }
    result
}

fn digest(bytes: &[u8]) -> String {
    fingerprint_hex(&Sha256::digest(bytes))
}

fn file_digest(path: &Path) -> Result<String, String> {
    let mut file = fs::File::open(path).map_err(|e| e.to_string())?;
    if !file.metadata().map_err(|e| e.to_string())?.is_file() {
        return Err("Expected a regular file".into());
    }
    let mut hash = Sha256::new();
    let mut buffer = [0u8; 65536];
    loop {
        let size = file.read(&mut buffer).map_err(|e| e.to_string())?;
        if size == 0 {
            break;
        }
        hash.update(&buffer[..size]);
    }
    Ok(fingerprint_hex(&hash.finalize()))
}

impl Baseline {
    fn bytes(&self) -> Result<Vec<u8>, String> {
        serde_json::to_vec(self).map_err(|e| e.to_string())
    }

    fn read(dir: &Path, written: &str) -> Result<Self, String> {
        let path = dir.join(REVISIONS);
        check_path(&path)?;
        let manifest = digest(written.as_bytes());
        match fs::read(&path) {
            Ok(raw) => {
                let index: Self = serde_json::from_slice(&raw)
                    .map_err(|_| "Unreadable Graft file index. Save under a new name.")?;
                if index.version != 1
                    || index.manifest != manifest
                    || written.lines().any(|file| !index.files.contains_key(file))
                {
                    return Err(
                        "Project file list changed outside Graft. Save under a new name.".into(),
                    );
                }
                Ok(index)
            }
            Err(e) if e.kind() == ErrorKind::NotFound => {
                // Existing projects acquire a baseline on open, without a disk write.
                let mut files = BTreeMap::new();
                for file in written.lines() {
                    let data = file_digest(&target(dir, file)?)
                        .map_err(|e| format!("Cannot read {file}: {e}"))?;
                    files.insert(file.to_owned(), data);
                }
                Ok(Self {
                    version: 1,
                    manifest,
                    files,
                })
            }
            Err(e) => Err(e.to_string()),
        }
    }

    fn verify(&self, dir: &Path, written: &str) -> Result<(), String> {
        for file in written.lines() {
            let path = target(dir, file)?;
            let actual = file_digest(&path)
                .map_err(|e| format!("Cannot verify {file}: {e}. Save under a new name."))?;
            if self.files.get(file) != Some(&actual) {
                return Err(format!(
                    "{file} changed outside Graft. Save under a new name to preserve both versions."
                ));
            }
        }
        Ok(())
    }
}

#[derive(serde::Serialize)]
pub struct Opened {
    pub recovery: Option<String>,
    pub json: String,
    pub revision: String,
    pub conflict: Option<String>,
}

#[derive(serde::Serialize)]
pub struct Saved {
    pub path: PathBuf,
    pub revision: String,
}

pub fn open(root: &Path, name: &str) -> Result<Opened, String> {
    let _guard = WRITER.lock().map_err(|_| "Project writer unavailable")?;
    let dir = project(root, name)?;
    let _session = Journal::start(&dir)?;
    check_path(&dir.join(LIST))?;
    let written = fs::read_to_string(dir.join(LIST)).map_err(|e| e.to_string())?;
    let json = load(root, name)?;
    let index = Baseline::read(&dir, &written)?;
    if index.files.get("project.json") != Some(&digest(json.as_bytes())) {
        return Ok(Opened {
            recovery: _session.recovery,
            json,
            revision: String::new(),
            conflict: Some("project.json changed outside Graft. Save under a new name.".into()),
        });
    }
    let conflict = index.verify(&dir, &written).err();
    Ok(Opened {
        recovery: _session.recovery,
        json,
        revision: digest(&index.bytes()?),
        conflict,
    })
}

#[cfg(test)]
fn save(root: &Path, name: &str, files: &[(String, String)]) -> Result<PathBuf, String> {
    save_encoded(root, name, files, &HashMap::new())
}

#[cfg(test)]
fn save_encoded(
    root: &Path,
    name: &str,
    files: &[(String, String)],
    encodings: &HashMap<String, Encoding>,
) -> Result<PathBuf, String> {
    let revision = if root.join(name).join(LIST).exists() {
        Some(open(root, name)?.revision)
    } else {
        None
    };
    save_checked(root, name, files, encodings, revision.as_deref()).map(|saved| saved.path)
}

pub fn save_checked(
    root: &Path,
    name: &str,
    files: &[(String, String)],
    encodings: &HashMap<String, Encoding>,
    expected: Option<&str>,
) -> Result<Saved, String> {
    let _guard = WRITER.lock().map_err(|_| "Project writer unavailable")?;
    let dir = project(root, name)?;
    fs::create_dir_all(root).map_err(|e| e.to_string())?;
    let session = Journal::start(&dir)?;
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
    let mut index = Baseline::read(&dir, &written)?;
    if !written.is_empty() {
        let revision = digest(&index.bytes()?);
        match expected {
            None => {
                return Err(
                    "Project already exists. Open it from Projects first or save under a new name."
                        .into(),
                );
            }
            Some(value) if value != revision => return Err(
                "A newer project revision exists. Save under a new name or reopen from Projects."
                    .into(),
            ),
            _ => (),
        }
        index.verify(&dir, &written)?;
    } else if expected.is_some() {
        return Err("Project was removed. Save under a new name.".into());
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
            changes.push((file, path, content, encodings.get(file).copied()));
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
    if encodings.keys().any(|p| {
        !p.starts_with("sources/") || !tracked.contains(p) || !seen.contains(&p.to_lowercase())
    }) {
        return Err("Encoding metadata must reference a source copy in this save".into());
    }
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut journal = session;
    let result = (|| {
        if current.exists() {
            let old = fs::read(&current).map_err(text)?;
            if old != snapshot.as_bytes() {
                journal.write(&dir.join(BACKUP), &old)?;
            }
        }
        for (file, path, content, encoding) in changes {
            let data = encode(content, encoding);
            journal.write(&path, &data)?;
            index.files.insert(file.clone(), digest(&data));
        }
        index.manifest = digest(written.as_bytes());
        index
            .files
            .insert("project.json".into(), digest(snapshot.as_bytes()));
        journal.write(&dir.join(LIST), written.as_bytes())?;
        journal.write(&dir.join(REVISIONS), &index.bytes()?)?;
        journal.write(&current, snapshot.as_bytes())
    })();
    journal.finish(result)?;
    Ok(Saved {
        path: dir,
        revision: digest(&index.bytes()?),
    })
}

pub fn previous(root: &Path, name: &str) -> Result<String, String> {
    let _guard = WRITER.lock().map_err(|_| "Project writer unavailable")?;
    let dir = project(root, name)?;
    let _session = Journal::start(&dir)?;
    check_path(&dir.join(BACKUP))?;
    fs::read_to_string(dir.join(BACKUP)).map_err(|e| format!("No readable previous save: {e}"))
}

pub fn list(root: &Path) -> Vec<String> {
    let mut out: Vec<String> = fs::read_dir(root)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| {
            check_path(&e.path()).is_ok() && e.path().is_dir() &&
                ((check_path(&e.path().join(LIST)).is_ok() && e.path().join(LIST).is_file()) || recovery::pending(&e.path()))
        })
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
    let _session = Journal::start(&dir)?;
    check_path(&dir.join(LIST))?;
    check_path(&dir.join(BACKUP))?;
    let written =
        fs::read_to_string(dir.join(LIST)).map_err(|_| "Not a Graft project".to_string())?;
    Baseline::read(&dir, &written)?.verify(&dir, &written)?;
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
    let _ = fs::remove_file(dir.join(REVISIONS));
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
    fn failed_save_restores_sources_manifest_and_previous_snapshot() {
        let root = std::env::temp_dir();
        let name = format!(
            "rollback_{}_{}",
            std::process::id(),
            std::time::UNIX_EPOCH.elapsed().unwrap().as_nanos()
        );
        let mut files = vec![
            ("project.json".into(), "first".into()),
            ("sources/a.py".into(), "a\r\n".into()),
        ];
        let encodings = HashMap::from([("sources/a.py".into(), Encoding::Big)]);
        let dir = save_encoded(&root, &name, &files, &encodings).unwrap();
        files[0].1 = "second".into();
        save_encoded(&root, &name, &files, &encodings).unwrap();
        let list = fs::read(dir.join(LIST)).unwrap();
        fs::write(dir.join("blocked"), "user").unwrap();
        files[0].1 = "third".into();
        files[1].1 = "changed".into();
        files.push(("new.txt".into(), "new".into()));
        files.push(("blocked/fail.txt".into(), "fail".into()));
        assert!(save_encoded(&root, &name, &files, &encodings).is_err());
        assert_eq!(
            fs::read(dir.join("sources/a.py")).unwrap(),
            [254, 255, 0, 97, 0, 13, 0, 10]
        );
        assert_eq!(previous(&root, &name).unwrap(), "first");
        assert_eq!(load(&root, &name).unwrap(), "second");
        assert_eq!(fs::read(dir.join(LIST)).unwrap(), list);
        assert!(!dir.join("new.txt").exists());
        assert_eq!(fs::read(dir.join("blocked")).unwrap(), b"user");
        fs::remove_file(dir.join("blocked")).unwrap();
        assert!(remove(&root, &name).unwrap());
    }

    #[test]
    fn source_bytes_preserve_unicode() {
        assert_eq!(&*encode("a", Some(Encoding::Utf8Bom)), b"\xef\xbb\xbfa");
        assert_eq!(
            &*encode("\u{1f331}", Some(Encoding::Little)),
            &[255, 254, 60, 216, 49, 223]
        );
    }

    fn isolated_name() -> String {
        format!(
            "revision_{}_{}",
            std::process::id(),
            std::time::UNIX_EPOCH.elapsed().unwrap().as_nanos()
        )
    }

    #[test]
    fn external_edit_survives_reopen_save_and_remove() {
        let root = std::env::temp_dir();
        let name = isolated_name();
        let mut files = vec![
            ("project.json".into(), "first".into()),
            ("sources/a.txt".into(), "data".into()),
        ];
        let saved = save_checked(&root, &name, &files, &HashMap::new(), None).unwrap();
        let source = saved.path.join("sources/a.txt");
        fs::write(&source, b"edit").unwrap();
        let opened = open(&root, &name).unwrap();
        assert!(opened.conflict.unwrap().contains("sources/a.txt"));
        files[0].1 = "next".into();
        let result = save_checked(&root, &name, &files, &HashMap::new(), Some(&saved.revision));
        assert!(result.err().unwrap().contains("sources/a.txt"));
        assert!(remove(&root, &name).is_err());
        assert_eq!(fs::read(&source).unwrap(), b"edit");
        assert_eq!(load(&root, &name).unwrap(), "first");
        assert!(!saved.path.join(BACKUP).exists());
        fs::remove_file(&source).unwrap();
        assert!(
            save_checked(&root, &name, &files, &HashMap::new(), Some(&saved.revision)).is_err()
        );
        assert!(!source.exists());
        fs::write(&source, b"data").unwrap();
        assert!(remove(&root, &name).unwrap());
    }

    #[test]
    fn stale_window_cannot_overwrite_a_newer_save() {
        let root = std::env::temp_dir();
        let name = isolated_name();
        let save_version = |text: &str, expected: Option<&str>| {
            save_checked(
                &root,
                &name,
                &[("project.json".into(), text.into())],
                &HashMap::new(),
                expected,
            )
        };
        let first = save_version("1", None).unwrap();
        let second = save_version("2", Some(&first.revision)).unwrap();
        assert_ne!(first.revision, second.revision);
        assert!(save_version("3", Some(&first.revision)).is_err());
        assert!(save_version("3", None).is_err());
        assert_eq!(open(&root, &name).unwrap().json, "2");
        assert_eq!(previous(&root, &name).unwrap(), "1");
        assert!(remove(&root, &name).unwrap());
    }

    #[test]
    fn legacy_open_is_read_only_and_manifest_tampering_is_rejected() {
        let root = std::env::temp_dir();
        let name = isolated_name();
        let dir = root.join(&name);
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join(LIST), "project.json\n").unwrap();
        fs::write(dir.join("project.json"), "{}").unwrap();
        let initial = open(&root, &name).unwrap();
        assert!(!dir.join(REVISIONS).exists());
        save_checked(
            &root,
            &name,
            &[("project.json".into(), "{}".into())],
            &HashMap::new(),
            Some(&initial.revision),
        )
        .unwrap();
        assert!(dir.join(REVISIONS).exists());
        fs::write(dir.join(LIST), "project.json\nmine.txt\n").unwrap();
        fs::write(dir.join("mine.txt"), "mine").unwrap();
        assert!(remove(&root, &name).is_err());
        assert_eq!(fs::read(dir.join("mine.txt")).unwrap(), b"mine");
        fs::remove_file(dir.join("mine.txt")).unwrap();
        fs::write(dir.join(LIST), "project.json\n").unwrap();
        assert!(remove(&root, &name).unwrap());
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
