#[cfg(unix)]
mod process_group;
mod protocol;
mod debugger;
mod editor_lsp;
mod packages;
mod pack_transaction;
mod writer_lock;
mod contracts;
mod parser;
mod runner;
mod terminal;
mod runtime_tools;
mod workspace;
mod git;
#[cfg(windows)]
mod job;

use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager};

/// Language packs live as one `<id>.json` file each in `<app config dir>/languages`.
/// Users can also drop a pack file in that folder by hand; it is picked up on the next start.
fn packs_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join("languages");
    workspace::check_path(&dir)?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// A pack id becomes a file name, so only plain letters, digits, '-' and '_' are accepted.
fn safe_stem(id: &str) -> Result<String, String> {
    let ok = !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if ok {
        workspace::safe_rel(id)?;
        Ok(id.to_string())
    } else {
        Err(format!("\"{id}\" is not a valid language id"))
    }
}

/// Keeps only the file-name part and refuses names that are empty or hidden.
fn safe_file_name(name: &str) -> Result<String, String> {
    let base = Path::new(name)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .trim()
        .to_string();
    if base.is_empty() || base.starts_with('.') {
        Err(format!("\"{name}\" is not a valid file name"))
    } else {
        workspace::safe_rel(&base)?;
        Ok(base)
    }
}

/// `program.py` -> `program (1).py` when the name is already taken.
fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.is_symlink() && !first.exists() {
        return first;
    }
    let p = Path::new(name);
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or(name);
    let ext = p
        .extension()
        .and_then(|s| s.to_str())
        .map(|e| format!(".{e}"))
        .unwrap_or_default();
    (1..)
        .map(|n| dir.join(format!("{stem} ({n}){ext}")))
        .find(|c| !c.is_symlink() && !c.exists())
        .expect("an unused name always exists")
}

#[tauri::command]
fn language_packs_dir(app: AppHandle) -> Result<String, String> {
    Ok(packs_dir(&app)?.to_string_lossy().into_owned())
}

#[tauri::command]
fn pending_pack_install(app: AppHandle) -> Result<Option<String>, String> {
    let stage = packs_dir(&app)?.join(".installing");
    Ok(stage.exists().then(|| stage.to_string_lossy().into_owned()))
}

const PACK_BYTES:usize=2*1024*1024;
fn validate_pack_batch(packs:&[(String,String)])->Result<(),String>{
    if packs.is_empty() || packs.len()>64 || packs.iter().any(|(_,text)|text.len()>PACK_BYTES)
        || packs.iter().map(|(_,text)|text.len()).sum::<usize>()>8*1024*1024 {
        return Err("Choose 1–64 language packs up to 2 MiB each and 8 MiB total.".into());
    }
    for (id,text) in packs{
        safe_stem(id)?;
        let data:serde_json::Value=serde_json::from_str(text).map_err(|e|e.to_string())?;
        if data.get("id").and_then(|v|v.as_str())!=Some(id.as_str()){
            return Err("Language pack id does not match its file name.".into());
        }
    }
    Ok(())
}

/// Returns `(file name, file text)` for every `*.json` in the packs folder, sorted by name.
/// Unreadable files are skipped; the front end validates what it receives.
#[tauri::command]
async fn list_language_packs(app: AppHandle) -> Result<Vec<(String, String)>, String> {
    tauri::async_runtime::spawn_blocking(move || read_language_packs(&packs_dir(&app)?))
        .await.map_err(|e| e.to_string())?
}

fn read_language_packs(dir: &Path) -> Result<Vec<(String, String)>, String> {
    let _guard = pack_transaction::lock(dir)?;
    let mut out = Vec::new();
    let mut remaining=64*1024*1024usize;
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let path = match entry {
            Ok(e) => e.path(),
            Err(_) => continue,
        };
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        use std::io::Read;
        if workspace::check_path(&path).is_err() || !path.is_file(){continue;}
        let Some(name)=path.file_name().and_then(|n|n.to_str()) else{continue;};
        let mut text=String::new();
        let Ok(file)=fs::File::open(&path) else{continue;};
        if file.take((PACK_BYTES+1) as u64).read_to_string(&mut text).is_err(){continue;}
        if text.len()>PACK_BYTES{
            // Preserve isolation: report an invalid pack without losing healthy siblings.
            out.push((name.to_owned(),String::new()));
            continue;
        }
        remaining=remaining.checked_sub(text.len()).ok_or("Installed language packs exceed 64 MiB")?;
        out.push((name.to_string(),text));
    }
    out.sort_by(|a, b| a.0.cmp(&b.0));
    Ok(out)
}

