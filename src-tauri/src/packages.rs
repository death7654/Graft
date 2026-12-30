//! Read import names without launching runtimes or accepting IPC filesystem paths.
use std::{
    collections::BTreeSet,
    env, fs,
    path::{Path, PathBuf},
};
use tauri::Manager;

fn children(dir: &Path) -> impl Iterator<Item = PathBuf> {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .take(8192)
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir() || t.is_file()))
        .map(|e| e.path())
}
fn valid(name: &str) -> bool {
    name.len() <= 128
        && name.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
}
fn scan(root: &Path, kind: &str, found: &mut BTreeSet<String>) {
    for p in children(root) {
        if found.len() >= 4096 {
            break;
        }
        let Some(name) = p.file_name().and_then(|s| s.to_str()) else {
            continue;
        };
        if kind == "node" && name.starts_with('@') && valid(&name[1..]) {
            for sub in children(&p).take(512) {
                if found.len() >= 4096 {
                    break;
                }
                if let Some(child) = sub
                    .file_name()
                    .and_then(|s| s.to_str())
                    .filter(|s| valid(s))
                {
                    if sub.join("package.json").is_file() {
                        found.insert(format!("{name}/{child}"));
                    }
                }
            }
            continue;
        }
        if !valid(name) {
            continue;
        }
        let item = match kind {
            "crate" if p.join("Cargo.toml").is_file() && p.join("src/lib.rs").is_file() => {
                let Some((base, version)) = name.rsplit_once('-') else {
                    continue;
                };
                if !valid(base)
                    || version.split('.').count() != 3
                    || !version.split('.').all(|v| v.parse::<u64>().is_ok())
                {
                    continue;
                }
                found.insert(format!("{base}@{version}"));
                continue;
            }
            "node" if p.join("package.json").is_file() => name,
            "python" if !name.starts_with('_') && p.join("__init__.py").is_file() => name,
            "python" if !name.starts_with('_') && name.ends_with(".py") && p.is_file() => {
                &name[..name.len() - 3]
            }
            "r" if p.join("DESCRIPTION").is_file() => name,
            "lua" if name.ends_with(".lua") && p.is_file() => &name[..name.len() - 4],
            "lua" if p.join("init.lua").is_file() => name,
            "ruby" if p.join("lib").is_dir() => name.rsplit_once('-').map_or(name, |(n, _)| n),
            "header" if name.ends_with(".h") || name.ends_with(".hpp") => name,
            _ => continue,
        };
        if valid(item) {
            found.insert(item.to_string());
        }
    }
}
fn discover(language: &str, home: PathBuf) -> Vec<String> {
    let mut roots = BTreeSet::new();
    let paths = |key: &str| {
        env::var_os(key)
            .map(|v| {
                env::split_paths(&v)
                    .filter(|p| p.is_absolute())
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default()
    };
    let kind = match language {
        "javascript" | "typescript" => {
            roots.extend(paths("NODE_PATH"));
            for base in paths("npm_config_prefix")
                .into_iter()
                .chain(paths("APPDATA").into_iter().map(|p| p.join("npm")))
            {
                roots.insert(base.join("node_modules"));
                roots.insert(base.join("lib/node_modules"));
            }
            for dir in paths("PATH").into_iter().take(100) {
                if dir
                    .join(if cfg!(windows) { "node.exe" } else { "node" })
                    .is_file()
                {
                    roots.insert(dir.join("node_modules"));
                    roots.insert(dir.join("../lib/node_modules"));
                }
            }
            roots.insert(home.join(".npm-global/lib/node_modules"));
            "node"
        }
        "rust" => {
            let base = paths("CARGO_HOME")
                .into_iter()
                .next()
                .unwrap_or_else(|| home.join(".cargo"));
            roots.extend(children(&base.join("registry/src")).take(16));
            "crate"
        }
        "python" => {
            roots.extend(paths("PYTHONPATH"));
            let mut bases = paths("VIRTUAL_ENV");
            bases.extend(paths("CONDA_PREFIX"));
            bases.push(home.join(".local"));
            for dir in paths("PATH").into_iter().take(100) {
                if dir.join("python.exe").is_file() || dir.join("python3").is_file() {
                    bases.push(if cfg!(windows) { dir } else { dir.join("..") });
                }
            }
            for base in bases {
                roots.insert(base.join("Lib/site-packages"));
                for py in children(&base.join("lib"))
                    .filter(|p| {
                        p.file_name()
                            .is_some_and(|n| n.to_string_lossy().starts_with("python"))
                    })
                    .take(12)
                {
                    roots.insert(py.join("site-packages"));
                    roots.insert(py.join("dist-packages"));
                }
            }
            for base in paths("APPDATA") {
                for py in children(&base.join("Python")).take(16) {
                    roots.insert(py.join("site-packages"));
                }
            }
            "python"
        }
        "r" => {
            for key in ["R_LIBS", "R_LIBS_USER", "R_LIBS_SITE"] {
                roots.extend(paths(key));
            }
            for base in paths("R_HOME") {
                roots.insert(base.join("library"));
            }
            for dir in paths("LOCALAPPDATA") {
                roots.extend(children(&dir.join("R/win-library")).take(16));
            }
            "r"
        }
        "ruby" => {
            for key in ["GEM_HOME", "GEM_PATH"] {
                for base in paths(key) {
                    roots.insert(base.join("gems"));
                }
            }
            for base in children(&home.join(".gem/ruby")).take(16) {
                roots.insert(base.join("gems"));
            }
            "ruby"
        }
        "lua" => {
            for spec in env::var("LUA_PATH").unwrap_or_default().split(';') {
                if let Some((dir, _)) = spec.split_once('?') {
                    if Path::new(dir).is_absolute() {
                        roots.insert(dir.into());
                    }
                }
            }
            "lua"
        }
        "c" | "cpp" => {
            for key in ["CPATH", "CPLUS_INCLUDE_PATH", "C_INCLUDE_PATH", "INCLUDE"] {
                roots.extend(paths(key));
            }
            "header"
        }
        _ => return vec![],
    };
    let mut found = BTreeSet::new();
    for dir in roots.into_iter().take(64) {
        scan(&dir, kind, &mut found);
    }
    found.into_iter().collect()
}

#[tauri::command]
pub async fn installed_packages(
    app: tauri::AppHandle,
    language: String,
) -> Result<Vec<String>, String> {
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || discover(&language, home))
        .await
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn indexes_importable_names_without_loading_package_code() -> std::io::Result<()> {
        let root = env::temp_dir().join(format!("graft-catalog-{}", std::process::id()));
        fs::create_dir(&root)?;
        for (dir, file) in [
            ("@scope/pkg", "package.json"),
            ("tools", "__init__.py"),
            ("skip", "other"),
        ] {
            fs::create_dir_all(root.join(dir))?;
            fs::write(root.join(dir).join(file), "invalid code")?;
        }
        let mut names = BTreeSet::new();
        scan(&root, "node", &mut names);
        assert_eq!(names, BTreeSet::from(["@scope/pkg".to_string()]));
        names.clear();
        scan(&root, "python", &mut names);
        assert_eq!(names, BTreeSet::from(["tools".to_string()]));
        fs::remove_dir_all(root)
    }
}
