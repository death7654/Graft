use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

pub const SCHEMA_VERSION: u32 = 2;
#[derive(Debug, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub enum BlockRole {
    ModuleScope,
    CallableUnit,
    TypeDefinition,
    Entrypoint,
    UserDefinedFunction,
    UnclassifiedRegion,
    CustomBlock(String),
}
#[derive(Serialize, Deserialize)]
pub enum ExecutionSupport {
    ParseOnly,
    Interpreted,
    WasmSandbox,
    CompileTimeRustModule,
}
#[derive(Serialize, Deserialize)]
pub enum Tier {
    FullTreeSitter,
    PartialQueries,
    FallbackLexical,
}
#[derive(Serialize, Deserialize)]
pub enum Isolation {
    Disconnected,
}
#[derive(Serialize, Deserialize)]
pub struct RequiredBlockSpec {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub operator: Option<String>,
    pub role: BlockRole,
    pub node_kinds: Vec<String>,
    pub min_count: usize,
}
#[derive(Serialize, Deserialize)]
pub struct FeatureSpec {
    id: String,
    node_kinds: Vec<String>,
    min_count: usize,
}
#[derive(Serialize, Deserialize)]
pub struct LanguageBlockModule {
    pub feature_specs: Vec<FeatureSpec>,
    pub schema_version: u32,
    pub language_id: String,
    pub grammar: String,
    pub tier: Tier,
    pub execution_support: ExecutionSupport,
    pub udf_isolation: Isolation,
    pub required_blocks: Vec<RequiredBlockSpec>,
    pub custom_block_specs: Vec<RequiredBlockSpec>,
    pub entry_name: String,
    pub call_kinds: Vec<String>,
    pub stdlib: Vec<String>,
}
#[derive(Serialize, Deserialize, PartialEq)]
pub enum ThreadKind {
    MainThread,
    UdfThread,
}
#[derive(Serialize, Deserialize)]
pub struct Position {
    byte: usize,
    line: usize,
    column: usize,
}
#[derive(Serialize, Deserialize)]
pub struct Span {
    start: Position,
    end: Position,
}
#[derive(Serialize, Deserialize)]
pub struct FeatureSite {
    id: String,
    node_kind: String,
    span: Span,
    #[serde(skip_serializing_if = "Option::is_none")]
    detail: Option<String>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Block {
    features: Vec<FeatureSite>,
    symbol_id: String,
    name: String,
    role: BlockRole,
    node_kind: String,
    span: Span,
    thread_id: String,
    thread_kind: ThreadKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    parent_id: Option<String>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UdfThread {
    thread_id: String,
    thread_kind: ThreadKind,
    blocks: Vec<Block>,
}
#[derive(Serialize, Deserialize)]
pub struct Import {
    local: String,
    source: String,
    remote: String,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BlockPresenceReport {
    schema_version: u32,
    language_id: String,
    normalized_path: String,
    tier: Tier,
    present_counts: BTreeMap<String, usize>,
    missing_required: Vec<String>,
    custom_blocks_found: Vec<String>,
    diagnostics: Vec<String>,
    main_blocks: Vec<Block>,
    udf_block_threads: Vec<UdfThread>,
    imports: Vec<Import>,
    exports: Vec<String>,
    calls: Vec<String>,
    #[serde(default)]
    local_calls: Vec<String>,
    #[serde(default)]
    star_exports: Vec<String>,
}

pub struct LanguageRegistry(BTreeMap<String, LanguageBlockModule>);
impl LanguageRegistry {
    pub fn load() -> Result<Self, String> {
        let mut modules = BTreeMap::new();
        let manifests: &[&str] = include!(concat!(env!("OUT_DIR"), "/manifests.rs"));
        for source in manifests {
            let module: LanguageBlockModule =
                serde_json::from_str(source).map_err(|e| e.to_string())?;
            let mut roles = HashSet::new();
            let mut features = HashSet::new();
            if module.schema_version != SCHEMA_VERSION
                || module.required_blocks.is_empty()
                || module.feature_specs.is_empty()
                || module.feature_specs.iter().any(|f| {
                    f.id.is_empty() || f.node_kinds.is_empty() || !features.insert(f.id.as_str())
                })
                || module
                    .custom_block_specs
                    .iter()
                    .any(|s| s.node_kinds.iter().any(|n| module.call_kinds.contains(n)))
                || module
                    .required_blocks
                    .iter()
                    .chain(&module.custom_block_specs)
                    .any(|s| s.node_kinds.is_empty() || !roles.insert(&s.role))
            {
                return Err(format!("Invalid block manifest for {}", module.language_id));
            }
            if modules.insert(module.language_id.clone(), module).is_some() {
                return Err("Duplicate language ID".into());
            }
        }
        Ok(Self(modules))
    }
}

impl BlockPresenceReport {
    fn validate(&self) -> Result<(), String> {
        if self.schema_version != SCHEMA_VERSION || self.main_blocks.is_empty() {
            return Err("Re-index source with current block schema".into());
        }
        let registry = LanguageRegistry::load()?;
        let module = registry
            .0
            .get(&self.language_id)
            .ok_or("Unknown language")?;
        let specs: BTreeMap<_, _> = module
            .feature_specs
            .iter()
            .map(|s| (s.id.as_str(), s))
            .collect();
        let mut ids = HashSet::new();
        let mut threads = HashSet::new();
        let mut check = |blocks: &[Block], thread: &str, kind: ThreadKind| -> Result<(), String> {
            if blocks.is_empty() || !threads.insert(thread.to_owned()) {
                return Err("Invalid thread".into());
            }
            let mut local = HashSet::new();
            for (i, b) in blocks.iter().enumerate() {
                let udf_root = kind == ThreadKind::UdfThread && i == 0;
                if b.thread_id != thread
                    || b.thread_kind != kind
                    || udf_root != (b.role == BlockRole::UserDefinedFunction)
                    || b.parent_id.as_ref().is_some_and(|p| !local.contains(p))
                    || !ids.insert(b.symbol_id.clone())
                    || b.span.start.byte > b.span.end.byte
                {
                    return Err("Invalid block or cross-thread parent".into());
                }
                for site in &b.features {
                    let spec = specs
                        .get(site.id.as_str())
                        .ok_or("Unknown language feature")?;
                    if !spec.node_kinds.contains(&site.node_kind)
                        || site.span.start.byte > site.span.end.byte
                        || site.span.start.byte < b.span.start.byte
                        || site.span.end.byte > b.span.end.byte
                    {
                        return Err("Invalid feature node or source range".into());
                    }
                }
                local.insert(b.symbol_id.clone());
            }
            Ok(())
        };
        check(
            &self.main_blocks,
            &self.main_blocks[0].thread_id,
            ThreadKind::MainThread,
        )?;
        for t in &self.udf_block_threads {
            if t.thread_kind != ThreadKind::UdfThread {
                return Err("Invalid UDF thread".into());
            }
            check(&t.blocks, &t.thread_id, ThreadKind::UdfThread)?;
        }
        Ok(())
    }
}

#[tauri::command]
pub async fn language_block_modules() -> Result<Vec<LanguageBlockModule>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        LanguageRegistry::load().map(|r| r.0.into_values().collect())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn validate_block_report(report: BlockPresenceReport) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || report.validate())
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_stale_and_cross_thread_reports() {
        let mut report:BlockPresenceReport=serde_json::from_value(serde_json::json!({
            "schema_version":SCHEMA_VERSION,"language_id":"python","normalized_path":"m.py","tier":"FullTreeSitter",
            "present_counts":{"ModuleScope":1},"missing_required":[],"custom_blocks_found":[],
            "diagnostics":[],"imports":[],"exports":[],"calls":[],
            "main_blocks":[{"name":"m","features":[],"symbol_id":"module","node_kind":"module","role":"ModuleScope",
               "thread_id":"main","thread_kind":"MainThread","span":{"start":{"line":1,"column":1,"byte":0},"end":{"line":1,"column":2,"byte":1}}}],
            "udf_block_threads":[{"thread_id":"f","thread_kind":"UdfThread","blocks":[
                {"name":"f","features":[],"symbol_id":"f","node_kind":"function_definition","role":"UserDefinedFunction",
                "thread_id":"f","thread_kind":"UdfThread","span":{"start":{"line":1,"column":1,"byte":0},"end":{"line":1,"column":2,"byte":1}}}
            ]}]
        })).unwrap();
        assert!(report.validate().is_ok());
        report.udf_block_threads[0].blocks[0].parent_id = Some("module".into());
        assert!(report.validate().is_err());
        report.udf_block_threads[0].blocks[0].parent_id = None;
        report.schema_version = 1;
        assert!(report.validate().is_err());
    }
    #[test]
    fn manifests_match_native_grammars() {
        let modules = LanguageRegistry::load().unwrap().0;
        assert!(modules.len() >= 11);
        for m in modules.values() {
            let Some(grammar) = crate::parser::grammar(&m.grammar) else {
                continue;
            };
            let nodes = m
                .required_blocks
                .iter()
                .chain(&m.custom_block_specs)
                .map(|s| &s.node_kinds)
                .chain(m.feature_specs.iter().map(|s| &s.node_kinds))
                .chain(std::iter::once(&m.call_kinds));
            for kinds in nodes {
                for name in kinds {
                    let id = grammar.id_for_node_kind(name, true);
                    assert_eq!(
                        grammar.node_kind_for_id(id),
                        Some(name.as_str()),
                        "{}",
                        m.language_id
                    );
                }
            }
        }
    }
}

#[cfg(test)]
mod network_sample {
    enum ActFunction {
        Relu,
    }

    struct NueralNetwork {
        layers: Vec<Vec<f32>>,
        activation: ActFunction,
    }

    impl NueralNetwork {
        fn take_layer(&mut self, index: usize) -> Result<Vec<f32>, &'static str> {
            let row = self.layers.get_mut(index).ok_or("unknown layer")?;
            match self.activation {
                ActFunction::Relu => {
                    for value in row.iter_mut() {
                        *value = value.max(0.0);
                    }
                }
            }
            Ok(std::mem::take(row))
        }
    }

    #[test]
    fn transfers_one_layer_without_moving_out_of_a_borrow() -> Result<(), &'static str> {
        let mut network = NueralNetwork {
            layers: vec![vec![-1.0, 2.0], vec![3.0]],
            activation: ActFunction::Relu,
        };
        assert_eq!(network.take_layer(0)?, vec![0.0, 2.0]);
        assert_eq!(network.layers, vec![vec![], vec![3.0]]);
        assert!(network.take_layer(2).is_err());
        Ok(())
    }
}
