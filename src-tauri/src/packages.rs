//! Read import names without launching runtimes or accepting IPC filesystem paths.
use std::{
    collections::BTreeSet,
    env, fs,
    io::Read,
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
// Treat manifests as untrusted data. Do not follow a metadata symlink or
// open an unbounded file, and never load the package's executable entry.
fn metadata_text(path: &Path) -> Option<String> {
    let meta = path.symlink_metadata().ok()?;
    if !meta.is_file() || meta.len() > 262_144 {
        return None;
    }
    let mut text = String::new();
    fs::File::open(path)
        .ok()?
        .take(262_145)
        .read_to_string(&mut text)
        .ok()?;
    (text.len() <= 262_144).then_some(text)
}
fn valid_version(version: &str) -> bool {
    let core = version.split_once('-').map_or(version, |(core, _)| core);
    version.len() <= 96
        && core.split('.').count() == 3
        && core
            .split('.')
            .all(|v| !v.is_empty() && v.bytes().all(|b| b.is_ascii_digit()))
        && version
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".-".contains(&b))
        && !version.ends_with('-')
        && !version.ends_with('.')
        && !version.contains("..")
}
fn versioned(name: &str, version: &str) -> String {
    if valid_version(version) {
        format!("{name}@{version}")
    } else {
        name.to_owned()
    }
}
fn node_spec(path: &Path, name: &str) -> String {
    metadata_text(&path.join("package.json"))
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
        .and_then(|manifest| {
            if manifest
                .get("name")
                .is_some_and(|value| value.as_str() != Some(name))
            {
                return None;
            }
            Some(versioned(name, manifest.get("version")?.as_str()?))
        })
        .unwrap_or_else(|| name.to_owned())
}
fn scan(root: &Path, kind: &str, found: &mut BTreeSet<String>) {
    let mut python_versions = std::collections::BTreeMap::new();
    if kind == "python" {
        for dir in children(root).filter(|p| p.extension().is_some_and(|s| s == "dist-info")) {
            let Some(stem) = dir.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            let Some((name, version)) = stem.rsplit_once('-') else {
                continue;
            };
            if valid(name) {
                python_versions.insert(name.to_ascii_lowercase(), version.to_owned());
            }
        }
    }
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
                        found.insert(node_spec(&sub, &format!("{name}/{child}")));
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
                let Some(at) = name.match_indices('-').find_map(|(at, _)| {
                    let version = &name[at + 1..];
                    valid_version(version).then_some(at)
                }) else {
                    continue;
                };
                if valid(&name[..at]) {
                    found.insert(versioned(&name[..at], &name[at + 1..]));
                }
                continue;
            }
            "node" if p.join("package.json").is_file() => {
                found.insert(node_spec(&p, name));
                continue;
            }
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
            let version = python_versions.get(&item.to_ascii_lowercase());
            found.insert(version.map_or_else(|| item.to_string(), |v| versioned(item, v)));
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
    fn reads_bounded_version_metadata_without_running_packages() -> std::io::Result<()> {
        let root = env::temp_dir().join(format!("graft-versions-{}", std::process::id()));
        fs::create_dir(&root)?;
        for dir in [
            "@scope/pkg",
            "mismatch",
            "large",
            "mathlib",
            "MathLib-2.1.3.dist-info",
            "my-crate-1.4.0-beta.2/src",
        ] {
            fs::create_dir_all(root.join(dir))?;
        }
        fs::write(
            root.join("@scope/pkg/package.json"),
            r#"{"name":"@scope/pkg","version":"1.10.0","scripts":{"install":"never run"}}"#,
        )?;
        fs::write(
            root.join("mismatch/package.json"),
            r#"{"name":"wrong","version":"2.0.0"}"#,
        )?;
        fs::write(root.join("large/package.json"), vec![b' '; 262_145])?;
        fs::write(root.join("mathlib/__init__.py"), "raise RuntimeError()")?;
        fs::write(root.join("my-crate-1.4.0-beta.2/Cargo.toml"), "")?;
        fs::write(root.join("my-crate-1.4.0-beta.2/src/lib.rs"), "")?;
        let mut names = BTreeSet::new();
        scan(&root, "node", &mut names);
        scan(&root, "python", &mut names);
        scan(&root, "crate", &mut names);
        fs::remove_dir_all(root)?;
        assert_eq!(
            names,
            BTreeSet::from(
                [
                    "@scope/pkg@1.10.0",
                    "mismatch",
                    "large",
                    "mathlib@2.1.3",
                    "my-crate@1.4.0-beta.2"
                ]
                .map(String::from)
            )
        );
        Ok(())
    }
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
