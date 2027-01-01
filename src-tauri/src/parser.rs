//! Full-grammar syntax check, driven by the "syntax" section of a language pack.
//! Mirrors src/languages/syntax.ts, except the indentation check, which the editor does.
use tree_sitter::{Language, ParseOptions, Parser};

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
    let lang =
        grammar(&spec.grammar).ok_or_else(|| format!("No grammar named \"{}\"", spec.grammar))?;
    if code.len() > 16 * 1024 * 1024
        || spec.rules.len() > 256
        || spec.rules.iter().any(|r| {
            r.node.len() > 128
                || r.message.len() > 1024
                || r.within
                    .as_ref()
                    .is_some_and(|w| w.len() > 64 || w.iter().any(|name| name.len() > 128))
        })
    {
        return Err("Syntax check exceeds the 16 MiB source or rule budget".into());
    }
    let mut parser = Parser::new();
    parser.set_language(&lang).map_err(|e| e.to_string())?;
    let start = std::time::Instant::now();
    let expired = || start.elapsed() >= std::time::Duration::from_secs(5);
    let mut cancel = |_: &tree_sitter::ParseState| expired();
    let options = ParseOptions::new().progress_callback(&mut cancel);
    let tree = parser
        .parse_with_options(
            &mut |offset, _| code.as_bytes().get(offset..).unwrap_or_default(),
            None,
            Some(options),
        )
        .ok_or("Syntax check exceeded its time budget")?;
    let mut rules = std::collections::HashMap::new();
    for rule in &spec.rules {
        rules
            .entry(rule.node.as_str())
            .or_insert_with(Vec::new)
            .push(rule);
    }
    // Traverse in source order. Count active kinds instead of copying every
    // ancestor for every sibling, including nodes which have no rules.
    let mut active = std::collections::HashMap::<&str, usize>::new();
    let mut cursor = tree.walk();
    let mut out = Vec::new();
    let mut visited = 0usize;
    'walk: loop {
        visited += 1;
        if visited % 1024 == 0 && expired() {
            return Err("Syntax traversal exceeded its time budget".into());
        }
        let n = cursor.node();
        let add = |out: &mut Vec<Diagnostic>, message: String| {
            let start = n.start_byte();
            let line_start = start.saturating_sub(n.start_position().column);
            out.push(Diagnostic {
                line: n.start_position().row + 1,
                col: code[line_start..start].chars().count() + 1,
                message,
            });
        };
        if n.is_missing() {
            add(&mut out, format!("Expected \"{}\"", n.kind()));
        } else if n.is_error() {
            let near: String = code[n.byte_range()]
                .trim_start()
                .lines()
                .next()
                .unwrap_or("")
                .chars()
                .take(20)
                .collect();
            add(&mut out, format!("Syntax error near \"{near}\""));
        } else {
            if let Some(matches) = rules.get(n.kind()) {
                for rule in matches {
                    if !rule
                        .within
                        .as_ref()
                        .is_some_and(|w| w.iter().any(|key| active.contains_key(key.as_str())))
                    {
                        add(&mut out, rule.message.clone());
                        if out.len() == 20 {
                            break 'walk;
                        }
                    }
                }
            }
            if cursor.goto_first_child() {
                *active.entry(n.kind()).or_default() += 1;
                continue;
            }
        }
        if out.len() == 20 {
            break;
        }
        while !cursor.goto_next_sibling() {
            if !cursor.goto_parent() {
                break 'walk;
            }
            let kind = cursor.node().kind();
            if let Some(count) = active.get_mut(kind) {
                *count -= 1;
                if *count == 0 {
                    active.remove(kind);
                }
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn spec() -> Spec {
        Spec {
            grammar: "python".into(),
            rules: vec![Rule {
                node: "identifier".into(),
                within: Some(vec!["function_definition".into()]),
                message: "outside".into(),
            }],
        }
    }
    #[test]
    fn ancestor_counts_unwind_and_output_is_bounded() {
        let code = format!(
            "def outer():\n    def inner():\n        return x\n    return y\n{}",
            "z = 1\n".repeat(100)
        );
        let rows = check(&code, &spec()).unwrap();
        assert_eq!(rows.len(), 20);
        assert_eq!((rows[0].line, rows[19].line), (5, 24));
    }
    #[test]
    fn rejects_oversized_rules() {
        let mut s = spec();
        s.rules[0].message = "a".repeat(1025);
        assert!(check("x", &s).is_err());
    }
}
