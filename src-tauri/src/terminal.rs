use std::{path::{Path,PathBuf},process::Command,sync::{Mutex,atomic::{AtomicU64,Ordering}}};
use tauri::{AppHandle,Emitter};
use tauri_plugin_dialog::{DialogExt,MessageDialogButtons,MessageDialogKind};

static ROOT:Mutex<Option<(u64,PathBuf)>>=Mutex::new(None);
pub static CANCEL:AtomicU64=AtomicU64::new(1);

#[derive(serde::Serialize)]
pub struct Folder {
    session:u64, path:String, tools:Vec<(String,String)>, manifests:Vec<(String,String)>,
    files:Vec<String>, partial:bool, shell:String,
}
fn tool(name:&str)->Option<PathBuf>{
    let path=std::env::var_os("PATH")?;
    std::env::split_paths(&path).filter(|p|p.is_absolute()).map(|dir|{
        if cfg!(windows){dir.join(format!("{name}.exe"))}else{dir.join(name)}
    }).find(|p|crate::runtime_tools::executable(p))
}
fn shell()->PathBuf{
    #[cfg(windows)]
    {PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(||"C:\\Windows".into())).join("System32/WindowsPowerShell/v1.0/powershell.exe")}
    #[cfg(not(windows))]
    {PathBuf::from("/bin/sh")}
}
fn inspect(root:PathBuf)->Result<Folder,String>{
    crate::workspace::check_path(&root)?;
    if !root.is_absolute()||!root.is_dir(){return Err("Select a local directory".into());}
    let mut folder=Folder{session:0,path:root.display().to_string(),shell:shell().display().to_string(),
        tools:vec![],files:vec![],manifests:vec![],partial:false};
    for name in ["cmake","make","mingw32-make","cargo","rustc","gcc","g++","clang","clang++","cl","ninja"]{
        if let Some(p)=tool(name){folder.tools.push((name.into(),p.display().to_string()));}
    }
    let mut todo=vec![root.clone()];
    let mut bytes=0;
    let mut count=0;
    'scan:while let Some(dir)=todo.pop(){
        let Ok(entries)=std::fs::read_dir(dir) else{folder.partial=true;continue};
        for entry in entries{
            count+=1;
            if count>20000{folder.partial=true;break 'scan;}
            let Ok(e)=entry else{folder.partial=true;continue};
            let p=e.path();
            let Ok(t)=e.file_type() else{continue};
            if t.is_symlink()||crate::workspace::check_path(&p).is_err(){continue;}
            let name=e.file_name().to_string_lossy().into_owned();
            if t.is_dir(){
                if !matches!(name.as_str(),".git"|"target"|"node_modules"|"build"|".venv"|".cache"){todo.push(p);}
                continue;
            }
            if !t.is_file(){continue;}
            let rel=p.strip_prefix(&root).map_err(|e|e.to_string())?.to_string_lossy().replace('\\',"/");
            folder.files.push(rel.clone());
            if matches!(name.as_str(),"Cargo.toml"|"CMakeLists.txt"|"Makefile"|"makefile"|"GNUmakefile"){
                use std::io::Read;
                let mut text=String::new();
                if bytes>=1_000_000||std::fs::File::open(&p).and_then(|f|f.take(262145).read_to_string(&mut text)).is_err()||text.len()>262144{
                    folder.partial=true;continue;
                }
                bytes+=text.len();
                folder.manifests.push((rel,text));
            }
        }
    }
    folder.manifests.sort_by_key(|(p,_)|p.matches('/').count());
    let mut guard=ROOT.lock().map_err(|_|"Session unavailable")?;
    folder.session=CANCEL.fetch_add(1,Ordering::SeqCst)+1;
    *guard=Some((folder.session,root));
    Ok(folder)
}
#[tauri::command]
pub async fn terminal_pick(app:AppHandle)->Result<Option<Folder>,String>{
    tauri::async_runtime::spawn_blocking(move||{
        if !cfg!(desktop){return Err("Desktop only".into());}
        #[cfg(desktop)]
        let Some(path)=app.dialog().file().blocking_pick_folder() else{return Ok(None)};
        #[cfg(desktop)]
        {inspect(PathBuf::from(path.to_string())).map(Some)}
        #[cfg(not(desktop))]
        {let _=app;Err("Desktop only".into())}
    }).await.map_err(|e|e.to_string())?
}
#[tauri::command]
pub fn terminal_close(session:u64,forget:bool){
    if let Ok(mut guard)=ROOT.lock(){
        if guard.as_ref().map(|x|x.0)==Some(session){
            CANCEL.fetch_add(1,Ordering::SeqCst);
            if forget{*guard=None;}
        }
    }
}
#[tauri::command]
pub async fn terminal_run(app:AppHandle,session:u64,folder:String,program:String,args:Vec<String>,input:String)
 ->Result<crate::runner::RunResult,String>{
    let generation=CANCEL.load(Ordering::SeqCst);
    tauri::async_runtime::spawn_blocking(move||{
        let _lease=crate::runner::staging::acquire()?;
        let root=ROOT.lock().map_err(|_|"Session unavailable")?.as_ref()
            .filter(|x|x.0==session).map(|x|x.1.clone()).ok_or("Choose a folder again")?;
        let dir=if folder.is_empty(){root.clone()}else{root.join(crate::workspace::safe_rel(&folder)?)};
        crate::workspace::check_path(&dir)?;
        if !dir.is_dir()||!dir.canonicalize().map_err(|e|e.to_string())?.starts_with(root.canonicalize().map_err(|e|e.to_string())?){
            return Err("Invalid working directory".into());
        }
        if args.len()>32||args.iter().map(String::len).sum::<usize>()>4096||input.len()>8192||args.iter().any(|a|a.contains('\0')){
            return Err("Command or input too long".into());
        }
        let exe=Path::new(&program);
        let allowed=exe==shell().as_path()||["make","mingw32-make","cmake","cargo"].iter().any(|name|tool(name).as_deref()==Some(exe));
        if !allowed||!exe.is_absolute()||!crate::runtime_tools::executable(exe){return Err("Executable unavailable".into());}
        let review=format!("This runs local code with your permissions. Build scripts can modify files and access the network.\n\nDirectory: {dir:?}\nProgram: {program:?}\nArguments: {args:?}\nStandard input: {input:?}");
        if CANCEL.load(Ordering::SeqCst)!=generation||!app.dialog().message(review).title("Graft - Trust this command?")
            .kind(MessageDialogKind::Warning).buttons(MessageDialogButtons::OkCancelCustom("Run once".into(),"Cancel".into())).blocking_show(){
            return Err("Cancelled".into());
        }
        let mut cmd=Command::new(exe);
        cmd.current_dir(dir).args(args);
        #[cfg(windows)]
        {use std::os::windows::process::CommandExt;cmd.creation_flags(0x08000000);}
        let live:crate::runner::Live=std::sync::Arc::new(move|chunk|{let _=app.emit("terminal-output",(session,chunk));});
        crate::runner::exec(cmd,"terminal",&input,std::time::Duration::from_secs(300),generation,&live)
    }).await.map_err(|e|e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn manifest_scan_is_read_only_and_ignores_build_outputs() {
        let temp=tempfile::tempdir().unwrap();
        let root=temp.path();
        std::fs::create_dir(root.join("build")).unwrap();
        std::fs::write(root.join("build/Makefile"),"ignored").unwrap();
        std::fs::write(root.join("Makefile"),"all:\n\techo hello > touched").unwrap();
        let folder=inspect(root.to_owned()).unwrap();
        assert_eq!(folder.manifests.len(),1);
        assert_eq!(folder.manifests[0].0,"Makefile");
        assert!(!root.join("touched").exists());
        terminal_close(folder.session,true);
        assert!(ROOT.lock().unwrap().is_none());
    }
}
