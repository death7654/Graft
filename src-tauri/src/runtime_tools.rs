use std::path::{Path, PathBuf};

// Only trusted built-in presets participate. Discovery never executes a probe
// or reads names from an imported project or language pack.
fn names(language: &str) -> &'static [&'static str] {
    match language {
        "c" => &["gcc", "clang"],
        "cpp" => &["g++", "clang++"],
        "python" => &["python", "python3", "pypy3"],
        "javascript" => &["node", "deno", "bun"],
        "typescript" => &["node"],
        "lua" => &["lua", "lua5.4", "lua54", "luajit"],
        "rust" => &["cargo"],
        "java" => &["java"],
        "csharp" => &["dotnet"],
        "r" => &["Rscript"],
        "ruby" => &["ruby"],
        _ => &[],
    }
}

pub(crate) fn executable(path: &Path) -> bool {
    let Ok(meta) = path.metadata() else { return false };
    if !meta.is_file() { return false; }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if meta.permissions().mode() & 0o111 == 0 { return false; }
    }
    true
}

fn binary(dir: &Path, name: &str) -> PathBuf {
    dir.join(format!("{name}{}", std::env::consts::EXE_SUFFIX))
}

fn discover(language: &str, dirs: Vec<PathBuf>) -> Vec<(String,String)> {
    let mut found = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for dir in dirs.into_iter().filter(|p| p.is_absolute()) {
        if !seen.insert(dir.clone()) { continue; }
        for &name in names(language) {
            let path = binary(&dir, name);
            if !executable(&path) { continue; }
            if language == "java" && !executable(&binary(&dir,"javac")) { continue; }
            if let Some(text) = path.to_str() {
                found.push((name.to_owned(), text.to_owned()));
            }
        }
    }
    found
}

fn directories(language: &str) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    let home = match language {
        "java" => Some("JAVA_HOME"),
        "r" => Some("R_HOME"),
        "rust" => Some("CARGO_HOME"),
        _ => None,
    };
    if let Some(root) = home.and_then(|key| std::env::var_os(key)) {
        dirs.push(PathBuf::from(root).join("bin"));
    }
    if let Some(path) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&path));
    }
    #[cfg(windows)]
    if let Some(root) = std::env::var_os("ProgramFiles").map(PathBuf::from).filter(|p| p.is_absolute()) {
        if matches!(language, "c" | "cpp") { dirs.push(root.join("LLVM").join("bin")); }
        if language == "csharp" { dirs.push(root.join("dotnet")); }
        if matches!(language, "java" | "r") {
            let (folder, prefix) = if language == "java" { ("Java","jdk") } else { ("R","r-") };
            if let Ok(entries) = root.join(folder).read_dir() {
                for entry in entries.flatten() {
                    if entry.file_name().to_string_lossy().to_ascii_lowercase().starts_with(prefix) {
                        dirs.push(entry.path().join("bin"));
                    }
                }
            }
        }
    }
    dirs
}

#[tauri::command]
pub async fn installed_runtime_tools(language: String) -> Result<Vec<(String,String)>,String> {
    tauri::async_runtime::spawn_blocking(move || discover(&language, directories(&language)))
        .await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn discovery_filters_directories_and_requires_a_jdk() {
        use std::fs;
        let root = std::env::temp_dir().join(format!("graft-discovery-{}",std::process::id()));
        fs::create_dir(&root).unwrap();
        let add = |name: &str| {
            let path = binary(&root,name);
            fs::write(&path, b"fixture").unwrap();
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                fs::set_permissions(path, fs::Permissions::from_mode(0o700)).unwrap();
            }
        };
        add("java");
        add("lua5.4");
        let dirs = vec![PathBuf::from("."),root.clone(),root.clone()];
        assert!(discover("java",dirs.clone()).is_empty());
        assert!(discover("unknown",dirs.clone()).is_empty());
        assert_eq!(discover("lua",dirs.clone()).len(),1);
        add("javac");
        assert_eq!(discover("java",dirs).len(),1);
        fs::remove_dir_all(root).unwrap();
    }
}
