# Graft block contract inventory

Before migration, all paths below were relative to the repository root. There were no tracked .scm queries. The grammar bindings export default providers. Rust parser::grammar binds c, cpp, javascript, lua, python and rust. Java, Ruby, R and C# prefer provisioned parser.local WASM over offline checkers. TypeScript uses its compiler. No ActFunction, NueralNetwork or Vec<Vec sample existed in tracked sources.

| Path | Existing symbols or selectors |
|---|---|
| index.html | .startup / .loading-track |
| public/splash.html | .startup / .loading-track |
| public/startup.css | .startup, .loading-track |
| scripts/graft.mjs | root, usage, main |
| scripts/grammars.mjs | root, prefix, providers, args, folder, requested, ids, parser, validated |
| src/analysis/calls.ts | Location, Definition, Call, Scope, Pending, insert, resolveCalls, renameFunction |
| src/analysis/changes.ts | rows, compareBlocks |
| src/analysis/complexity.ts | isConst, Complexity, Cost, ONE, max, times, power, big, UNKNOWN, growth, vars, has, factor, fixedExpr, bound, whileCost, analyzeComplexity |
| src/analysis/experiment.ts | compareFrames, inputSites, experiment, fuzzyMatch |
| src/analysis/explain.ts | exprText, Line, Concept, usesOp, hasStr, explain |
| src/analysis/lint.ts | Issue, cv, vars, divZero, touches, lint |
| src/analysis/semantics.ts | ValueType, Environment, Finding, Analysis, cache, analyzeBlocks |
| src/analysis/symbols.ts | Site, cache, occurrences, symbolIndex |
| src/analysis/trace.ts | traceTarget, hotspots |
| src/App.css | .logo, .container, .row |
| src/App.tsx | DEFAULT_LAYOUT, TITLES, stored, storedLang, storedFiles, MQ, isMobile, useMobile, App, default, menus, side, workspace_ready |
| src/components/analysis/Panels.tsx | ComplexityPanel, QualityPanel, LearnPanel |
| src/components/blockly/BlocklyPane.tsx | stmt, customParts, ex, stmts, toProgram, layout, detach, B, eS, customS, TYPES, chainS, sh, PRESETS, customItem, blockItem, CAT_ICON, usedNames, varBlocks, toolbox, registerLists, BS, mkTheme, injectIconCss, sample, KEY, readSaved, writeSaved, initialZoom, isCompact, Bin, BinPreview, Props, BlocklyPane, dialog |
| src/components/blockly/customBlocks.ts | Reg, byType, slug, typeFor, regByType, regByKey, BUILTIN_COLOURS, hslHex, toHex, categoryColour, argJson, blockJson, registerPacks |
| src/components/code/BlockDesigner.tsx | BlockDesigner |
| src/components/code/CodeView.tsx | hl, Props, PAD, CodeView |
| src/components/code/regions.css | .source-regions, .region-list, .region-tools, .region, .region-edit, .designer, .block-sample |
| src/components/code/SourceRegions.tsx | loadRules, RegionEditor, SourceRegions |
| src/components/debug/breakpoints.ts | breakpoints, changed, registerBreakpointMenu |
| src/components/debug/DebugExtras.tsx | DebugExtras |
| src/components/debug/TraceTools.tsx | TraceTools |
| src/components/files/FileExplorer.tsx | Props, Node, tree, Folder, FileExplorer |
| src/components/lab/BlockGuide.tsx | Props, simulate, Challenge, BlockGuide |
| src/components/lab/lab.css | .studio-lab, .lab-body, .lab-grid, .lab-pair, .lab-edges, .lab-block, .guide |
| src/components/lab/StudioLab.tsx | modes, Mode, Props, Checks, Predict, Architecture, Comparison, Replay, Experiments, StudioLab |
| src/components/lab/VectorPlot.tsx | VectorPlot |
| src/components/layout/ActivityBar.tsx | Props, GROUPS, MORE, ActivityBar |
| src/components/layout/Icons.tsx | ICONS, IconName, Icon |
| src/components/layout/menu-layer.css | .blocklyWidgetDiv, .blocklyDropDownDiv, .blocklyTooltipDiv , .graft-menu-open .app .masthead , .graft-menu-layer .backdrop , .graft-menu-layer [role=menu] , .blocklyWidgetDiv, .graft-menu-open, .graft-menu-layer |
| src/components/layout/MenuBar.tsx | MenuItem, Menu, MenuBar, menuitem, menu |
| src/components/layout/SplitView.tsx | Props, clamp, SplitView |
| src/components/layout/window-controls.css | .app .window-controls , .app |
| src/components/layout/WindowControls.tsx | ua, isMac, hasWindowControls, report, Glyph, WindowControls |
| src/components/learn/ChallengePanel.tsx | tasks, key, feedback, ChallengePanel |
| src/components/learn/Coach.tsx | Props, Coach |
| src/components/learn/StartHere.tsx | KEY, read, StartHere, default |
| src/components/project/Calls.tsx | Calls |
| src/components/project/Navigate.tsx | Navigate |
| src/components/project/PatchPreview.tsx | PatchPreview |
| src/components/project/ProjectPanel.tsx | Props, ProjectPanel |
| src/components/project/ScratchDialog.tsx | ScratchDialog |
| src/components/runner/RunnerPanel.tsx | Config, c, runners, PRESETS, sameOutput, split, RunnerPanel |
| src/components/udf/UdfPanel.tsx | Api, blank, parseCases, UdfPanel |
| src/components/visualizers/ExecutionVisualizer.tsx | Props, ExecutionVisualizer |
| src/components/visualizers/MemoryVisualizer.tsx | MemoryVisualizer |
| src/engine/interpreter.ts | Scalar, Val, truthy, num, Signal, StepLimit, ReturnSignal, CustomSim, CustomLookup, runProgram |
| src/engine/objects.ts | Block, Method, Instance, objectLayout |
| src/engine/udf/blockly.ts | registered, udfBlockType, syncUdfBlocks, udfToolboxCategory, registerUdfGenerators |
| src/engine/udf/errors.ts | UdfError |
| src/engine/udf/expr.ts | Tok, TOKEN, tokenize, LEVELS, MAX_NEST, Parser, parseExpr, walk, Runtime, typeName, truthy, fmt, num, evaluate |
| src/engine/udf/host.ts | n, s, defaultHost |
| src/engine/udf/registry.ts | DEFAULT_LIMITS, IDENT, RESERVED, has, isValue, Entry, RunState, Validation, UpsertResult, ImportReport, UdfRegistry |
| src/hooks/useLanguagePacks.ts | InstallReport, useLanguagePacks |
| src/hooks/useUdfs.ts | KEY, create, useUdfs |
| src/languages/arguments.ts | neutral, argumentText, parseFieldArgs |
| src/languages/background.ts | ImportJob, importBackground |
| src/languages/builtin.ts | files, modules, ORDER, extras, guides, extend, validated, registry, BUILTIN |
| src/languages/complete.ts | Suggestion, DEF, WHAT, BLOCKS, Entry, suggest |
| src/languages/contracts.ts | SCHEMA_VERSION, BlockRole, ExecutionSupport, Tier, RequiredBlockSpec, LanguageBlockModule, Position, StructuralBlock, BlockPresenceReport, roleName, reserved, LanguageRegistry, blockRegistry, manifests |
| src/languages/customInfo.ts | setCustomIndex, customRef, PLAIN, customText, simLookup |
| src/languages/dynamic.ts | BODIES, DECL, MAIN, bodiesOf, slots, enc, SourceRange, Lowered, parseCode, lower, convertTree |
| src/languages/editor.worker.ts | session, Edit, self.onmessage |
| src/languages/generator.ts | Fn, Vars, fill, PREC, DEFAULT_ITER, NAME_ARGS, commentPrefix, VarInfo, definitions, ownDef, fieldVal, generate |
| src/languages/highlight.ts | C_KW, MODES, highlightOf, Tok, esc, cache, regexFor, tokenize |
| src/languages/import.worker.ts | cache, self.onmessage |
| src/languages/importCache.ts | hash, ImportCache |
| src/languages/importProject.ts | ForeignFile, Imported, SKIP, TEXT, STANDARD, ext, languageIndex, readable, Picked, Reader, importProject, importInBatches |
| src/languages/libraries.ts | Library, library, importLine, dependencies |
| src/languages/modules/arrays.ts | arrays |
| src/languages/modules/blocks.ts | idiom, executable, memberRead |
| src/languages/modules/c/blocks.ts | default |
| src/languages/modules/c/grammar.ts | default |
| src/languages/modules/c/lessons.ts | default |
| src/languages/modules/c/manifest.json | c, FullTreeSitter, Interpreted, macro |
| src/languages/modules/cpp/blocks.ts | default |
| src/languages/modules/cpp/grammar.ts | default |
| src/languages/modules/cpp/lessons.ts | default |
| src/languages/modules/cpp/manifest.json | cpp, FullTreeSitter, Interpreted, namespace |
| src/languages/modules/csharp/blocks.ts | default |
| src/languages/modules/csharp/grammar.ts | default |
| src/languages/modules/csharp/lessons.ts | default |
| src/languages/modules/csharp/manifest.json | csharp, FullTreeSitter, Interpreted, attribute |
| src/languages/modules/csharp/pack.ts | default |
| src/languages/modules/csharp/parser.local/csharp.wasm | Language.load |
| src/languages/modules/csharp/runner.ts | default |
| src/languages/modules/java/blocks.ts | default |
| src/languages/modules/java/grammar.ts | default |
| src/languages/modules/java/lessons.ts | default |
| src/languages/modules/java/manifest.json | java, FullTreeSitter, Interpreted, annotation |
| src/languages/modules/java/pack.ts | default |
| src/languages/modules/java/parser.local/java.wasm | Language.load |
| src/languages/modules/java/runner.ts | default |
| src/languages/modules/javascript/blocks.ts | default |
| src/languages/modules/javascript/grammar.ts | default |
| src/languages/modules/javascript/lessons.ts | default |
| src/languages/modules/javascript/manifest.json | javascript, FullTreeSitter, Interpreted, static_initializer |
| src/languages/modules/lua/blocks.ts | default |
| src/languages/modules/lua/grammar.ts | default |
| src/languages/modules/lua/lessons.ts | default |
| src/languages/modules/lua/manifest.json | lua, FullTreeSitter, Interpreted, binding_attribute |
| src/languages/modules/managed.ts | managed |
| src/languages/modules/python/blocks.ts | default |
| src/languages/modules/python/grammar.ts | default |
| src/languages/modules/python/lessons.ts | default |
| src/languages/modules/python/manifest.json | python, FullTreeSitter, Interpreted, decorator |
| src/languages/modules/r/blocks.ts | default |
| src/languages/modules/r/grammar.ts | Token, Invalid, reserved, constants, pairs, levels, right, lex, parse, default |
| src/languages/modules/r/lessons.ts | default |
| src/languages/modules/r/manifest.json | r, FullTreeSitter, Interpreted, formula |
| src/languages/modules/r/pack.ts | vectors, default |
| src/languages/modules/r/parser.local/r.wasm | Language.load |
| src/languages/modules/r/runner.ts | default |
| src/languages/modules/ruby/blocks.ts | default |
| src/languages/modules/ruby/grammar.ts | default |
| src/languages/modules/ruby/lessons.ts | default |
| src/languages/modules/ruby/manifest.json | ruby, FullTreeSitter, Interpreted, mixin_module |
| src/languages/modules/ruby/pack.ts | vectors, default |
| src/languages/modules/ruby/parser.local/ruby.wasm | Language.load |
| src/languages/modules/ruby/runner.ts | default |
| src/languages/modules/rust/blocks.ts | default |
| src/languages/modules/rust/grammar.ts | default |
| src/languages/modules/rust/lessons.ts | default |
| src/languages/modules/rust/manifest.json | rust, FullTreeSitter, Interpreted, attribute, macro |
| src/languages/modules/typescript/blocks.ts | default |
| src/languages/modules/typescript/grammar.ts | default |
| src/languages/modules/typescript/lessons.ts | default |
| src/languages/modules/typescript/manifest.json | typescript, PartialQueries, Interpreted, namespace |
| src/languages/modules/typescript/pack.ts | default |
| src/languages/modules/typescript/runner.ts | default |
| src/languages/pack.ts | BUILTIN_BLOCKS, PLACEHOLDERS, placeholdersOf, IDENT, isObj, PackReport, validatePack, CustomRef, customKey, indexCustom |
| src/languages/packs/c.json | id, name, version, fileExtension, syntax, description, syntaxHighlightMode, indent, binary, ops, not, len, idx, prelude, postlude, bodyIndent, typing, categories, templates, customBlocks, functions, modules, skip, project |
| src/languages/packs/cpp.json | id, name, version, extensions, fileExtension, syntax, description, syntaxHighlightMode, indent, binary, ops, not, len, idx, prelude, postlude, bodyIndent, typing, categories, templates, customBlocks, boolToInt, skip, functions, modules, project |
| src/languages/packs/javascript.json | id, name, version, extensions, fileExtension, syntax, description, syntaxHighlightMode, indent, binary, ops, opTemplates, not, len, idx, typing, categories, templates, boolToInt, functions, modules, skip, customBlocks, project |
| src/languages/packs/lua.json | id, name, version, fileExtension, syntax, description, syntaxHighlightMode, indent, binary, ops, len, idx, categories, templates, functions, highlight, opTemplates, not, indexBase, typing, modules, skip, customBlocks, project |
| src/languages/packs/python.json | id, name, version, extensions, fileExtension, syntax, description, syntaxHighlightMode, indent, binary, ops, opTemplates, not, len, idx, iter, typing, categories, templates, customBlocks, boolToInt, functions, skip, modules, project |
| src/languages/packs/rust.json | id, name, version, fileExtension, syntax, description, syntaxHighlightMode, indent, binary, ops, categories, templates, modules, functions, highlight, not, boolToInt, typing, bodyIndent, prelude, postlude, project, customBlocks, len, idx |
| src/languages/parser.ts | LEVELS, WORD, TOKEN, IDENT, esc, CallForm, Tables, tplRegex, tables, tablesFor, parseExpr, Group, compile, builtinSlot, argSlot, Rule, Compiled, compiled, compileLanguage, build, normalise, Frame, lowerLines |
| src/languages/patch.ts | canonical, flatten, Token, tokens, atoms, patchSource, patchNumbers |
| src/languages/presence.ts | ParseOptions, Match, normalizePath, coordinates, nodeName, scan, presence |
| src/languages/project.ts | SourceFile, ImportMode, OutputFile, ClassBlock, classesOf, Fn, fnsOf, calls, moduleName, line, libLines, entryOf, resolveModules, buildProject |
| src/languages/references.ts | Reference, resolveReferences |
| src/languages/regions.ts | Region, Header, standard, sourceRegions, replaceRegion |
| src/languages/samplePrograms.ts | SAMPLES, sampleProgram |
| src/languages/samples.ts | cats, LANGUAGES |
| src/languages/sdk.ts | Extension, extendPack, capabilities, pythonApi, apiFiles, Signature, libraryApi, designBlock |
| src/languages/sourceTree.ts | ProjectText, sourceTree |
| src/languages/structural.ts | Options, structural, managedGrammar |
| src/languages/syntax.ts | Diagnostic, CheckedSource, Checker, GrammarProvider, checkers, registerChecker, checkModule, grammars, byExtension, initSyntax, syntaxOf, grammarKinds, grammarKind, hasGrammar, indentation, point, changedSpan, SyntaxSession, treeOf, checkSyntax, diagnostics |
| src/languages/syntaxAssets.ts | modules, local, providers, catalog, installed, binaries, loaded, loadSyntax |
| src/learn.css | .app, .start-here, .navbar |
| src/main.tsx | start, delay, hold |
| src/services/archive.ts | crcTable, zipChecksum, validPath, projectZip |
| src/services/drafts.ts | Draft, open, restoreDraft, saveDraft, snapshots, stable, snapshotOf, sameSnapshot |
| src/services/readScratch.ts | Project, limit, openScratch, appendStage, eventLabels, events, readScratch, reverse, scratchProgram |
| src/services/scratch.ts | Input, Block, backdrop, assetId, operators, comparisons, booleanOp, inverted, text, scratchProject, scratchZip |
| src/services/tauriBridge.ts | inTauri, invoke, download, RunRequest, RunResult, canRunNative, runNative, stopNative, onRunOutput, saveText, desktop, workspace, openFolder, decodeSource, chooseSource, openTextFiles, StoredPack, KEY, readLocal, writeLocal, packStore, languageBlockModules, validateBlockReport |
| src/services/validateProject.ts | fail, record, strings, custom, expr, validateProgram, validateFiles |
| src/studio.css | .app, .brand, .sidehead, .sidebody, .tabstrip, .pane-label, .eyebrow, .lesson, .coach-actions, .coach, .walkthrough, .scale, .live-output, .values, .entry-settings, .practice, .sample-row, .menu, .activity, .workspace-name, .display-picker, .graft-dialog, .navigate, .nav-results, .call-browser, .patch-lines |
| src/styles.css | .dropdown, .modal, .ac, .backdrop, .msheet, .bk-tools, .bk-backdrop, .bk-bin, .toast, .app, .titlebar, .menubar, .runbar, .shell, .activity, .sidebar, .sidehead, .lbl, .bar, .frame, .list, .sw, .heapobj, .slots, .editor, .divider, .col, .tabstrip, .tab, .badge, .codeview, .no, .editor-box, .status, .statusbar, .sheet, .chips, .chart, .rate, .score, .issue, .dot, .step, .ed, .ed-input, .measure, .brand, .hamburger, .msheet-head, .ibtn, .scrub, .split, .blockly-wrap, .blocklyToolboxCategory, .blocklyFlyout, .msheet-panel, .grab, .chips-row, .bottomnav, .hide-sm, .item, .badge-n, .bk-bin-head, .bk-bin-item, .bk-bin-view, .tk-s, .tk-p, .ln, .tag, .packinfo, .hint, .errlist, .blocklyToolboxDiv, .form, .btn, .project-row, .codebar, .udf, .tree, .tree-children, .tree-row, .tree-add |
| src/themes.ts | ThemeDef, THEMES |
| src/types/ast.ts | subBlocks, exprsOf, subExprs, walkExpr, walkStmts, readsVar, usesVar |
| src/types/index.ts | Expr, Stmt, StmtKind, BuiltinKind, BUILTIN_KINDS, VarType, FunctionSyntax, Template, Typing, ListSim, ArgKind, CustomArg, CustomBlockDef, HighlightConfig, CategoryDef, SyntaxSpec, LanguageConfigJSON, CodeLine, VariableEntry, HeapObject, MemorySnapshot, ExecutionStep, PanelId, WorkspaceLayout |
| src/types/udf.ts | UdfValue, UdfReturnType, BinOp, Expr, UdfMeta, UdfDefinition, UdfDraft, UdfPack, UdfTestCase, UdfTestResult, UdfErrorCode, UdfHost, UdfLimits |
| src/workspace.css | .app .divider::before , .app, .masthead, .find-project, .open-guide, .work-controls, .workspace-name, .live-output, .execution-state, .studio-lab, .display-picker, .contract-status |
| src-tauri/build.rs | main |
| src-tauri/capabilities/default.json | $schema, identifier, description, windows, permissions |
| src-tauri/capabilities/window-controls.json | identifier, description, windows, permissions |
| src-tauri/src/contracts.rs | SCHEMA_VERSION, BlockRole, ExecutionSupport, Tier, Isolation, RequiredBlockSpec, LanguageBlockModule, ThreadKind, Position, Span, Block, UdfThread, Import, BlockPresenceReport, LanguageRegistry, language_block_modules, validate_block_report |
| src-tauri/src/job.rs | ProcessJob |
| src-tauri/src/lib.rs | packs_dir, safe_stem, safe_file_name, unique_path, language_packs_dir, list_language_packs, save_language_pack, remove_language_pack, save_text, root_dir, pick_folder, save_project, list_projects, previous_project, load_project, remove_project, run_native, check_syntax, stop_native, reveal_workspace, SplashClock, splash_hold, workspace_ready, launch_workspace, run |
| src-tauri/src/main.rs | main |
| src-tauri/src/parser.rs | Rule, Spec, Diagnostic, grammar, check |
| src-tauri/src/runner.rs | CAP, Live, RunRequest, Extra, RunResult, drain, install_hint, exec, run |
| src-tauri/src/workspace.rs | BACKUP, LIST, safe_rel, project, check_path, target, replace, save, previous, list, load, remove |
| src-tauri/tauri.conf.json | $schema, productName, version, identifier, build, app, bundle |

Blockly overlays come from node_modules/blockly/blockly_compressed.js (.blocklyWidgetDiv, .blocklyDropDownDiv, .blocklyTooltipDiv, .blocklyFlyout). The public popup APIs are declared in node_modules/blockly/core/blockly.d.ts, widgetdiv.d.ts and dropdowndiv.d.ts.

## Initial registry

The 11 version 1 manifests and their original custom roles are recorded above. Each grammar.ts is the default provider. src/languages/syntaxAssets.ts binds packages tree-sitter-c, tree-sitter-cpp, tree-sitter-javascript, tree-sitter-python, tree-sitter-rust and @tree-sitter-grammars/tree-sitter-lua via those providers. The TypeScript provider dynamically imports typescript. The four parser.local binaries were present. There were no project SCM queries. src/languages/presence.ts used named kind matches with one R operator filter. src-tauri/build.rs includes all module manifests and src-tauri/src/contracts.rs decodes them. src/languages/importCache.ts and scripts/index.mjs use worker-local and persistent cache profiles respectively. No tracked ActFunction or NueralNetwork sample was present at inventory time.
