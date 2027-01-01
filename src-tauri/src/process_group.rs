//! POSIX process groups isolate cancellation from Graft's own group. A process
//! that creates a new session can still leave the group. This is not a sandbox.
use std::os::unix::process::CommandExt;
use std::process::{Child, Command};

pub struct Group(libc::pid_t);
pub fn configure(cmd: &mut Command) {
    cmd.process_group(0);
}
impl Group {
    pub fn track(child: &Child) -> Self {
        Self(child.id() as libc::pid_t)
    }
}
impl Drop for Group {
    fn drop(&mut self) {
        if self.0 > 1 {
            // SAFETY: the group was created by process_group(0) on this child.
            unsafe {
                libc::killpg(self.0, libc::SIGKILL);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cleanup_closes_descendant_pipe_after_leader_exit() {
        use std::{io::Read, process::Stdio, sync::mpsc, time::Duration};
        let mut cmd = Command::new("/bin/sh");
        cmd.args(["-c", "/bin/sleep 10 & exit 0"])
            .stdout(Stdio::piped());
        configure(&mut cmd);
        let mut child = cmd.spawn().unwrap();
        let group = Group::track(&child);
        let mut pipe = child.stdout.take().unwrap();
        assert!(child.wait().unwrap().success());
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let _ = tx.send(pipe.read(&mut [0]));
        });
        // The background process still holds the write end after sh exits.
        assert!(matches!(
            rx.recv_timeout(Duration::from_millis(100)),
            Err(mpsc::RecvTimeoutError::Timeout)
        ));
        drop(group);
        assert_eq!(rx.recv_timeout(Duration::from_secs(3)).unwrap().unwrap(), 0);
    }

    #[test]
    fn cleanup_targets_the_child_group() {
        let mut cmd = Command::new("/bin/sleep");
        cmd.arg("5");
        configure(&mut cmd);
        let mut child = cmd.spawn().unwrap();
        let group = Group::track(&child);
        assert_ne!(group.0, unsafe { libc::getpgrp() });
        drop(group);
        assert!(!child.wait().unwrap().success());
    }
}
