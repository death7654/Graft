//! LLDB DAP client. The webview can resume a specific stop, never issue arbitrary adapter requests.
use crate::{
    protocol::{frame, send},
    runner::{Live, RunRequest, RunResult, STOP},
};
use serde_json::{Value, json};
use std::{
    io::BufReader,
    path::Path,
    process::{ChildStdin, Command, Stdio},
    sync::{
        Mutex,
        atomic::{AtomicU64, Ordering},
        mpsc,
    },
    time::{Duration, Instant},
};

pub type Notify = Box<dyn Fn(Value) -> Result<(), String> + Send>;
#[derive(serde::Deserialize)]
pub struct Settings {
    session: String,
    lines: Vec<u32>,
    condition: String,
}
impl Settings {
    pub fn validate(&self, req: &RunRequest) -> Result<(), String> {
        let compiler = Path::new(&req.command).file_stem().and_then(|s| s.to_str());
        if !matches!(compiler, Some("clang" | "clang++"))
            || !req.compiled
            || req.project
            || !req.stdin.is_empty()
        {
            return Err("Debug requires a Clang file build with empty stdin".into());
        }
        let count = req.code.lines().count();
        if self.lines.is_empty()
            || self.lines.len() > 32
            || self.lines.iter().any(|&n| n == 0 || n as usize > count)
            || self.condition.len() > 256
            || self.session.len() > 64
        {
            return Err("Choose up to 32 valid breakpoint lines and a short condition".into());
        }
        Ok(())
    }
}
static NEXT: AtomicU64 = AtomicU64::new(1);
static WAITING: Mutex<Option<(u64, mpsc::Sender<String>)>> = Mutex::new(None);
static ACTIVE: Mutex<()> = Mutex::new(());
#[tauri::command]
pub fn debug_step(ticket: u64, action: String) -> Result<(), String> {
    if !matches!(action.as_str(), "continue" | "next" | "stepIn" | "stepOut") {
        return Err("Unsupported debug action".into());
    }
    let mut slot = WAITING.lock().map_err(|_| "Debugger unavailable")?;
    let (id, tx) = slot.as_ref().ok_or("Debugger is running")?;
    if *id != ticket {
        return Err("Stale debugger stop".into());
    }
    tx.send(action).map_err(|_| "Debugger closed")?;
    *slot = None;
    Ok(())
}

