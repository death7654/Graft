//! Durable save plans are private app data, never instructions from an imported folder.
use super::{BACKUP, LIST, REVISIONS, check_path, digest, file_digest, replace, target};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
    sync::OnceLock,
};

static STORE: OnceLock<PathBuf> = OnceLock::new();

pub fn configure(path: PathBuf) {
    STORE.get_or_init(|| path.join("workspace-recovery"));
}

fn slot(dir: &Path) -> Result<PathBuf, String> {
    #[cfg(test)]
    let store = STORE.get_or_init(|| {
        std::env::temp_dir().join(format!("graft-recovery-tests-{}", std::process::id()))
    });
    #[cfg(not(test))]
    let store = STORE.get().ok_or("Recovery storage unavailable")?;
    let parent = dir.parent().ok_or("Missing working folder")?;
    let root = parent.canonicalize().map_err(|e| e.to_string())?;
    let path = root.join(dir.file_name().ok_or("Missing project name")?);
    #[cfg(windows)]
    let path = PathBuf::from(path.to_str().ok_or("Invalid project path")?.to_lowercase());
    Ok(store.join(digest(path.as_os_str().as_encoded_bytes())))
}

pub fn pending(dir: &Path) -> bool {
    slot(dir).is_ok_and(|s| s.join("plan.json").is_file())
}

#[derive(Serialize, Deserialize)]
struct Change {
    name: String,
    before: Option<String>,
    after: String,
}
#[derive(Default, Serialize, Deserialize)]
struct Plan {
    version: u8,
    rollback: bool,
    changes: Vec<Change>,
    created: std::collections::BTreeSet<PathBuf>,
}

fn destination(dir: &Path, name: &str) -> Result<PathBuf, String> {
    check_path(dir)?;
    if matches!(name, LIST | BACKUP | REVISIONS) {
        let path = dir.join(name);
        check_path(&path)?;
        Ok(path)
    } else {
        if name.split('/').any(|p| p == "." || p == "..") {
            return Err("Invalid recovery path".into());
        }
        target(dir, name)
    }
}

fn fingerprint(path: &Path) -> Result<Option<String>, String> {
    if !path.try_exists().map_err(|e| e.to_string())? {
        return Ok(None);
    }
    file_digest(path).map(Some)
}

pub(super) struct Journal {
    dir: PathBuf,
    store: PathBuf,
    plan: Plan,
    _lock: crate::writer_lock::WriterLock,
    pub(super) recovery: Option<String>,
}

impl Journal {
    pub(super) fn start(dir: &Path) -> Result<Self, String> {
        check_path(dir)?;
        let store = slot(dir)?;
        check_path(&store)?;
        fs::create_dir_all(&store).map_err(|e| e.to_string())?;
        let lock_path = store.join("writer.lock");
        check_path(&lock_path)?;
        let lock = fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(lock_path)
            .map_err(|e| e.to_string())?;
        let lock = crate::writer_lock::WriterLock::acquire(lock).map_err(|error| match error {
            std::fs::TryLockError::WouldBlock => "Another Graft instance is saving this project.".to_owned(),
            std::fs::TryLockError::Error(e) => format!("Cannot lock the project for saving: {e}"),
        })?;
        let mut journal = Self {
            dir: dir.to_owned(),
            store,
            plan: Plan {
                version: 1,
                ..Plan::default()
            },
            _lock: lock,
            recovery: None,
        };
        let manifest = journal.manifest();
        check_path(&manifest)?;
        if manifest.try_exists().map_err(|e| e.to_string())? {
            journal.plan = serde_json::from_slice(&fs::read(&manifest).map_err(|e| e.to_string())?)
                .map_err(|_| format!("Unreadable recovery plan at {}", manifest.display()))?;
            if journal.plan.version != 1 {
                return Err("Incompatible recovery plan".into());
            }
            journal.apply().map_err(|e| {
                format!(
                    "Recovery paused: {e}. Saved copies: {}",
                    journal.store.display()
                )
            })?;
            fs::remove_file(&manifest).map_err(|e| e.to_string())?;
            journal.recovery = Some(
                if journal.plan.rollback {
                    "Restored the project after an interrupted rollback."
                } else {
                    "Finished an interrupted project save."
                }
                .to_owned(),
            );
        }
        journal.cleanup()?;
        journal.plan = Plan {
            version: 1,
            ..Plan::default()
        };
        Ok(journal)
    }

    fn manifest(&self) -> PathBuf {
        self.store.join("plan.json")
    }
    fn image(&self, i: usize, old: bool) -> PathBuf {
        self.store
            .join(format!("{i}.{}", if old { "before" } else { "after" }))
    }