#[tauri::command]
async fn save_language_pack(app: AppHandle, id: String, content: String) -> Result<(), String> {
    save_language_packs(app, vec![(id, content)]).await
}

#[tauri::command]
async fn save_language_packs(app: AppHandle, packs: Vec<(String, String)>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        validate_pack_batch(&packs)?;
        pack_transaction::save(&packs_dir(&app)?, &packs)
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn remove_language_pack(app: AppHandle, id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || remove_pack_file(&packs_dir(&app)?, &id))
        .await.map_err(|e| e.to_string())?
}

fn remove_pack_file(dir: &Path, id: &str) -> Result<(), String> {
    let _guard = pack_transaction::lock(dir)?;
    let path = dir.join(format!("{}.json", safe_stem(id)?));
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

/// Saves exported code or projects into the Downloads folder and returns the full path.
#[tauri::command]
fn save_text(
    app: AppHandle,
    filename: String,
    content: String,
    encoding: Option<workspace::Encoding>,
) -> Result<String, String> {
    let name = safe_file_name(&filename)?;
    let dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = unique_path(&dir, &name);
    use std::io::Write;
    let mut file = tempfile::NamedTempFile::new_in(&dir).map_err(|e| e.to_string())?;
    file.write_all(&workspace::encode(&content, encoding)).map_err(|e|e.to_string())?;
    file.as_file().sync_all().map_err(|e| e.to_string())?;
    file.persist_noclobber(&path).map_err(|e| format!("Cannot publish export: {e}"))?;
    Ok(path.to_string_lossy().into_owned())
}

fn root_dir(app: &AppHandle, root: &str) -> Result<PathBuf, String> {
    if !root.trim().is_empty() {
        return Ok(PathBuf::from(root.trim()));
    }
    Ok(app.path().document_dir().or_else(|_| app.path().app_data_dir()).map_err(|e| e.to_string())?.join("Graft"))
}

/// A display-only study window has no main workspace IPC permissions.
#[tauri::command]
async fn open_study_panel(app:AppHandle,id:String)->Result<(),String>{
    #[cfg(desktop)]
    {
        if id.is_empty(){
            if let Some(old)=app.get_webview_window("study"){old.close().map_err(|e|e.to_string())?;}
            return Ok(());
        }
        let token=id.strip_prefix("study-").ok_or("Invalid panel")?;
        if token.len()!=36||!token.bytes().all(|c|c.is_ascii_hexdigit()||c==b'-'){return Err("Invalid panel".into());}
        if let Some(old)=app.get_webview_window("study"){old.close().map_err(|e|e.to_string())?;}
        tauri::WebviewWindowBuilder::new(&app,"study",tauri::WebviewUrl::App(format!("index.html#{id}").into()))
            .title("Graft study panel").inner_size(600.0,720.0).build().map_err(|e|e.to_string())?;
        Ok(())
    }
    #[cfg(not(desktop))]
    {let _=(app,id);Err("Pop-out panels require a desktop".into())}
}

#[tauri::command]
async fn pick_folder(app: AppHandle) -> Option<String> {
    #[cfg(desktop)]
    {
        use tauri_plugin_dialog::DialogExt;
        app.dialog().file().blocking_pick_folder().map(|p| p.to_string())
    }
    #[cfg(not(desktop))]
    {
        let _ = app;
        None
    }
}

#[tauri::command]
async fn save_project(
    app: AppHandle,
    root: String,
    name: String,
    files: Vec<(String, String)>,
    encodings: Option<std::collections::HashMap<String, workspace::Encoding>>,
    expected_revision: Option<String>,
) -> Result<workspace::Saved, String> {
    let root = root_dir(&app, &root)?;
    tauri::async_runtime::spawn_blocking(move || {
        workspace::save_checked(
            &root,
            &name,
            &files,
            &encodings.unwrap_or_default(),
            expected_revision.as_deref(),
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_projects(app: AppHandle, root: String) -> Result<Vec<String>, String> {
    let root = root_dir(&app, &root)?;
    tauri::async_runtime::spawn_blocking(move || workspace::list(&root))
        .await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn previous_project(app: AppHandle, root: String, name: String) -> Result<String, String> {
    let root = root_dir(&app, &root)?;
    tauri::async_runtime::spawn_blocking(move || workspace::previous(&root, &name))
        .await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn load_project(app: AppHandle, root: String, name: String) -> Result<workspace::Opened, String> {
    let root = root_dir(&app, &root)?;
    tauri::async_runtime::spawn_blocking(move || workspace::open(&root, &name))
        .await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn remove_project(app: AppHandle, root: String, name: String) -> Result<bool, String> {
    let root = root_dir(&app, &root)?;
    tauri::async_runtime::spawn_blocking(move || workspace::remove(&root, &name))
        .await.map_err(|e| e.to_string())?
}

/// Runs on a worker thread, in a fresh folder that is removed afterwards.
#[tauri::command]
async fn run_native(app: AppHandle, request: runner::RunRequest) -> Result<runner::RunResult, String> {
    let stop = runner::STOP.load(std::sync::atomic::Ordering::SeqCst);
    let approval=app.clone();
    let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    let handle=app.clone();
    let paused: debugger::Notify=Box::new(move |snapshot|handle.emit("debug-paused",snapshot).map_err(|e|e.to_string()));
    let live: runner::Live = std::sync::Arc::new(move |chunk: &str| {
        let _ = app.emit("run-output", chunk);
    });
    tauri::async_runtime::spawn_blocking(move || {
        let _lease = runner::staging::acquire()?;
        use tauri_plugin_dialog::{DialogExt,MessageDialogButtons,MessageDialogKind};
        runner::staging::validate(&request)?;
        let tool=runner::staging::tool(&request)?;
        let description=runner::staging::review(&request,&tool);
        let cancelled=||runner::STOP.load(std::sync::atomic::Ordering::SeqCst)!=stop;
        if cancelled() || !approval.dialog().message(description).title("Graft · Native Run")
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("Run once".into(),"Cancel".into()))
            .blocking_show() || cancelled(){
            return Err("Native run cancelled".into());
        }
        let dir = runner::staging::create(&cache)?;
        let result = runner::run_approved(&request, dir.path(), live, paused, &tool, stop);
        if let Err(error) = dir.close() {
            return Err(format!("{}. Temporary file cleanup failed: {error}",
                result.err().unwrap_or_else(|| "Run finished".into())));
        }
        result
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn check_syntax(code: String, syntax: parser::Spec) -> Result<Vec<parser::Diagnostic>, String> {
    tauri::async_runtime::spawn_blocking(move || parser::check(&code, &syntax))
        .await.map_err(|e| e.to_string())?
}

#[tauri::command]
fn stop_native() {
    runner::STOP.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
}

// Keep window management in Rust. The splash needs no IPC permissions.
fn reveal_workspace(app: &AppHandle) -> Result<(), String> {
    let main = app.get_webview_window("main").ok_or("Missing main window")?;
    main.show().map_err(|error| error.to_string())?;
    if let Some(splash) = app.get_webview_window("splash") {
        splash.destroy().map_err(|error| error.to_string())?;
        let _ = main.set_focus();
    }
    Ok(())
}

struct SplashClock(std::time::Instant);
fn splash_hold(value: Option<&str>, elapsed: std::time::Duration) -> std::time::Duration {
    let millis = value.and_then(|v| v.parse::<u64>().ok()).unwrap_or(3200).min(10000);
    std::time::Duration::from_millis(millis).saturating_sub(elapsed)
}

#[tauri::command]
async fn workspace_ready(app: AppHandle) -> Result<(), String> {
    if app.get_webview_window("splash").is_some() {
        let config = std::env::var("GRAFT_MIN_LOADING_DURATION_MS").ok();
        if let Some(clock) = app.try_state::<SplashClock>() {
            let hold = splash_hold(config.as_deref(), clock.0.elapsed());
            tauri::async_runtime::spawn_blocking(move || std::thread::sleep(hold))
                .await.map_err(|e| e.to_string())?;
        }
        if app.get_webview_window("splash").is_some() {
            reveal_workspace(&app)?;
        }
    }
    Ok(())
}

#[cfg(desktop)]
fn launch_workspace(app: &AppHandle) -> Result<(), String> {
    let splash = tauri::WebviewWindowBuilder::new(
        app, "splash", tauri::WebviewUrl::App("splash.html".into()),
    )
    .title("Opening Graft")
    .inner_size(460.0, 300.0)
    .center()
    .decorations(false)
    .resizable(false)
    .background_color(tauri::window::Color(23, 28, 43, 255))
    .build();
    let Ok(window) = splash else {
        return reveal_workspace(app);
    };
    app.manage(SplashClock(std::time::Instant::now()));
    let handle = app.clone();
    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::CloseRequested { .. }) {
            if let Some(main) = handle.get_webview_window("main") {
                let _ = main.show();
            }
        }
    });
    // If the webview cannot bootstrap, never strand a hidden process.
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(15));
        if handle.get_webview_window("splash").is_some() {
            let _ = reveal_workspace(&handle);
        }
    });
    Ok(())
}

// Application commands are separate from plugin capabilities.
fn main_only<F>(dispatch:F)->impl Fn(tauri::ipc::Invoke<tauri::Wry>)->bool + Send + Sync + 'static
where F: Fn(tauri::ipc::Invoke<tauri::Wry>)->bool + Send + Sync + 'static {
    move |invoke| {
        if invoke.message.webview_ref().label() != "main" {
            invoke.resolver.reject("Only the main workspace can issue application commands");
            return true;
        }
        dispatch(invoke)
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            workspace::configure_recovery(app.path().app_local_data_dir()?);
            if let Some(main)=app.get_webview_window("main"){
                let handle=app.handle().clone();
                main.on_window_event(move |event|{
                    if matches!(event, tauri::WindowEvent::Destroyed){
                        terminal::CANCEL.fetch_add(1,std::sync::atomic::Ordering::SeqCst);
                        if let Some(panel)=handle.get_webview_window("study"){let _=panel.close();}
                    }
                });
            }
            #[cfg(desktop)]
            launch_workspace(app.handle())?;
            #[cfg(mobile)]
            reveal_workspace(app.handle())?;
            Ok(())
        })
        .invoke_handler(main_only(tauri::generate_handler![
            workspace_ready,
            packages::installed_packages,
            editor_lsp::editor_lsp,
            editor_lsp::editor_diagnostics,
            runtime_tools::installed_runtime_tools,
            contracts::language_block_modules,
            contracts::validate_block_report,
            language_packs_dir,
            list_language_packs,
            pending_pack_install,
            save_language_pack,
            save_language_packs,
            remove_language_pack,
            save_text,
            save_project,
            pick_folder, open_study_panel,
            terminal::terminal_pick, terminal::terminal_close, terminal::terminal_run,
            git::git_pick, git::git_action,
            list_projects,
            load_project, previous_project,
            remove_project,
            run_native,
            stop_native,
            debugger::debug_step,
            check_syntax
        ]))
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splash_waits_only_for_remaining_time() {
        use std::time::Duration as D;
        assert_eq!(splash_hold(None, D::from_millis(300)), D::from_millis(2900));
        assert_eq!(splash_hold(Some("0"), D::ZERO), D::ZERO);
        assert_eq!(splash_hold(Some("3500"), D::from_secs(4)), D::ZERO);
        assert_eq!(splash_hold(Some("3500"), D::from_secs(1)), D::from_millis(2500));
    }

    #[test]
    fn pack_ipc_verifies_size_and_identity(){
        let pack=("demo".to_owned(),r#"{"id":"demo"}"#.to_owned());
        assert!(validate_pack_batch(std::slice::from_ref(&pack)).is_ok());
        assert!(validate_pack_batch(&[("other".into(),pack.1.clone())]).is_err());
        assert!(validate_pack_batch(&vec![pack;65]).is_err());
        assert!(validate_pack_batch(&[("demo".into(),"x".repeat(PACK_BYTES+1))]).is_err());
    }

    #[test]
    fn pack_ids_cannot_escape_the_folder() {
        assert!(safe_stem("lua").is_ok());
        assert!(safe_stem("my-pack_2").is_ok());
        for bad in ["", "../x", "a/b", "a\\b", ".hidden", "a b", "x.json"] {
            assert!(safe_stem(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn export_names_keep_only_the_file_part() {
        assert_eq!(safe_file_name("program.py").unwrap(), "program.py");
        assert_eq!(safe_file_name("../../etc/passwd").unwrap(), "passwd");
        assert!(safe_file_name("").is_err());
        assert!(safe_file_name(".bashrc").is_err());
    }

    #[test]
    fn taken_names_get_a_counter() {
        let dir = std::env::temp_dir().join(format!("graft-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("program.py"), "").unwrap();
        fs::write(dir.join("program (1).py"), "").unwrap();
        assert_eq!(unique_path(&dir, "program.py"), dir.join("program (2).py"));
        assert_eq!(unique_path(&dir, "other.c"), dir.join("other.c"));
        fs::remove_dir_all(dir).unwrap();
    }
}
