//! Bound the lifetime of Windows compiler and program descendants to a single invocation.
//! This is resource accounting, not a filesystem or network sandbox.
use std::io;
use std::mem::size_of;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::process::Child;
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_JOB_MEMORY,
    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
    JobObjectExtendedLimitInformation, SetInformationJobObject,
};

pub struct ProcessJob(OwnedHandle);

impl ProcessJob {
    pub fn new() -> io::Result<Self> {
        // SAFETY: both optional parameters are null. A successful call returns an owned,
        // non-inheritable handle. OwnedHandle closes it on every exit, including errors.
        let raw = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
        if raw.is_null() {
            return Err(io::Error::last_os_error());
        }
        let handle = unsafe { OwnedHandle::from_raw_handle(raw) };
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags =
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_JOB_MEMORY;
        limits.JobMemoryLimit = 2 * 1024 * 1024 * 1024usize;
        // SAFETY: limits has exactly the layout and length required by the selected class.
        let ok = unsafe {
            SetInformationJobObject(
                handle.as_raw_handle(),
                JobObjectExtendedLimitInformation,
                std::ptr::from_ref(&limits).cast(),
                size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            )
        };
        if ok == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(Self(handle))
    }

    pub fn attach(&self, child: &Child) -> io::Result<()> {
        // SAFETY: both handles remain live for the duration of the API call.
        let ok = unsafe { AssignProcessToJobObject(self.0.as_raw_handle(), child.as_raw_handle()) };
        if ok == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;
    #[test]
    fn closing_job_terminates_its_worker() {
        use std::io::{BufRead, BufReader};
        use std::process::Stdio;
        use std::time::{Duration, Instant};
        const CHILD: &str = "GRAFT_JOB_TEST_WORKER";
        if std::env::var_os(CHILD).is_some() {
            println!("GRAFT_READY");
            std::thread::sleep(Duration::from_secs(15));
            std::process::exit(72);
        }
        let job = ProcessJob::new().unwrap();
        let mut child = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "job::tests::closing_job_terminates_its_worker",
                "--nocapture",
            ])
            .env(CHILD, "1")
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        if let Err(e) = job.attach(&mut child) {
            let _ = child.kill();
            let _ = child.wait();
            panic!("attach failed: {e}");
        }
        let ready = BufReader::new(child.stdout.take().unwrap())
            .lines()
            .map_while(Result::ok)
            .any(|s| s.contains("GRAFT_READY"));
        assert!(ready && child.try_wait().unwrap().is_none());
        let started = Instant::now();
        drop(job);
        // Windows may report a zero exit code on job closure. Prove termination
        // by observing a live worker that exits before its sleep can finish.
        assert_ne!(child.wait().unwrap().code(), Some(72));
        assert!(started.elapsed() < Duration::from_secs(5));
    }
}