    // Remove only private files we recognize, after the plan is retired.
    fn cleanup(&self) -> Result<(), String> {
        for entry in fs::read_dir(&self.store).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            let name = entry.file_name();
            if name
                .to_str()
                .and_then(|s| s.split_once('.'))
                .is_some_and(|(n, ext)| {
                    n.parse::<usize>().is_ok() && matches!(ext, "before" | "after")
                })
            {
                check_path(&entry.path())?;
                fs::remove_file(entry.path()).map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    }

    pub(super) fn write(&mut self, path: &Path, bytes: &[u8]) -> Result<(), String> {
        let name = path
            .strip_prefix(&self.dir)
            .map_err(|_| "Outside project")?
            .to_str()
            .ok_or("Invalid source path")?
            .replace('\\', "/");
        if destination(&self.dir, &name)? != path {
            return Err("Invalid save path".into());
        }
        let i = self.plan.changes.len();
        let before = match fs::read(path) {
            Ok(old) => {
                if old == bytes {
                    return Ok(());
                }
                replace(&self.image(i, true), &old)?;
                Some(digest(&old))
            }
            Err(e) if e.kind() == ErrorKind::NotFound => None,
            Err(e) => return Err(e.to_string()),
        };
        for parent in path.ancestors().skip(1) {
            if parent == self.dir || parent.exists() {
                break;
            }
            self.plan.created.insert(parent.to_owned());
        }
        replace(&self.image(i, false), bytes)?;
        self.plan.changes.push(Change {
            name,
            before,
            after: digest(bytes),
        });
        Ok(())
    }

    fn publish(&self) -> Result<(), String> {
        replace(
            &self.manifest(),
            &serde_json::to_vec(&self.plan).map_err(|e| e.to_string())?,
        )
    }

    fn needed(&self, change: &Change) -> Result<bool, String> {
        let path = destination(&self.dir, &change.name)?;
        let actual = fingerprint(&path)?;
        if actual != change.before && actual.as_ref() != Some(&change.after) {
            return Err(format!("{} changed outside Graft", change.name));
        }
        Ok(if self.plan.rollback {
            actual != change.before
        } else {
            actual.as_ref() != Some(&change.after)
        })
    }

    fn verify(&self) -> Result<(), String> {
        // Check the entire batch before touching even the first target.
        for (i, c) in self.plan.changes.iter().enumerate() {
            self.needed(c)?;
            for (old, expected) in [(false, Some(&c.after)), (true, c.before.as_ref())] {
                if let Some(hash) = expected {
                    let image = self.image(i, old);
                    check_path(&image)?;
                    if file_digest(&image)? != *hash {
                        return Err(format!("Damaged recovery data for {}", c.name));
                    }
                }
            }
        }
        Ok(())
    }

    fn apply(&self) -> Result<(), String> {
        self.verify()?;
        self.install()
    }

    fn install(&self) -> Result<(), String> {
        let rollback = self.plan.rollback;
        let len = self.plan.changes.len();
        for n in 0..len {
            let i = if rollback { len - 1 - n } else { n };
            let c = &self.plan.changes[i];
            if !self.needed(c)? {
                continue;
            }
            let path = destination(&self.dir, &c.name)?;
            if rollback && c.before.is_none() {
                fs::remove_file(&path).map_err(|e| e.to_string())?;
                for parent in path.ancestors().skip(1) {
                    if parent == self.dir || !self.plan.created.contains(parent) {
                        break;
                    }
                    if fs::remove_dir(parent).is_err() {
                        break;
                    }
                }
            } else {
                let data = fs::read(self.image(i, rollback)).map_err(|e| e.to_string())?;
                replace(&path, &data)?;
            }
        }
        Ok(())
    }

    pub(super) fn finish(mut self, result: Result<(), String>) -> Result<(), String> {
        if result.is_err() || self.plan.changes.is_empty() {
            self.cleanup()?;
            return result;
        }
        if let Err(error) = self.verify() {
            self.cleanup()?;
            return Err(error);
        }
        self.publish()?;
        let result = self.install();
        if let Err(error) = &result {
            self.plan.rollback = true;
            self.publish()
                .map_err(|e| format!("{error}. Cannot record rollback: {e}"))?;
            self.apply().map_err(|e| {
                format!(
                    "{error}. Rollback paused: {e}. Copies: {}",
                    self.store.display()
                )
            })?;
        }
        fs::remove_file(self.manifest()).map_err(|e| e.to_string())?;
        self.cleanup()?;
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn fixture() -> PathBuf {
        let path = std::env::temp_dir().join(format!(
            "graft_wal_{}_{}",
            std::process::id(),
            std::time::UNIX_EPOCH.elapsed().unwrap().as_nanos()
        ));
        fs::create_dir(&path).unwrap();
        path
    }

    #[test]
    fn process_exit_mid_commit() {
        const CHILD: &str = "GRAFT_TEST_PENDING_TRANSACTION";
        if let Some(value) = std::env::var_os(CHILD) {
            let dir = PathBuf::from(value);
            STORE
                .set(PathBuf::from(std::env::var_os("GRAFT_TEST_STORE").unwrap()))
                .unwrap();
            let mut journal = Journal::start(&dir).unwrap();
            journal.write(&dir.join("main.py"), b"second").unwrap();
            journal
                .write(&dir.join("sources/lib.py"), b"library")
                .unwrap();
            journal
                .write(&dir.join(LIST), b"main.py\nsources/lib.py\nproject.json\n")
                .unwrap();
            journal
                .write(&dir.join("project.json"), b"new snapshot")
                .unwrap();
            journal.publish().unwrap();
            replace(&dir.join("main.py"), b"second").unwrap();
            std::process::exit(70);
        }
        let root = fixture();
        let dir = root.join("example");
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join("main.py"), b"first").unwrap();
        let status = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "workspace::recovery::tests::process_exit_mid_commit",
            ])
            .env(CHILD, &dir)
            .env("GRAFT_TEST_STORE", slot(&dir).unwrap().parent().unwrap())
            .status()
            .unwrap();
        assert_eq!(status.code(), Some(70));
        assert!(!dir.join("project.json").exists());
        assert_eq!(fs::read(dir.join("main.py")).unwrap(), b"second");
        assert!(super::super::list(&root).contains(&"example".to_owned()));
        let opened = super::super::open(&root, "example").unwrap();
        assert_eq!(opened.json, "new snapshot");
        assert!(opened.recovery.is_some());
        assert!(
            super::super::open(&root, "example")
                .unwrap()
                .recovery
                .is_none()
        );
        assert_eq!(fs::read(dir.join("sources/lib.py")).unwrap(), b"library");
        assert!(!pending(&dir));
        assert_eq!(
            super::super::open(&root, "example").unwrap().revision,
            opened.revision
        );
        assert!(super::super::remove(&root, "example").unwrap());
        fs::remove_dir(root).unwrap();
    }

    #[test]
    fn interrupted_rollback_and_writer_lock() {
        let dir = fixture();
        let original = dir.join("before");
        let addition = dir.join("nested/added");
        fs::write(&original, b"original").unwrap();
        let mut journal = Journal::start(&dir).unwrap();
        assert!(Journal::start(&dir).is_err());
        journal.write(&original, b"changed").unwrap();
        journal.write(&addition, b"new").unwrap();
        journal.publish().unwrap();
        journal.apply().unwrap();
        journal.plan.rollback = true;
        journal.publish().unwrap();
        drop(journal);
        drop(Journal::start(&dir).unwrap());
        assert_eq!(fs::read(&original).unwrap(), b"original");
        assert!(!dir.join("nested").exists());
        fs::remove_file(original).unwrap();
        fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn recovery_refuses_conflicts_and_corrupted_staging_before_writing() {
        let dir = fixture();
        let a = dir.join("a");
        let b = dir.join("b");
        fs::write(&b, b"original").unwrap();
        let mut journal = Journal::start(&dir).unwrap();
        journal.write(&a, b"a").unwrap();
        journal.write(&b, b"b").unwrap();
        let staged = journal.image(1, false);
        journal.publish().unwrap();
        drop(journal);
        fs::write(&b, b"external").unwrap();
        assert!(Journal::start(&dir).is_err());
        assert!(!a.exists());
        assert_eq!(fs::read(&b).unwrap(), b"external");
        fs::write(&b, b"original").unwrap();
        fs::write(&staged, b"corrupt").unwrap();
        assert!(Journal::start(&dir).is_err());
        assert!(!a.exists());
        fs::write(&staged, b"b").unwrap();
        drop(Journal::start(&dir).unwrap());
        assert_eq!(fs::read(&b).unwrap(), b"b");
        fs::remove_file(a).unwrap();
        fs::remove_file(b).unwrap();
        fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn unpublished_preparation_is_discarded() {
        let dir = fixture();
        let mut journal = Journal::start(&dir).unwrap();
        let file = dir.join("main");
        journal.write(&file, b"not committed").unwrap();
        let staged = journal.image(0, false);
        drop(journal);
        drop(Journal::start(&dir).unwrap());
        assert!(!staged.exists());
        assert!(!file.exists());
        assert!(destination(&dir, "../outside").is_err());
        assert!(destination(&dir, "nested/../../outside").is_err());
        fs::remove_dir(dir).unwrap();
    }
}
