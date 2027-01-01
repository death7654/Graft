//! Single-buffer, user-initiated LSP requests. Never accept executable paths from packs.
use serde_json::{Value, json};
use std::{
    io::{BufRead, BufReader, Write},
    process::{Command, Stdio},
    sync::{Mutex, mpsc},
    time::Duration,
};
type Reply = Result<Value, String>;
static ACTIVE: Mutex<()> = Mutex::new(());

use crate::protocol::{frame, send};
fn request(
    input: &mut impl BufRead,
    out: &mut impl Write,
    id: u32,
    method: &str,
    params: Value,
) -> Reply {
    send(
        out,
        json!({"jsonrpc":"2.0","id":id,"method":method,"params":params}),
    )?;
    loop {
        let msg = frame(input)?;
        if msg.get("method").is_some() {
            if let Some(key) = msg.get("id") {
                send(
                    out,
                    json!({"jsonrpc":"2.0","id":key,"error":{"code":-32601,"message":"Unsupported client request"}}),
                )?;
            }
            continue;
        }
        if msg["id"] == id {
            if let Some(error) = msg.get("error") {
                return Err(error["message"]
                    .as_str()
                    .unwrap_or("Language server error")
                    .chars()
                    .take(240)
                    .collect());
            }
            return msg
                .get("result")
                .cloned()
                .ok_or_else(|| "Invalid server reply".into());
        }
    }
}
fn published(input: &mut impl BufRead, out: &mut impl Write, uri: &str) -> Reply {
    loop {
        let msg=frame(input)?;
        if let (Some(_),Some(id))=(msg.get("method"),msg.get("id")) {
            send(out,json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Unsupported client request"}}))?;
            continue;
        }
        let params=&msg["params"];
        if msg["method"]!="textDocument/publishDiagnostics" || params["uri"]!=uri ||
            (!params["version"].is_null() && params["version"]!=1) {
            continue;
        }
        let diagnostics=params["diagnostics"].as_array().ok_or("Invalid diagnostics reply")?;
        let mut items=Vec::new();
        for d in diagnostics.iter().take(100) {
            let start=&d["range"]["start"];
            let line=start["line"].as_u64().ok_or("Missing diagnostic line")?;
            let column=start["character"].as_u64().ok_or("Missing diagnostic column")?;
            let message=d["message"].as_str().ok_or("Missing diagnostic message")?;
            items.push(json!({"line":line,"column":column,"severity":d["severity"].as_u64().unwrap_or(1),
                "message":message.chars().take(1200).collect::<String>()}));
        }
        return Ok(json!({"items":items,"total":diagnostics.len()}));
    }
}

fn query(language: &str, text: String, line: u32, character: u32, hover: bool) -> Reply {
    run_server(language,text,line,character,hover,false)
}
fn run_server(language: &str, text: String, line: u32, character: u32, hover: bool, diagnostics: bool) -> Reply {
    let (name, ext) = match language {
        "c" | "cpp" => ("clangd", language),
        "python" => ("pylsp", "py"),
        _ => return Err("No language server configured".into()),
    };
    if text.len() > 512_000 {
        return Err("Language tools support up to 512 KB".into());
    }
    let _lock = ACTIVE.try_lock().map_err(|_| "Language server busy")?;
    let path = std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
        .filter(|p| p.is_absolute())
        .map(|p| p.join(format!("{name}{}", std::env::consts::EXE_SUFFIX)))
        .find(|p| p.is_file())
        .ok_or_else(|| format!("Install {name} on PATH for language tools"))?;
    let scratch = crate::runner::staging::create(&std::env::temp_dir())?;
    let dir = scratch.path();
    let uri =
        tauri::Url::from_file_path(dir.join(format!("graft-buffer-{}.{ext}", std::process::id())))
            .map_err(|_| "Invalid temporary directory")?
            .to_string();
    let mut cmd = Command::new(path);
    if name == "clangd" {
        cmd.args([
            "--background-index=false",
            "--enable-config=false",
            "--clang-tidy=false",
            "--header-insertion=never",
        ]);
    }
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
        .current_dir(dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    #[cfg(unix)]
    let _group = crate::process_group::Group::track(&child);
    let result = (|| -> Reply {
        #[cfg(windows)]
        job.attach(&child).map_err(|e| e.to_string())?;
        let mut input = BufReader::new(child.stdout.take().ok_or("Missing server output")?);
        let mut out = child.stdin.take().ok_or("Missing server input")?;
        let (tx, rx) = mpsc::sync_channel(1);
        let lang = language.to_owned();
        std::thread::Builder::new().spawn(move || {
            let reply = (|| -> Reply {
                let init = json!({
                    "processId":std::process::id(),"rootUri":null,
                    "capabilities":{
                        "general":{"positionEncodings":["utf-16"]},
                        "textDocument":{
                            "hover":{"contentFormat":["plaintext"]},
                            "completion":{"completionItem":{"snippetSupport":false}}
                        }
                    }
                });
                request(&mut input,&mut out,1,"initialize",init)?;
                send(&mut out,json!({"jsonrpc":"2.0","method":"initialized","params":{}}))?;
                let document=json!({"uri":uri,"languageId":lang,"version":1,"text":text});
                send(&mut out,json!({
                    "jsonrpc":"2.0","method":"textDocument/didOpen","params":{"textDocument":document}
                }))?;
                if diagnostics {return published(&mut input,&mut out,&uri);}
                let method=if hover {"textDocument/hover"}else{"textDocument/completion"};
                let params=json!({"textDocument":{"uri":uri},"position":{"line":line,"character":character}});
                request(&mut input,&mut out,2,method,params)
            })();
            let _=tx.send(reply);
        }).map_err(|e|e.to_string())?;
        rx.recv_timeout(Duration::from_secs(8))
            .map_err(|_| "Language server timed out")?
    })();
    let _ = child.kill();
    let _ = child.wait();
    result
}
#[tauri::command]
pub async fn editor_diagnostics(language:String,text:String) -> Reply {
    tauri::async_runtime::spawn_blocking(move || run_server(&language,text,0,0,false,true))
        .await.map_err(|e|e.to_string())?
}

#[tauri::command]
pub async fn editor_lsp(
    language: String,
    text: String,
    line: u32,
    character: u32,
    hover: bool,
) -> Reply {
    tauri::async_runtime::spawn_blocking(move || query(&language, text, line, character, hover))
        .await
        .map_err(|e| e.to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rpc_frames() {
        let mut data = vec![];
        send(&mut data, json!({"method":"notify"})).unwrap();
        send(&mut data, json!({"id":1,"method":"unsupported"})).unwrap();
        send(&mut data, json!({"id":1,"result":"λ"})).unwrap();
        let mut output = vec![];
        assert_eq!(
            request(
                &mut data.as_slice(),
                &mut output,
                1,
                "initialize",
                json!({})
            )
            .unwrap(),
            "λ"
        );
        assert!(String::from_utf8(output).unwrap().contains("-32601"));
        for n in [5, 2000001] {
            assert!(frame(&mut format!("Content-Length: {n}\r\n\r\n{{}}").as_bytes()).is_err());
        }
        assert!(query("other", String::new(), 0, 0, false).is_err());
    }
    #[test]
    fn accepts_only_current_buffer_diagnostics() {
        let mut data=Vec::new();
        for (uri,version) in [("file:///other",1),("file:///buffer",0),("file:///buffer",1)] {
            send(&mut data,json!({"jsonrpc":"2.0","method":"textDocument/publishDiagnostics",
                "params":{"uri":uri,"version":version,"diagnostics":[{"message":format!("{uri}-{version}"),
                    "severity":2,"range":{"start":{"line":3,"character":5}}}]}})).unwrap();
        }
        let result=published(&mut data.as_slice(),&mut Vec::new(),"file:///buffer").unwrap();
        assert_eq!(result["items"][0]["message"],"file:///buffer-1");
        assert_eq!(result["items"][0]["column"],5);
    }

    #[test]
    fn installed_clangd() {
        if std::env::var_os("GRAFT_REQUIRE_CLANGD").is_none() {
            return;
        }
        let src = "struct Box { int count; }; void f(){ Box b; b.";
        let v = query("cpp", format!("{src} }}"), 0, src.len() as u32, false).unwrap();
        assert!(v.to_string().contains("count"), "{v}");
        let v = query(
            "c",
            "int count; int f(){ return count; }".into(),
            0,
            29,
            true,
        )
        .unwrap();
        assert!(v["contents"].to_string().contains("count"), "{v}");
    }
}
