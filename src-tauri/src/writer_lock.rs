use std::fs::File;
use std::fs::TryLockError;

/// Owns only successfully acquired locks. A failed contender must never unlock.
pub(crate) struct WriterLock(File);

impl WriterLock {
    pub(crate) fn acquire(file: File) -> Result<Self, TryLockError> {
        file.try_lock()?;
        Ok(Self(file))
    }
}

impl Drop for WriterLock {
    fn drop(&mut self) {
        // On Unix a concurrent fork can hold a duplicate until exec. Closing
        // our descriptor alone would leave the lock held during that window.
        // The file is still closed automatically if explicit unlock fails.
        let _ = self.0.unlock();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn release_does_not_wait_for_a_duplicate_descriptor_to_close() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("writer.lock");
        let open = || File::options().read(true).write(true).open(&path).unwrap();
        let file = File::create(&path).unwrap();
        let duplicate = file.try_clone().unwrap();
        let first = WriterLock::acquire(file).unwrap();
        for _ in 0..2 {
            assert!(matches!(
                WriterLock::acquire(open()),
                Err(TryLockError::WouldBlock)
            ));
        }
        drop(first);
        let next = WriterLock::acquire(open()).unwrap();
        drop(duplicate);
        assert!(matches!(
            WriterLock::acquire(open()),
            Err(TryLockError::WouldBlock)
        ));
        drop(next);
        drop(WriterLock::acquire(open()).unwrap());
    }
}
