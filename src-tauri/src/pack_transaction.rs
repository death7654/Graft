use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs, io,
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard},
};

static WRITER: Mutex<()> = Mutex::new(());

type Fingerprint = [u8; 32];
#[derive(serde::Serialize, serde::Deserialize)]
struct Entry {
    id: String,
    original: Option<Fingerprint>,
    replacement: Fingerprint,
}

fn fingerprint(path: &Path) -> Result<Option<Fingerprint>, String> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_file() => fs::read(path)
            .map(|bytes| Some(Sha256::digest(bytes).into()))
            .map_err(|e| format!("Cannot read {}: {e}", path.display())),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        _ => Err(format!("Expected a regular file at {}", path.display())),
    }
}

fn scratch(dir: &Path) -> PathBuf {
    let tick = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    dir.join(format!(".pack-{}-{tick}", std::process::id()))
}

// Renaming the journal is the commit point. A crash during cleanup must
// never cause a completed installation to be rolled back on next launch.
fn retire(dir: &Path, entries: &[Entry]) -> Result<(), String> {
    let retired = scratch(dir);
    fs::rename(dir.join(".installing"), &retired).map_err(|e| e.to_string())?;
    cleanup(&retired, entries);
    Ok(())
}

fn cleanup(path: &Path, entries: &[Entry]) {
    for entry in entries {
        for suffix in ["new", "old"] {
            let _ = fs::remove_file(path.join(format!("{}.{suffix}", entry.id)));
        }
    }
    let _ = fs::remove_file(path.join("inventory.json"));
    if let Err(e) = fs::remove_dir(path) {
        eprintln!("Pack staging files remain at {}: {e}", path.display());
    }
}

fn recover(dir: &Path) -> Result<(), String> {
    let stage = dir.join(".installing");
    match fs::symlink_metadata(&stage) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(()),
        Ok(meta) if meta.is_dir() => (),
        _ => return Err("Invalid pack recovery directory".into()),
    }
    let inventory = stage.join("inventory.json");
    if !fs::symlink_metadata(&inventory).is_ok_and(|m| m.is_file()) {
        return Err("Missing recovery inventory".into());
    }
    let bytes = fs::read(inventory).map_err(|e| e.to_string())?;
    let entries: Vec<Entry> = serde_json::from_slice(&bytes)
        .map_err(|_| "Legacy or invalid recovery inventory".to_owned())?;
    let mut seen = HashSet::new();
    let mut restore = Vec::new();
    for entry in &entries {
        let id = crate::safe_stem(&entry.id)?;
        if !seen.insert(id.to_ascii_lowercase()) {
            return Err(format!("Duplicate pack {id}"));
        }
        let dest = dir.join(format!("{id}.json"));
        let current = fingerprint(&dest)?;
        // Covers both unpublished entries and recovery interrupted mid-rollback.
        if current == entry.original {
            continue;
        }
        if current != Some(entry.replacement)
            || stage
                .join(format!("{id}.new"))
                .try_exists()
                .map_err(|e| e.to_string())?
        {
            return Err(format!("{id}.json was changed outside the installation"));
        }
        let backup = stage.join(format!("{id}.old"));
        if entry.original.is_some() && fingerprint(&backup)? != entry.original {
            return Err(format!("Missing or damaged backup for {id}"));
        }
        restore.push((dest, backup, entry));
    }
    for (dest, backup, entry) in restore.into_iter().rev() {
        if fingerprint(&dest)? != Some(entry.replacement) {
            return Err(format!("{} changed during recovery", dest.display()));
        }
        if entry.original.is_some() {
            fs::rename(backup, &dest)
        } else {
            fs::remove_file(&dest)
        }
        .map_err(|e| format!("Cannot restore {}: {e}", dest.display()))?;
    }
    retire(dir, &entries)
}

