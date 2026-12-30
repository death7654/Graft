use std::{env, fs, path::PathBuf};

fn main() {
    let root =
        PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").unwrap()).join("../src/languages/modules");
    println!("cargo:rerun-if-changed={}", root.display());
    let mut paths: Vec<_> = fs::read_dir(root)
        .unwrap()
        .map(|e| e.unwrap().path().join("manifest.json"))
        .filter(|p| p.is_file())
        .collect();
    paths.sort();
    let contents = paths
        .iter()
        .map(|p| format!("include_str!({p:?})"))
        .collect::<Vec<_>>()
        .join(",\n");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    fs::write(out.join("manifests.rs"), format!("&[{contents}]")).unwrap();
    tauri_build::build()
}
