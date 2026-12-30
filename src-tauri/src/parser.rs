//! Full-grammar syntax check, driven by the "syntax" section of a language pack.
//! Mirrors src/languages/syntax.ts, except the indentation check, which the editor does.
use tree_sitter::{Language, Node, Parser};

#[derive(serde::Deserialize)]
pub struct Rule {
    node: String,
    within: Option<Vec<String>>,
    message: String,
}

#[derive(serde::Deserialize)]
pub struct Spec {
    grammar: String,
    #[serde(default)]
    rules: Vec<Rule>,
}

#[derive(serde::Serialize, Debug)]
pub struct Diagnostic {
    line: usize,
    col: usize,
    message: String,
}

pub(crate) fn grammar(name: &str) -> Option<Language> {
    Some(match name {
        "python" => tree_sitter_python::LANGUAGE.into(),
        "javascript" => tree_sitter_javascript::LANGUAGE.into(),
        "c" => tree_sitter_c::LANGUAGE.into(),
        "cpp" => tree_sitter_cpp::LANGUAGE.into(),
        "rust" => tree_sitter_rust::LANGUAGE.into(),
        "lua" => tree_sitter_lua::LANGUAGE.into(),
        _ => return None,
    })
}

pub fn check(code: &str, spec: &Spec) -> Result<Vec<Diagnostic>, String> {
    let lang = grammar(&spec.grammar).ok_or_else(|| format!("No grammar named \"{}\"", spec.grammar))?;
    let mut parser = Parser::new();
    parser.set_language(&lang).map_err(|e| e.to_string())?;
    let tree = parser.parse(code, None).ok_or("Parsing was cancelled")?;
    let mut out = Vec::new();
    // An explicit stack, so deeply nested input cannot overflow.
    let mut todo: Vec<(Node, Vec<&str>)> = vec![(tree.root_node(), Vec::new())];
    while let Some((n, parents)) = todo.pop() {
        let mut add = |message: String| {
            let start = n.start_byte();
            let line_start = code[..start].rfind('\n').map_or(0, |i| i + 1);
            out.push(Diagnostic { line: n.start_position().row + 1, col: code[line_start..start].chars().count() + 1, message });
        };
        if n.is_missing() {
            add(format!("Expected \"{}\"", n.kind()));
            continue;
        }
        if n.is_error() {
            let near: String = code[n.byte_range()].trim().lines().next().unwrap_or("").chars().take(20).collect();
            add(format!("Syntax error near \"{near}\""));
            continue;
        }
        for r in spec.rules.iter().filter(|r| r.node == n.kind()) {
            let allowed = r.within.as_ref().is_some_and(|w| parents.iter().any(|p| w.iter().any(|x| x == p)));
            if !allowed {
                add(r.message.clone());
            }
        }
        let mut path = parents.clone();
        path.push(n.kind());
        let mut cursor = n.walk();
        todo.extend(n.children(&mut cursor).map(|c| (c, path.clone())));
    }
    out.sort_by_key(|d| (d.line, d.col));
    out.truncate(20);
    Ok(out)
}