// Hold both guards for the complete operation, including recovery and listing.
pub fn lock(dir: &Path) -> Result<(crate::writer_lock::WriterLock, MutexGuard<'static, ()>), String> {
    let guard = WRITER
        .lock()
        .map_err(|_| "Language pack storage is unavailable")?;
    let file = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(dir.join(".pack.lock"))
        .map_err(|e| e.to_string())?;
    let file = crate::writer_lock::WriterLock::acquire(file).map_err(|e| {
        format!("Language packs are busy. Retry after the other window finishes. {e}")
    })?;
    recover(dir).map_err(|e| {
        format!(
            "{e}. Preserve and inspect {}",
            dir.join(".installing").display()
        )
    })?;
    Ok((file, guard))
}

pub fn save(dir: &Path, packs: &[(String, String)]) -> Result<(), String> {
    save_with(dir, packs, |src, dest| fs::rename(src, dest))
}

fn save_with(
    dir: &Path,
    packs: &[(String, String)],
    publish: impl Fn(&Path, &Path) -> io::Result<()>,
) -> Result<(), String> {
    let mut seen = HashSet::new();
    for (id, _) in packs {
        if !seen.insert(crate::safe_stem(id)?.to_ascii_lowercase()) {
            return Err(format!("Duplicate language id {id}"));
        }
    }
    let _guard = lock(dir)?;
    let scratch = scratch(dir);
    fs::create_dir(&scratch).map_err(|e| e.to_string())?;
    let stage = dir.join(".installing");
    let mut entries = Vec::new();
    let prepared = (|| -> Result<(), String> {
        for (id, text) in packs {
            let dest = dir.join(format!("{id}.json"));
            let original = fingerprint(&dest)?;
            entries.push(Entry {
                id: id.clone(),
                original,
                replacement: Sha256::digest(text.as_bytes()).into(),
            });
            if original.is_some() {
                let backup = scratch.join(format!("{id}.old"));
                fs::copy(&dest, &backup).map_err(|e| e.to_string())?;
                if fingerprint(&backup)? != original {
                    return Err(format!("{id} changed during backup"));
                }
            }
            fs::write(scratch.join(format!("{id}.new")), text).map_err(|e| e.to_string())?;
        }
        let data = serde_json::to_vec(&entries).map_err(|e| e.to_string())?;
        fs::write(scratch.join("inventory.json"), data).map_err(|e| e.to_string())?;
        fs::rename(&scratch, &stage).map_err(|e| e.to_string())
    })();
    if let Err(error) = prepared {
        cleanup(&scratch, &entries);
        return Err(error);
    }
    let result = (|| -> Result<(), String> {
        for entry in &entries {
            let dest = dir.join(format!("{}.json", entry.id));
            if fingerprint(&dest)? != entry.original {
                return Err(format!("{} changed during installation", dest.display()));
            }
            publish(&stage.join(format!("{}.new", entry.id)), &dest)
                .map_err(|e| format!("Cannot install {}: {e}", dest.display()))?;
        }
        retire(dir, &entries)
    })();
    if let Err(error) = result {
        return match recover(dir) {
            Ok(()) => Err(error),
            Err(reason) => Err(format!(
                "{error}. Recovery failed: {reason}. Inspect {}",
                stage.display()
            )),
        };
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restores_existing_and_removes_new_packs_on_publish_failure() {
        let dir = std::env::temp_dir().join(format!("graft-pack-test-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join("first.json"), "original").unwrap();
        let packs: Vec<_> = ["first", "second", "third"]
            .iter()
            .map(|id| (id.to_string(), "new".to_string()))
            .collect();
        let result = save_with(&dir, &packs, |src, dest| {
            if dest.ends_with("third.json") {
                return Err(io::Error::from(io::ErrorKind::PermissionDenied));
            }
            fs::rename(src, dest)
        });
        assert!(result.unwrap_err().contains("third.json"));
        assert_eq!(
            fs::read_to_string(dir.join("first.json")).unwrap(),
            "original"
        );
        assert!(!dir.join("second.json").exists());
        assert!(!dir.join(".installing").exists());
        save(&dir, &packs).unwrap();
        assert_eq!(fs::read_to_string(dir.join("first.json")).unwrap(), "new");
        fs::remove_dir_all(dir).unwrap();
    }

    fn interrupted(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("graft-pack-{}-{label}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let stage = dir.join(".installing");
        fs::create_dir(&stage).unwrap();
        fs::write(stage.join("first.old"), "previous").unwrap();
        fs::write(dir.join("first.json"), "updated").unwrap();
        fs::write(dir.join("second.json"), "added").unwrap();
        fs::write(stage.join("third.new"), "waiting").unwrap();
        let entries = [
            Entry {
                id: "first".into(),
                original: fingerprint(&stage.join("first.old")).unwrap(),
                replacement: Sha256::digest(b"updated").into(),
            },
            Entry {
                id: "second".into(),
                original: None,
                replacement: Sha256::digest(b"added").into(),
            },
            Entry {
                id: "third".into(),
                original: None,
                replacement: Sha256::digest(b"waiting").into(),
            },
        ];
        fs::write(
            stage.join("inventory.json"),
            serde_json::to_vec(&entries).unwrap(),
        )
        .unwrap();
        dir
    }

    #[test]
    fn listing_recovers_before_exposing_any_part_of_a_batch() {
        let dir = interrupted("listing");
        let expected = vec![("first.json".to_owned(), "previous".to_owned())];
        assert_eq!(crate::read_language_packs(&dir).unwrap(), expected);
        assert_eq!(crate::read_language_packs(&dir).unwrap(), expected);
        assert!(!dir.join(".installing").exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn resumes_a_partly_completed_rollback() {
        let dir = interrupted("resume");
        fs::remove_file(dir.join("second.json")).unwrap();
        drop(lock(&dir).unwrap());
        assert_eq!(
            fs::read_to_string(dir.join("first.json")).unwrap(),
            "previous"
        );
        assert!(!dir.join("third.json").exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn refuses_to_overwrite_external_edits_or_use_damaged_backups() {
        let dir = interrupted("conflict");
        let stage = dir.join(".installing");
        fs::write(dir.join("second.json"), "user edit").unwrap();
        assert!(lock(&dir).is_err());
        assert_eq!(
            fs::read_to_string(dir.join("first.json")).unwrap(),
            "updated"
        );
        assert_eq!(
            fs::read_to_string(dir.join("second.json")).unwrap(),
            "user edit"
        );
        fs::write(dir.join("second.json"), "added").unwrap();
        fs::write(stage.join("first.old"), "damaged").unwrap();
        assert!(lock(&dir).is_err());
        assert!(dir.join("second.json").exists());
        assert!(stage.join("inventory.json").exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn competing_process_lock_blocks_recovery() {
        let dir = interrupted("locked");
        let writer = fs::File::create(dir.join(".pack.lock")).unwrap();
        let writer = crate::writer_lock::WriterLock::acquire(writer).unwrap();
        assert!(lock(&dir).is_err());
        assert_eq!(
            fs::read_to_string(dir.join("first.json")).unwrap(),
            "updated"
        );
        drop(writer);
        drop(lock(&dir).unwrap());
        assert_eq!(
            fs::read_to_string(dir.join("first.json")).unwrap(),
            "previous"
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn preserves_legacy_inventory_for_manual_review() {
        let dir = interrupted("legacy");
        let inventory = dir.join(".installing/inventory.json");
        fs::write(&inventory, br#"[["first",true]]"#).unwrap();
        assert!(lock(&dir).is_err());
        assert!(inventory.exists());
        assert_eq!(
            fs::read_to_string(dir.join("first.json")).unwrap(),
            "updated"
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn rejects_conflicting_ids_before_staging() {
        let packs = [("test".into(), "{}".into()), ("TEST".into(), "{}".into())];
        assert!(
            save(&std::env::temp_dir(), &packs)
                .unwrap_err()
                .contains("Duplicate")
        );
    }
}