struct Adapter {
    seq: u32,
    pipe: ChildStdin,
    messages: mpsc::Receiver<Result<Value, String>>,
    stop: u64,
    deadline: Instant,
    limit: Duration,
    live: Live,
    output: RunResult,
}
impl Adapter {
    fn ask(&mut self, command: &str, args: Value) -> Result<(), String> {
        self.seq += 1;
        send(
            &mut self.pipe,
            json!({"seq":self.seq,"type":"request","command":command,"arguments":args}),
        )
    }
    fn check(&self) -> Result<(), String> {
        if STOP.load(Ordering::SeqCst) != self.stop {
            return Err("Stopped by you".into());
        }
        if Instant::now() > self.deadline {
            return Err("Debug time limit reached".into());
        }
        Ok(())
    }
    fn pause(
        &mut self,
        settings: &Settings,
        notify: &Notify,
        frames: &Value,
        vars: &Value,
        reason: &str,
        thread: u64,
    ) -> Result<(), String> {
        let ticket = NEXT.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();
        *WAITING.lock().map_err(|_| "Debugger unavailable")? = Some((ticket, tx));
        let mut rows = Vec::new();
        for v in vars.as_array().into_iter().flatten().take(100) {
            let value: String = v["value"]
                .as_str()
                .unwrap_or("")
                .chars()
                .take(512)
                .collect();
            rows.push(json!({"name":v["name"],"value":value,"type":v["type"]}));
        }
        notify(
            json!({"session":settings.session,"ticket":ticket,"reason":reason,"frames":frames,"locals":rows}),
        )?;
        self.deadline = Instant::now() + Duration::from_secs(300);
        loop {
            self.check()?;
            match rx.recv_timeout(Duration::from_millis(50)) {
                Ok(action) => {
                    self.deadline = Instant::now() + self.limit;
                    return self.ask(&action, json!({"threadId":thread}));
                }
                Err(mpsc::RecvTimeoutError::Timeout) => continue,
                Err(_) => return Err("Debugger disconnected".into()),
            }
        }
    }
    fn drive(
        &mut self,
        settings: &Settings,
        bin: &Path,
        src: &Path,
        notify: Notify,
    ) -> Result<(), String> {
        self.ask("initialize",json!({"adapterID":"lldb","clientID":"graft","linesStartAt1":true,"columnsStartAt1":true,"pathFormat":"path","supportsRunInTerminalRequest":false}))?;
        let mut thread = 0;
        let mut reason = String::new();
        let mut frames = Value::Null;
        loop {
            self.check()?;
            let msg = match self.messages.recv_timeout(Duration::from_millis(50)) {
                Ok(msg) => msg?,
                Err(mpsc::RecvTimeoutError::Timeout) => continue,
                Err(_) => return Err("LLDB disconnected".into()),
            };
            let body = &msg["body"];
            if msg["type"] == "event" {
                match msg["event"].as_str().unwrap_or("") {
                    "initialized" => {
                        let points: Vec<_> = settings
                            .lines
                            .iter()
                            .map(|line| {
                                let mut p = json!({"line":line});
                                if !settings.condition.is_empty() {
                                    p["condition"] = json!(settings.condition)
                                }
                                p
                            })
                            .collect();
                        self.ask(
                            "setBreakpoints",
                            json!({"source":{"path":src},"breakpoints":points}),
                        )?;
                    }
                    "stopped" => {
                        thread = body["threadId"].as_u64().ok_or("Missing thread id")?;
                        reason = body["description"]
                            .as_str()
                            .or(body["reason"].as_str())
                            .unwrap_or("paused")
                            .to_owned();
                        self.ask("stackTrace", json!({"threadId":thread,"levels":24}))?;
                    }
                    "output" => {
                        let dest = if body["category"] == "stdout" {
                            &mut self.output.stdout
                        } else {
                            &mut self.output.stderr
                        };
                        if let Some(text) = body["output"].as_str() {
                            let mut size = text.len().min(65536 - dest.len());
                            while !text.is_char_boundary(size) {
                                size -= 1
                            }
                            if size > 0 {
                                dest.push_str(&text[..size]);
                                (self.live)(&text[..size]);
                            }
                        }
                    }
                    "exited" => self.output.code = body["exitCode"].as_i64().map(|v| v as i32),
                    "terminated" => return Ok(()),
                    _ => {}
                }
                continue;
            }
            if msg["type"] != "response" {
                return Err("Unexpected LLDB request".into());
            }
            let cmd = msg["command"].as_str().unwrap_or("");
            if msg["success"] != true {
                return Err(format!(
                    "LLDB {cmd}: {}",
                    msg["message"].as_str().unwrap_or("request failed")
                ));
            }
            match cmd {
                "initialize" => {
                    let launch = json!({
                        "program":bin, "cwd":bin.parent(), "stopOnEntry":false,
                        "disableASLR":false, "console":"internalConsole"
                    });
                    self.ask("launch", launch)?;
                }
                "setBreakpoints" => {
                    for point in body["breakpoints"].as_array().into_iter().flatten() {
                        if point["verified"] != true {
                            (self.live)(
                                "Breakpoint pending or unresolved. Check executable lines and debug symbols.\n",
                            );
                        }
                    }
                    self.ask("configurationDone", json!({}))?;
                }
                "stackTrace" => {
                    frames = body["stackFrames"].clone();
                    let id = frames[0]["id"].as_i64().ok_or("No stack frame available")?;
                    self.ask("scopes", json!({"frameId":id}))?;
                }
                "scopes" => {
                    let locals = body["scopes"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .find(|s| s["presentationHint"] == "locals" || s["name"] == "Locals");
                    if let Some(scope) = locals {
                        let args =
                            json!({"variablesReference":scope["variablesReference"],"count":100});
                        self.ask("variables", args)?;
                    } else {
                        self.pause(settings, &notify, &frames, &Value::Null, &reason, thread)?;
                    }
                }
                "variables" => self.pause(
                    settings,
                    &notify,
                    &frames,
                    &body["variables"],
                    &reason,
                    thread,
                )?,
                _ => {}
            }
        }
    }
}

pub fn launch(
    settings: &Settings,
    bin: &Path,
    src: &Path,
    stop: u64,
    limit: Duration,
    live: Live,
    notify: Notify,
) -> Result<RunResult, String> {
    let _guard = ACTIVE
        .try_lock()
        .map_err(|_| "Another debug session is active")?;
    let path = std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
        .filter(|p| p.is_absolute())
        .map(|p| p.join(format!("lldb-dap{}", std::env::consts::EXE_SUFFIX)))
        .find(|p| p.is_file())
        .ok_or("Install lldb-dap on PATH")?;
    let mut cmd = Command::new(path);
    #[cfg(windows)]
    let job = crate::job::ProcessJob::new().map_err(|e| e.to_string())?;
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    #[cfg(unix)]
    crate::process_group::configure(&mut cmd);
    let mut child = cmd
        .current_dir(bin.parent().ok_or("Invalid executable path")?)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    #[cfg(unix)]
    let _group = crate::process_group::Group::track(&child);
    let result = (|| {
        #[cfg(windows)]
        job.attach(&child).map_err(|e| e.to_string())?;
        let mut input = BufReader::new(child.stdout.take().ok_or("Missing adapter output")?);
        let (tx, messages) = mpsc::sync_channel(32);
        std::thread::Builder::new()
            .spawn(move || {
                loop {
                    let msg = frame(&mut input);
                    let failed = msg.is_err();
                    if tx.send(msg).is_err() || failed {
                        break;
                    }
                }
            })
            .map_err(|e| e.to_string())?;
        let mut adapter = Adapter {
            seq: 0,
            pipe: child.stdin.take().ok_or("Missing adapter input")?,
            messages,
            stop,
            limit,
            deadline: Instant::now() + limit,
            live,
            output: RunResult {
                stage: "run",
                code: None,
                stdout: String::new(),
                stderr: String::new(),
            },
        };
        adapter.drive(settings, bin, src, notify)?;
        Ok::<_, String>(adapter.output)
    })();
    if let Ok(mut slot) = WAITING.lock() {
        *slot = None;
    }
    let _ = child.kill();
    let _ = child.wait();
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::runner::run;
    #[test]
    fn rejects_arbitrary_commands_and_stale_stops() {
        assert!(debug_step(0, "evaluate".into()).is_err());
        assert!(debug_step(0, "next".into()).is_err());
    }
    #[test]
    fn live_lldb() {
        if std::env::var_os("GRAFT_REQUIRE_LLDB").is_none() {
            return;
        }
        for (cmd, entry) in [("clang", "sample.c"), ("clang++", "sample.cpp")] {
            let dir =
                std::env::temp_dir().join(format!("graft-dap-{}-{entry}", std::process::id()));
            std::fs::create_dir(&dir).unwrap();
            let req = RunRequest {
                container_image: None,
                command: cmd.into(),
                entry: entry.into(),
                code: "int main(void) {\n  int value = 41;\n  value += 1;\n  return value;\n}\n"
                    .into(),
                project: false,
                compiled: true,
                flags: vec![],
                libs: vec![],
                extra: vec![],
                timeout_secs: 20,
                stdin: String::new(),
                debug: Some(Settings {
                    session: "fixture".into(),
                    lines: vec![3],
                    condition: String::new(),
                }),
            };
            let (tx, rx) = mpsc::channel();
            let notify = Box::new(move |event: Value| {
                let ticket = event["ticket"].as_u64().unwrap();
                let action = if event["frames"][0]["line"] == 3 {
                    "next"
                } else {
                    "continue"
                };
                tx.send(event).unwrap();
                debug_step(ticket, action.into())
            });
            let result = run(
                &req,
                &dir,
                std::sync::Arc::new(|s| eprintln!("{s}")),
                notify,
            );
            let _ = std::fs::remove_dir_all(&dir);
            let output = result.unwrap();
            assert_eq!(output.code, Some(42), "{output:?}");
            let stops: Vec<_> = rx.try_iter().collect();
            assert_eq!(stops.len(), 2, "{stops:?}");
            for (i, stop) in stops.iter().enumerate() {
                assert_eq!(stop["frames"][0]["line"], 3 + i, "{stop}");
                assert!(
                    stop["locals"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .any(|v| v["name"] == "value" && v["value"] == (41 + i).to_string()),
                    "{stop}"
                );
            }
        }
    }
}
