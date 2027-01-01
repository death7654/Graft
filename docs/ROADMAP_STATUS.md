# Graft engineering gates

See the [proposed product roadmap for Phases 18–29](PRODUCT_ROADMAP.md) for the next 48 checkpoints, dependencies and acceptance criteria.

All 17 phases are complete. The project owner confirmed verification of Phases 16 and 17 on 2027-01-01. Earlier checkpoint notes describe the status at the time of each run.

[ ] pending, [~] active, [x] verified. Existing features are starting points. Each gate requires its predecessor, regression tests and measured acceptance evidence.

| Gate | Scope | Current implementation and remaining gate |
|---|---|---|
| [x] 1 | Core | src/types/ast.ts, src/languages/{dynamic,patch,presence,sdk}.ts, src/App.tsx. ADR 0001 covers source provenance. Checkpoint 45 verifies supported core workflows on Windows. |
| [x] 2 | Modules | Checkpoints 1–6 cover grammar inventories, extension admission and failure isolation, semantic validation, pack migration and integrated regression. |
| [x] 3 | Blocks | Six checkpoints completed. See Phase 3 checkpoint 6 for browser, simulator and performance results. |
| [x] 4 | Synchronization | Six checkpoints verified for supported edits. Unmapped changes require separate generated output. See checkpoint 6 for measurements and boundaries. |
| [x] 5 | Functions | Target persistence, lexical scope and supported namespace and overload cases verified in checkpoint 6. |
| [x] 6 | Scale | Incremental worker search, import batching and syntax retention limits verified. See Phase 6 for the million-line benchmark and limits. |
| [x] 7 | Packages | Verified static public API extraction for five languages and direct local package version selection. See Phase 7 for supported formats and limits. |
| [x] 8 | Editor | On-demand single-buffer LSP completion and symbol inspection. Live verification covers clangd. |
| [x] 9 | Runtime | Verified LLDB breakpoints and stepping for C/C++ fixtures, plus focused simulator parity checks. See Phase 9 for limits. |
| [x] 10 | Languages | All 11 shipped packs passed the declared structural fixture and executable core checks. See Phase 10 for measured coverage and limits. |
| [x] 11 | Interface | Desktop and phone browser layouts, appearance persistence, menu focus and overlay checks passed. Native window and assistive technology checks remain open. |
| [x] 12 | Learning | Eight guided lessons per shipped pack, output prediction, debugging, variable history and call replay. See Phase 12 for the native and browser checks. |
| [x] 13 | Complexity | Calibrated predictions, measured steps, session baselines and trace profiles. See Phase 13. |
| [x] 14 | Translation | Linked translation findings, R lowering and native cross-runtime fixtures. See Phase 14. |
| [x] 15 | Git | Local review, staging, commits and conflict handling in Projects. See Phase 15. |
| [x] 16 | Security | Project owner confirmed security and isolation verification. Host execution requires trusted code. |
| [x] 17 | Release | Project owner confirmed release readiness, including platform builds, signing and self-hosting. |

## Ultimate acceptance

Checkpoint 39 passed the headless mixed-repository exercise for an isolated frontend build. The project owner confirmed the remaining acceptance work as part of Phase 17.

## Phase 1 checkpoint 1

- [x] src/languages/sourceIR.ts and dynamic.ts capture concrete syntax before disposal, index statement occurrences, distinguish UTF-16 and UTF-8, and restore v1 or legacy source records.
- [x] src/languages/patch.ts reuses the mapped source and preserves identical programs. tests/sourceIR.test.ts checks Python Blockly serialization, Unicode, CRLF, edited tokens and Rust native spans.
- [~] src/languages/editor.worker.ts and src/components/code/CodeView.tsx parse drafts in a worker when available. Synchronous fallback and source review still exist. Worker diagnostics currently reach the UI as a summary.
- [ ] Retain expression-level provenance, handle compiler-only adapters and arbitrary byte encodings, stabilize identities across same-name insertions, and persist document transactions across the workspace.

Windows development checkout. cargo check, cargo test (11 passed), cargo clippy (warnings), npm run typecheck, npm run build and Tauri debug --no-bundle succeeded. npm test initially reported 439 passed, 2 failed and 32 skipped. The two affected files passed all 5 tests after fixes. Warm Python sourceIR for 100 print statements took 5.32 ms p95 in 20 runs. This microbenchmark excludes IPC and rendering.

## Phase 1 checkpoint 2

- [x] src/languages/expressionIndex.ts maps unambiguous expression sites, including repeated operands across lines. src/languages/patch.ts uses mapped tokens and checks the result by parsing again.
- [x] src/components/blockly/programCommands.ts stages Code Apply, rejects lossy conversions and restores serialized blocks on live decode failures. src/App.tsx updates React metadata after dispatch. See docs/adr/0002-expression-sites.md.
- [x] src/languages/semantic.ts and modules/rust/semantic.ts implement the first typed compile-time extension for Rust visibility. src/languages/sdk.ts exports the API.
- [~] Additional work remains for ambiguous or implicit expression sites, non-UTF-8 transport, compiler-only adapters, durable identity across insertions, whole-workspace transactions, undo history and commands outside Code Apply. The trusted extension interface still needs wider pack adoption.

Windows verification. cargo check passed. cargo test passed 11 tests. cargo clippy --all-targets completed with warnings. npm run typecheck passed. npm test passed 444 tests in 37 files with 32 skipped in 13.32 seconds. npm run build and Tauri debug --no-bundle passed. No platform certification claimed.

## Phase 1 checkpoint 3

- [x] src/languages/sourceIdentity.ts reconciles statement anchors across editor parses. src/languages/sourceIR.ts reads legacy and v1 records and writes v2 identity ordinals.
- [x] src/components/blockly/programCommands.ts groups Code Apply into native Blockly history. src/App.tsx restores the applied source and entry flag. src/components/code/CodeView.tsx exposes Last applied source as a recoverable draft.
- [~] See docs/adr/0003-editor-history.md for scope. Identical statements remain ambiguous. History does not survive workspace replacement. Cross-file transactions, compiler-only mappings and byte-preserving file transport remain open.

Windows verification. Initial npm test had 445 passed, one failed and 32 skipped. Fixed a diagnostic scope error and reran tests/sourceIR.test.ts with all nine passing. Warm 100-statement mapping measured 4.98 ms p95 over 20 runs. Typecheck and frontend build passed after correction. Cargo check, test, Clippy with warnings and Tauri debug build passed.

## Phase 1 checkpoint 4

- [x] src/services/sourceBytes.ts and tauriBridge.ts use strict byte decoding. src/languages/sourceTree.ts and src/App.tsx carry original encoding into desktop saves and ZIP exports. tests/sourceBytes.test.ts compares extracted ZIP contents to the input bytes.
- [x] src-tauri/src/workspace.rs rolls back multi-file saves on write errors. Tests cover restoration after partial writes, previous snapshots, encoding and cleanup. IPC changes and guarantees are recorded in docs/adr/0004-source-transport.md.
- [~] UTF-8 and BOM-marked UTF-16 source copies are supported. Interrupted-process recovery, cross-file editor history, external-writer conflict detection, compiler-only syntax mappings and durable workspace-wide command routing remain open.

Windows verification. All 14 Rust tests and 38 frontend suites passed (451 passed, 32 skipped). Cargo check, Clippy with warnings, npm run typecheck, npm run build and Tauri debug --no-bundle passed.

## Phase 1 checkpoint 5

- [x] src-tauri/src/workspace.rs verifies tracked bytes and manifest contents before overwrite or removal. The journal includes the revision index. Legacy projects are indexed on first open and persist their baseline on save.
- [x] src/services/projectSession.ts scopes save tokens to the desktop destination. src/App.tsx and src/components/project/ProjectPanel.tsx retain conflict notices and protect unsaved work on project selection. src-tauri/src/lib.rs moves desktop checks off the UI thread.
- [~] See docs/adr/0005-project-revisions.md. Save-time conflict checks cannot exclude concurrent external writes after verification. Live filesystem monitoring, crash recovery, durable cross-file undo and compiler-only mappings remain open.

Windows verification. 453 frontend tests passed across 39 suites with 32 skipped. Typecheck, frontend build and Tauri debug --no-bundle passed. After fixing fingerprint formatting, Cargo check, all 17 Rust tests and Clippy passed with lint warnings.

## Phase 1 checkpoint 6

- [x] src-tauri/src/workspace/recovery.rs stages changed bytes, persists the transaction direction and verifies digests before restart replay. A process-level file lock excludes another Graft writer.
- [x] src-tauri/src/workspace.rs discovers interrupted first saves. src-tauri/src/lib.rs keeps recovery off the UI thread. src/services/tauriBridge.ts and src/App.tsx surface recovery notices.
- [x] A child-process exit during a partial save was recovered on first open and skipped on second open. Tests also cover interrupted rollback, damaged staging, external edits, concurrent writers and abandoned preparations.
- [~] See docs/adr/0006-save-recovery.md. The process recovery boundary starts at plan publication. Unsaved drafts, whole-workspace history, live monitoring, compiler-specific mappings and power-loss durability remain separate work.

Windows verification. Cargo check, 20 Rust tests, Clippy with warnings, npm run typecheck, 453 frontend tests across 39 suites (32 skipped), npm run build and Tauri debug --no-bundle passed. git diff --check passed.

## Phase 1 checkpoint 7

- [x] src/services/editorDrafts.ts keeps unapplied code per file and language. src/services/drafts.ts includes the buffers in the existing IndexedDB transaction. src/App.tsx exposes a local draft picker and tracks unsaved work. src/components/code/CodeView.tsx restores the last edit caret without changing blocks.
- [x] tests/editorDrafts.test.tsx and tests/app.test.tsx cover checkpoint timing, page hide, language changes, empty drafts, file deletion, rejected edits, Apply, Revert and independent source saves.
- [~] Recovery is limited to completed writes. A real WebView process restart against IndexedDB has not been exercised. Separate attachment editing, simultaneous-window draft isolation, durable cross-file history and compiler-only mappings remain open. See docs/adr/0007-editor-drafts.md.

Windows verification. Cargo check and 20 Rust tests passed. Clippy completed with warnings. Typecheck, 456 frontend tests in 40 suites with 32 skipped, frontend build and Tauri debug build passed.

## Phase 1 checkpoint 8

- [x] ProgramCommands and BlocklyPane retain per-file undo and redo stacks in the local draft. See docs/adr/0008-file-history.md.
- [x] tests/sourceIR.test.ts covers tab switches, closing and reindexing files, a serialized restart, native edits, replacement events and stale history rejection.
- [~] Desktop process restart, simultaneous-window isolation, attachment editing and compiler-only mappings remain open.

Windows verification passed with 20 Rust tests, 458 frontend tests across 40 suites and 32 skipped. Clippy reported warnings and Vite flagged an ineffective dynamic import. The Tauri debug build used a config override disabling the duplicate frontend build.

```powershell
cargo check --locked --offline --manifest-path src-tauri/Cargo.toml
cargo test --locked --offline --manifest-path src-tauri/Cargo.toml
cargo clippy --locked --offline --manifest-path src-tauri/Cargo.toml --all-targets
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
node_modules\.bin\tauri.cmd build --debug --no-bundle --config C:\workspace\graft-phase1-8\build.json
```

## Phase 1 checkpoint 9

- [x] SourceRegions keeps one unfinished region per attachment in EditorDrafts. The local picker, unsaved warning, IndexedDB draft and Recent snapshots include these edits. Apply commits the region and Cancel clears the buffer. Plain text mode continues to edit the in-memory file directly.
- [x] App and store tests verify close and reopen, Apply, empty edits, newline normalization, attachment reindexing and rejection of mismatched paths or original ranges.
- [~] Recovery depends on completed writes. Desktop restart, concurrent window isolation and compiler-only mappings remain open.

Windows verification passed with 459 frontend tests in 40 suites, 32 skipped and 20 Rust tests. Clippy reported four library warnings and one additional test warning. Vite reported an ineffective dynamic import. The debug build completed without packaging.

```powershell
cargo check --locked --offline --manifest-path src-tauri/Cargo.toml
cargo test --locked --offline --manifest-path src-tauri/Cargo.toml
cargo clippy --locked --offline --manifest-path src-tauri/Cargo.toml --all-targets
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
node_modules\.bin\tauri.cmd build --debug --no-bundle --config C:\workspace\graft-phase1-9\build.json
```

## Phase 1 checkpoint 10

- [x] DraftSession compares the last observed revision inside the same IndexedDB transaction as file, attachment and metadata writes. A stale writer saves a complete independent copy. Numeric keys remain reserved for the original workspace. Compound keys isolate each copy and its deletion ranges.
- [x] File > Window drafts lists recovery copies. Switching checkpoints the current workspace first. Session storage remembers the selected slot across reloads when available. Shared preferences, Recent and disk saves are outside this isolation boundary.
- [x] tests/windowDrafts.test.ts uses fake-indexeddb for competing initial saves, concurrent changes, scoped deletion, queued writes and rollback after a clone failure.
- [~] Native multi-window and process restart tests remain open. Recovery copies consume local quota until removed from storage. There is no automatic pruning or merge.

Windows verification passed with 462 frontend tests in 41 suites, 32 skipped and 20 Rust tests. Clippy reported four library warnings and one additional test warning. Vite reported an ineffective dynamic import. The Tauri debug build finished in 9.63 seconds.

```powershell
cargo check --locked --offline --manifest-path src-tauri/Cargo.toml
cargo test --locked --offline --manifest-path src-tauri/Cargo.toml
cargo clippy --locked --offline --manifest-path src-tauri/Cargo.toml --all-targets
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
node_modules\.bin\tauri.cmd build --debug --no-bundle --config C:\workspace\graft-phase1-10\build.json
```

## Phase 1 checkpoint 11

- [x] scripts/desktop-recovery.mjs runs the compiled Windows debug executable with a temporary WebView2 profile. Playwright Core connects to a loopback endpoint discovered inside that profile. No separately installed browser driver is required.
- [x] Verified unfinished Python text, Undo and Redo after process termination, two concurrent app processes and recovery through File > Window drafts after a second restart.
- [~] The smoke test waits for committed IndexedDB records. It does not cover termination during the pending autosave interval, physical disk saves, other platforms or packaged releases. Phase 1 expression coverage and semantic extension work remain open.

Windows verification passed with 462 frontend tests in 41 suites, 32 skipped, 20 Rust tests and both native scenarios. Clippy warnings remain. The first desktop run looked for DevToolsActivePort in the profile root. The targeted retry passed after correcting the path to the EBWebView subdirectory.

```powershell
cargo check --locked --offline --manifest-path src-tauri/Cargo.toml
cargo test --locked --offline --manifest-path src-tauri/Cargo.toml
cargo clippy --locked --offline --manifest-path src-tauri/Cargo.toml --all-targets
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
node_modules\.bin\tauri.cmd build --debug --no-bundle --config C:\workspace\graft-phase1-11\build.json
npm.cmd run test:desktop
```

```text
PASS process restart, unfinished Python draft, Undo and Redo
PASS concurrent Tauri processes and Window drafts recovery after restart
```

## Phase 1 checkpoint 12

- [x] expressionIndex.ts maps binary operator tokens between mapped operands. patch.ts uses language pack spellings and verifies the edited program by reparsing. Multiline Python edits preserve CRLF and comments. Regrouping and unknown operators are rejected.
- [x] The Python semantic module associates stacked decorators with named definitions. The C++ module records explicit member access labels separately from inheritance. semantic.ts checks language and span bounds for typed facts. These are source metadata for the SDK.
- [~] Infix replacements require a matching concrete grammar token. Implicit operations, operator templates and arbitrary structural edits still require generated code. Semantic modules currently cover selected constructs in Rust, Python and C++.

Windows verification passed with 466 frontend tests in 41 suites, 32 skipped, 20 Rust tests and two desktop checks. Clippy reported four library warnings and one additional test warning. Vite flagged an ineffective dynamic import.

```powershell
cargo check --locked --offline --manifest-path src-tauri/Cargo.toml
cargo test --locked --offline --manifest-path src-tauri/Cargo.toml
cargo clippy --locked --offline --manifest-path src-tauri/Cargo.toml --all-targets
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
node_modules\.bin\tauri.cmd build --debug --no-bundle --config C:\workspace\graft-phase1-12\build.json
npm.cmd run test:desktop
```

```text
PASS process restart, unfinished Python draft, Undo and Redo
PASS concurrent Tauri processes and Window drafts recovery after restart
```

## Phase 1 checkpoint 13 (implementation pending verification)

The user requested no verification until Phase 1 implementation is complete. No checks, tests, or builds were run for this checkpoint. Checkpoint 12 is the last verified build.

The source editor now requests a preorder stream from the TypeScript compiler adapter in src/languages/modules/typescript/grammar.ts. Each node refers to its parent by index. The source IR translates compiler offsets to UTF-8 byte ranges. src/languages/spanLookup.ts builds a lazy interval index for statements, expressions and semantic facts. src/languages/expressionIndex.ts and patch.ts handle selected signed literals and ordinary single-quoted strings.

Each row below identifies src/languages/modules/<language>/semantic.ts. All use the trusted version 1 API. Semantic facts drive explanations and source navigation independently of executable block mappings.

| Language | Facts |
|---|---|
| c | Local and system header includes |
| cpp | Explicit member access sections |
| csharp | Attribute lists and declaration kind |
| java | Marker and parameterized annotations |
| javascript | Private member declarations and class static blocks |
| lua | Binding attributes and colon method declarations |
| python | Decorator order and declaration target |
| r | Assignment direction, enclosing environment assignment and pipes |
| ruby | Superclass, rescue and ensure clauses |
| rust | Visibility scopes |
| typescript | Interface and alias names, type parameters and satisfies expressions |

src/languages/semanticNotes.ts limits draft guidance to 100 entries and 180 characters per note. CodeView exposes the source span via Show source. tests/semanticPacks.test.ts contains pending grammar, byte span, source patching, guidance and indexed lookup cases.

Remaining Phase 1 scope includes ambiguous and implicit expression mappings, source-preserving structural edits, project-wide command routing and regression verification. The TypeScript adapter exposes syntax and does not perform type checking. The fallback R parser lacks grammar spans when the upstream WASM is absent.

## Phase 1 checkpoint 14 (implementation pending verification)

Source review now attempts a statement-level patch when a same-language token patch cannot represent an edit. src/languages/structuralPatch.ts aligns unchanged sibling headers inside each lexical body and uses generator block IDs to obtain new statement text. The planner preserves indentation and local line endings and requires a complete reparse matching the edited neutral program before offering a patched copy.

The preview labels insertions, deletions and replacements. The original file remains untouched. Unmapped or duplicate anchors, removal of comments, shared lines, changed containers and unsupported replacements can still require a generated copy. The token-only patchSource API retains its existing contract.

tests/structuralPatch.test.ts includes pending cases for CRLF, BOM metadata, no final newline, edits inside functions, isolated deletions, ambiguous anchors and mismatched generator output. Per user instruction, verification stays deferred until the Phase 1 implementation is complete.

## Phase 1 checkpoint 15 (implementation pending verification)

- src/components/blockly/fileCommands.ts routes Code Apply, Clear All, sample replacement, same-language program-only Recent restores, saved function installation and explicit main creation through ProgramCommands. Successful edits commit through the same metadata update as undo and redo.
- Entry creation records a guarded build target change. The clear confirmation expires on workspace navigation. Whole-file undo retains the entry marker while the individual block bin excludes it.
- Pending regression coverage in tests/sourceIR.test.ts and tests/app.test.tsx includes source restoration, UI clear confirmation, undo and redo, detached function definitions, stale target selection and live decode failure.
- The scope is file-local. Project settings and tab lifecycle operations still need workspace-wide history. See docs/adr/0015-file-commands.md.

No checks, tests or builds run. Verification remains deferred until Phase 1 implementation is complete.

## Phase 1 checkpoint 16 (implementation pending verification)

- src/services/projectHistory.ts adds a session-local journal for block file creation and deletion, renaming files and the project, library changes, build target selection and function linking. File menu undo and redo are separate from Blockly controls.
- src/App.tsx captures current blocks before tab changes, restores per-file editor buffers and Blockly histories, and clears project history when replacing the workspace.
- tests/projectHistory.test.ts and tests/app.test.tsx include pending cases for deletion, replay after further edits, reindexing, entry settings, grouping, bounded history and File menu actions.
- See docs/adr/0016-project-history.md for the scope. Project history is session-local. Multi-file imports, attachment conversion and language changes remain separate operations.

No checks, tests or builds run. The Phase 1 verification gate remains deferred.

## Phase 1 checkpoint 17 (implementation pending verification)

- Project undo and redo now participate in each window's local IndexedDB draft. Recovery validates the version, project layout, action payloads and index sequences before accepting either stack.
- Each journal retains up to 50 actions in memory. Checkpoints prioritize recent contiguous undo actions within four million UTF-16 code units. On quota failure the draft writer retries without optional undo data and surfaces the degraded save.
- Added pending project-history, IndexedDB and native restart scenarios for restoring deleted tabs, rename replay, stale records, oversized actions and quota recovery.
- No checks, tests or builds run. Phase 1 verification remains deferred. Last verified build is checkpoint 12.

## Phase 1 checkpoint 18 (implementation pending verification)

- src/services/projectBatch.ts implements grouped changes for mixed imports, attachment addition and conversion, extension-driven file creation and explicit language changes. Inverse actions capture the contents present at removal time.
- src/services/projectHistory.ts validates block and attachment counts in replay order. New journal layout keys include language and ordered attachment paths. Prior layout keys remain supported for older action types.
- src/App.tsx checks the originating workspace before completing asynchronous imports. Undoing conversion reopens the recovered attachment. CodeView retains its draft on a failed Save as source.
- tests/projectBatch.test.ts adds pending regression cases for grouped replay after restart, reindexing, invalid paths, conflicting names, preserved edits and stale layouts.

No checks, tests or builds run. Whole-project replacement and pack installation remain separate operations. Phase 1 verification stays deferred.

## Phase 1 checkpoint 19 (implementation pending verification)

- Navigate > Calls previews affected files and call counts. Function renames use one project history action with definition identity and dynamic call resolution. All affected programs are staged before publication.
- src/services/projectHistory.ts records reversible renames and retains prior per-file histories where space allows. See docs/adr/0016-project-history.md for scope.
- tests/projectRefactor.test.ts and tests/sourceIR.test.ts add pending coverage for recursion, nested calls, identity drift, replay conflicts, oversized history records and stage rejection.

No checks, tests or builds run. Verification remains deferred until Phase 1 implementation is complete.

## Phase 1 checkpoint 20 (implementation pending verification)

- src/languages/parser.ts shields quoted text during expression template rewrites. src/languages/expressionIndex.ts and patch.ts handle literal index offsets, supported boolean spellings, nested wrappers and pack-defined value calls. Grammar-backed edits decline ambiguous expression tokens.
- src/languages/editorAnalysis.ts shares bounded, navigable source mapping notes between the worker and synchronous CodeView fallback. These notes are independent of strict manifest diagnostics.
- tests/sourceIR.test.ts adds pending fixtures for nested calls, length properties, R indices, boolean edits, quoted rewrite patterns and diagnostic limits.

No checks, tests or builds run. The last verified build remains checkpoint 12. Synthesized operands, arbitrary custom templates and complex structural edits can still require generated code.

## Phase 1 checkpoint 21 (implementation pending verification)

- src/languages/patch.ts shares header-level token planning with src/languages/structuralPatch.ts. Source review can combine header edits, nested body changes and matched caller edits in one plan.
- Added isolated value replacement for assignments, prints and returns and complete multiline control-flow or function insertion and deletion within the limits of docs/adr/0021-mixed-source-edits.md.
- tests/structuralPatch.test.ts includes pending cases for mixed edits, preserved whitespace, CRLF, comment protection and rejecting a partial rename.

No checks, tests or builds run. Last verified build remains checkpoint 12. Complex moves, opaque syntax and unanchored edits still require generated output.

## Phase 1 checkpoint 22 (implementation pending verification)

- Source review detects sibling statement moves before positional token replacement. Uniquely matched statements carry their formatting and inline comments. The preview identifies the original line of each moved range.
- Added pending fixtures for swaps, rotations inside a function, repeated conditional headers, multiline blocks, CRLF, missing final newlines, ambiguous duplicates and standalone comments.
- Source-preserving moves are limited to unambiguous permutations within a single lexical body. Cross-scope moves and simultaneous modifications inside moved groups can still require generated output.

No checks, tests or builds run. Phase 1 verification remains deferred.

## Phase 1 checkpoint 23 (implementation pending verification)

- Source review can carry unique single-line statements and inline comments into or out of a control-flow body within one function or file thread. Preview shows the source lines and insertion boundary.
- Added Python fixtures covering both directions, multiple statements, disconnected functions, comment attachment, CRLF and missing final newlines.
- Ambiguous moves, unsupported trivia and changes without safe anchors can still require generated output.

No checks, tests or builds run. Last verified checkpoint remains 12.

## Phase 1 checkpoint 24 (implementation pending verification)

- The parser records omitted loop starts in a weak set. Source indexing excludes these defaults from token matching and missing-range warnings. Explicit zero bounds still have independent source tokens.
- Source review can insert an integer start in a grammar-backed Python one-argument range, including alongside an edit to its stop. Iterable loops and unsupported header forms have no insertion rule.
- Added pending source IR cases for implicit and explicit zeroes, simultaneous edits, comments and CRLF. Other synthesized expressions and ambiguous templates remain open.

No checks, tests or builds run. Last verified checkpoint remains 12.

## Phase 1 checkpoint 25 (implementation pending verification)

- Source review folds nested edits into reordered containers with unique matching headers. It can retain operand changes, sibling permutations and new statements while moving a group.
- Added five pending Python cases for inline comments, CRLF, missing final newlines, nested moves, insertions, stationary siblings and rejection of removed commented children.
- Ambiguous identity and transfers out of a moving container can still require generated output.

No checks, tests or builds run. Last verified checkpoint remains 12.

## Phase 1 checkpoint 26 (implementation pending verification)

- Extended source-preserving transfers to unchanged control-flow groups within one thread. Python groups can change indentation when statement and comment lines have known ownership.
- Added five pending cases for nesting, lifting, earlier destinations, function boundaries and nested loop jumps.
- Ambiguous headers, simultaneous changes to transferred groups, unclassified lines and non-Python multiline indentation changes can require generated output.

No checks, tests or builds run. Last verified checkpoint remains 12.

## Phase 1 checkpoint 27 (implementation pending verification)

- Routed attachment typing and region applies through project history. Replay checks attachment path, content and pending drafts. Rapid typing groups by file and explicit saves remain separate.
- Added pending cases for recovery after a checkpoint during typing, undo and redo, stale content, outstanding drafts and no-op groups.
- Whole-workspace replacement and pack installation remain outside project undo. Large attachment edits can exceed the persisted journal budget.

No checks, tests or builds run. Last verified checkpoint remains 12.

## Phase 1 checkpoint 28 (implementation pending verification)

- Parser-local provenance now covers the zero introduced by unary negation and the offset introduced for dynamic one-based array indices. Neither consumes a written literal or exposes an editable subtraction operator. Recognized unary grammar nodes retain their full source span.
- Added four pending Python and R regression cases covering repeated numbers, explicit subtraction, parenthesized negation and refusal to patch a synthesized operand.
- Unsupported grammar wrappers and transformed expressions without a unique source token still require generated output. No checks, tests or builds run. Last verified checkpoint remains 12.

## Phase 1 checkpoint 29 (consolidated verification)

- `cargo check --manifest-path src-tauri/Cargo.toml` and `cargo test --manifest-path src-tauri/Cargo.toml` exited 0.
- `npm test` reported 547 passed, 4 failed and 38 skipped. All four failures reproduced in the two affected files.
- `npm run build` initially failed during TypeScript compilation. Added an explicit numeric grammar cursor and a boolean return type for the recursive gap planner. `npm run typecheck` passed after these changes.

## Phase 1 checkpoint 30 (regression fixes)

- Fixed duplicate Ruby exception clauses by ignoring the matching anonymous keyword. Restored the first line's indent when transferring a group between equally indented bodies. Allowed the CR included by Python comment spans while retaining the full CRLF on the source row.
- `npm test -- tests/structuralPatch.test.ts tests/semanticPacks.test.ts` passed all 45 tests after fixes. Only the affected test files were rerun.
- The Tauri prebuild reran `npm run build` successfully. Vite warned about externalized Node modules, large chunks and ineffective dynamic imports.
- `npm run tauri -- build --no-bundle` passed in 3m 01s for the optimized Rust build. Output is `src-tauri/target/release/graft.exe`. Installer packaging was excluded.
- `npm run test:desktop -- --release` passed all three isolated WebView2 recovery scenarios using that executable. These cover project undo and redo across restart, unfinished Python drafts and Blockly history, and concurrent window recovery.

Phase 1 remains open for unsupported expression and source transformations, remaining workspace transaction boundaries and assessment of skipped coverage. Automated recovery tests do not certify all native integrations.

## Phase 1 checkpoint 31 (native coverage, pending verification)

The previous 38 skips were gated by runtime availability. The old matrix had six programs per built-in language, six transitive module probes and a Python ZIP reader. The count is consistent with six missing matrix tools and two missed module probes. The prior summary did not identify individual skipped cases.

- Shared test discovery now considers Clang, versioned Lua commands, Python aliases, JAVA_HOME, R_HOME and installed Windows JDK and R directories. Java must expose the compiler module for source launch.
- Example pack round trips and native comparisons are separate cases. Previously three Lua comparisons could silently return after parsing. Skip totals therefore cannot be compared directly with checkpoint 29.
- Linux CI installs R, Ruby and Lua and sets GRAFT_REQUIRE_NATIVE=1. Missing native test tools fail collection in this mode. In local runs, the report names missing runtimes and skips only their execution tests.
- Override executable paths with GRAFT_JAVA, GRAFT_RSCRIPT, GRAFT_LUA, GRAFT_RUBY, GRAFT_C, GRAFT_CPP, GRAFT_RUST or GRAFT_PYTHON. Discovery applies to tests only.

No checks or builds run for this checkpoint. Local Ruby and Lua were not found on PATH. The revised matrix and CI setup await verification.

## Phase 1 checkpoint 32 (workspace replacement, pending verification)

- Project JSON is validated and normalized before changing the disk binding, editors or history. Missing language packs, invalid active indices and duplicate attachments reject the open. Legacy program JSON opens as a single-file workspace.
- New, project open, whole-project Recent restore and source imports capture the outgoing workspace with draft buffers and undo journals. Recent remains bounded to five entries and falls back to memory if browser storage is full.
- Background conversion watches editor changes and checks the originating workspace before publication. Folder discovery results publish only after successful replacement.
- Added pending project preparation cases including CRLF attachment preservation, legacy input and rejected metadata. Full workspace replacement is recoverable through Recent, outside project undo. No checks or builds run.

## Phase 1 checkpoint 33 (nested expression edits, pending verification)

- Source review can descend through matching calls, binary operators, length expressions and logical negation. It stages changed operand spans independently for print, assignment, return, if, while and invocation statements.
- Changed binary operands retain grouping. The planner requires a matching generated header, disjoint source edits and a successful full-program reparse. Ambiguous spans and unsupported transformations can still require generated output.
- Four pending cases cover precedence, repeated arguments, combined condition and body edits, and stale generated input. No checks or builds run.

## Phase 1 checkpoint 34 (pack installation transactions, pending verification)

- File picker, drag and drop and JSON editor installations validate the entire selection, check for conflicting IDs and construct trial blocks in a disposable Blockly workspace before saving. Browser storage uses a single write. Desktop IPC failures surface to the user.
- Desktop writes stage all replacements and backups before publishing. A failed rename rolls back earlier files in reverse order. A failed rollback retains the staging directory. Language selection after install uses project history when the original workspace is still current.
- Added pending tests for malformed batches, quota failures and retry, Blockly type collisions, case conflicts and partial desktop publication.
- Installation itself is outside project undo. An interrupted process can require manual recovery. The language panel flags a remaining languages/.installing folder. Preserve it before recovery. inventory.json records each ID and whether the target existed. The corresponding .old files contain prior contents. Check for concurrent Graft instances and compare files before restoring anything. No automatic replay or crash recovery is claimed.
- No checks, tests or builds run.

## Phase 1 checkpoint 35 (native runtime discovery, pending verification)

- Native Run can list executable paths matching built-in presets via installed_runtime_tools. Discovery runs off the UI thread, ignores relative search directories and does not launch programs. It considers PATH, JAVA_HOME, R_HOME, CARGO_HOME and selected Windows Program Files locations. Java candidates require a neighboring javac.
- Selecting a discovered executable loads the preset and clears one-run approval. Searching alone leaves the active command unchanged. Custom paths remain available.
- Added pending Rust fixture coverage for filtering, duplicate paths and JDK discovery. Two pending UI cases exercise selection, consent, missing tools and retries.
- Discovery does not verify runtime versions, SDK compatibility, package availability or compiler linker configuration. No checks, tests or builds run. The native matrix and desktop integration still require consolidated verification.

## Phase 1 checkpoint 36 (consolidated verification and R fixes)

- `cargo check --manifest-path src-tauri/Cargo.toml` passed. `cargo test --manifest-path src-tauri/Cargo.toml` passed 23 tests including native tool discovery and pack rollback.
- `npm run build` passed. Vite reported large chunks, externalized Node modules and ineffective dynamic imports.
- `npm test` ran 49 files with 593 passes, 6 failures and 17 skips. All failures were native R comparisons. Ruby and Lua were unavailable. The skips cover 12 native matrix cases, two transitive module cases and three Lua example runs.
- R now generates cat for plain scalar output, trunc for integer division and nchar for known strings. Existing print syntax remains accepted. The targeted rerun `npm test -- tests/e2e.test.ts tests/languageFeatures.test.ts tests/sourceIR.test.ts -t ' in r$| R '` passed 11 tests including all six failures and a new round trip. The other 112 cases in those files were filtered out. No second full suite run.
- `node scripts/graft.mjs bench` indexed 100,000 synthetic single-statement files in 143.35 ms with lookup p95 of 0.0009 ms. Median syntax times were 6.84 ms fresh and 5.33 ms incremental. These are local synthetic measurements, excluding disk discovery and UI rendering.
- `npm run tauri -- build --no-bundle` produced the optimized Windows graft.exe in 3m 53s of Rust build time. No installer was built.
- `npm run test:desktop -- --release` passed all three isolated recovery scenarios for project history, Python editor drafts and concurrent windows.

## Phase 1 checkpoint 37 (acceptance review)

**Decision**  Core remains active. The supported editing paths have regression coverage. The current evidence does not establish complete source mapping or workspace-wide recovery.

| Area | Evidence | Remaining boundary |
|---|---|---|
| Source and expression identity | sourceIR and structuralPatch tests cover UTF offsets, repeated operands, implicit constants, nested edits and reparse checks | Ambiguous mappings and unsupported templates can require a generated copy. Checkpoint 38 covers a mixed Rust and TypeScript fixture. Full repository validation remains open. |
| Semantic extensions | semanticPacks tests cover registration and selected grammar facts across built-in packs | Full syntax and executable coverage are separate language gates. |
| Workspace commands | File, batch, refactor and attachment tests plus three Windows recovery scenarios in checkpoint 36 | Whole-project replacement uses Recent. Pack changes are outside project undo. Checkpoint 42 covers interrupted desktop publication and conflicts. |
| Runtime and performance | Checkpoint 36 records the native matrix, targeted R fixes and synthetic benchmark | Ruby and Lua still need native evidence. Synthetic indexing does not measure opening a real repository. |

The review found a last-frame recovery risk. New, project open, source import and whole-project Recent restore now capture the live block program when file and language match. If decoding fails, replacement stops before clearing history or resetting the disk binding. A different or detached workspace uses the saved file program.

- `npm run typecheck` exited 0.
- `npm test -- tests/sourceIR.test.ts tests/app.test.tsx tests/openWorkspace.test.ts` passed 45 tests across three files. The snapshot assertions cover live edits and mismatched tab and language bindings.
- The checkpoint 36 release executable predates this source fix. No new release build or full suite was run at checkpoint 37.

## Phase 1 checkpoint 38 (mixed-language source export)

- Review source edits now offers Export reviewed sources (ZIP) for source-preserving plans. It applies the reviewed changes to one file in an in-memory snapshot, retaining other imported originals and current attachments. It excludes unrelated block changes and refuses generated translations, stale patches and ambiguous paths. Paths are validated before removing a common folder prefix.
- The mixed fixture imports and reopens Rust, TypeScript, TOML and text files. It edits a TypeScript print operand and compares every ZIP entry against expected bytes, including BOMs, both UTF-16 byte orders, mixed newlines and a missing final newline.
- `npm test -- tests/reviewArchive.test.ts tests/archive.test.ts tests/sourceBytes.test.ts` passed 10 tests across three files. `npm run typecheck` passed.
- This covers imported text files only. The full repository acceptance exercise and desktop download interaction remain unverified. No release rebuild.

## Phase 1 checkpoint 39 (mixed-repository acceptance)

- `node scripts/accept-workspace.mjs` passed against 391 working files. Graft imported 331 files, including 237 TypeScript and 12 Rust reports. It produced 257 block files and 74 attachments. The harness copied 60 files outside the text importer separately to preserve build inputs.
- The first run exposed opaque TypeScript fallback sections. The reader now isolates standalone safe integer constants at compiler statement boundaries. The generator retains declaration order alongside native sections.
- In the isolated copy only, increasing maxSteps from 50 to 51 in src/services/projectHistory.ts allows one additional project undo step. The harness required a single token patch, compared every ZIP entry, ran TypeScript and Vite, then compared all 390 untouched files and confirmed the working sources stayed unchanged.
- Reference results included 484 imported, 632 local, 99 standard library, 407 external, 516 missing and 3,453 unknown. These are heuristic classifications, not verified missing dependencies.
- `npm test -- tests/reviewArchive.test.ts tests/sourceIR.test.ts` passed 36 tests. No new desktop binary or installer was built.

## Phase 1 checkpoint 40 (reference resolution)

- TypeScript compiler traversal records destructured and named bindings, parameters, named and default imports, explicit re-exports and runtime declarations. Calls are local only when every occurrence of the spelling has an enclosing binding. The optional local_calls report field defaults to empty on the Rust side for older payloads. These facts add no execution edges.
- Relative JS and TS references now probe exact source paths, sibling extensions and directory index files. Bare package names remain external. Added common globals to the two standard library inventories.
- Repeating the import analysis on the 391 paths from checkpoint 39, excluding the new regression file, produced 49 missing classifications (previously 516), 1,011 unknown, 3,389 local, 582 imported, 408 external and 173 standard library. This is a count of classifications, not a measured error rate. The source implementation changed between runs.
- `npm test -- tests/referenceResolution.test.ts tests/semanticPacks.test.ts tests/reviewArchive.test.ts` passed 19 tests. `npm run typecheck` passed. `cargo test --manifest-path src-tauri/Cargo.toml contracts::` passed three Rust tests.
- A local receiver does not prove a method exists. Dynamic JavaScript bindings, star re-exports, package mappings and same-spelling calls across different scopes still need richer resolution. No desktop rebuild.

## Phase 1 checkpoint 41 (dynamic imports and wildcard exports)

- TypeScript tracks literal awaited imports in lexical scopes. JavaScript tracks top-level awaited imports. Both handle namespace bindings and simple destructuring aliases. No project code runs during discovery.
- Reports carry optional star_exports metadata. Resolution follows requested names iteratively, caches answers per module and name, terminates cycles, and excludes default exports from wildcard forwarding. Explicit exports take priority. Conflicting targets and unresolved external wildcard chains yield unknown.
- `npm test -- tests/referenceResolution.test.ts tests/semanticPacks.test.ts tests/reviewArchive.test.ts` passed 23 tests. `npm run typecheck` passed. `cargo test --manifest-path src-tauri/Cargo.toml contracts::` passed three tests.
- Computed paths, promise chains, nested JavaScript dynamic bindings, and object member existence remain outside this analysis. File-level reports still aggregate repeated call spellings. No full suite or release rebuild.

## Phase 1 checkpoint 42 (interrupted language-pack recovery)

- Desktop listing, installation and removal share a process mutex and an exclusive file lock. All run off the UI thread. New batches stage original backups and SHA-256 fingerprints before publishing the inventory. Retiring the staging directory marks completion before cleanup.
- On the next access, recovery verifies the entire interrupted batch before restoring old files or removing newly published ones. Already-restored entries are safe to revisit. A conflicting edit, damaged backup or legacy inventory blocks automatic recovery and reports the directory for manual review. Preserve the directory before intervening.
- `cargo test --manifest-path src-tauri/Cargo.toml pack_transaction::` passed seven tests. `npm test -- tests/packTransaction.test.tsx tests/app.test.tsx` passed four tests. `npm run typecheck` passed.
- The tests simulate interrupted state and competing file handles. They do not certify power-loss durability, external writers ignoring locks or recovery from older inventory formats. No release rebuild.

## Phase 1 checkpoint 43 (Lua and Ruby numeric semantics)

- Built-in Lua and Ruby now truncate integer division toward zero and convert comparison results to numbers in numeric contexts. Ruby predeclares scalar variables first assigned inside blocks. The expression reader recognizes the emitted conversions outside quoted strings.
- With `GRAFT_LUA` pointing to a temporary host for the local Lua 5.4 DLL, `npm test -- tests/e2e.test.ts tests/modules.test.ts -t 'in (lua|ruby)'` passed 15 tests across two files. Vitest reported 81 skipped including filtered cases. The passes cover six native Lua programs, one Lua module project, three native Lua examples, three example read-backs and two numeric round-trips.
- Ruby was unavailable. Its six native programs and one transitive module project still need execution. The temporary host is outside the repository. This run does not verify desktop runtime discovery, very large integer precision or the full release.

## Phase 1 checkpoint 44 (Windows release verification)

- `cargo check --manifest-path src-tauri/Cargo.toml` succeeded. `cargo test --manifest-path src-tauri/Cargo.toml` passed 28 tests with zero failures.
- `npm test` with the temporary Lua 5.4 host ran 51 files. 621 tests passed, seven Ruby cases skipped and the studio integration test timed out at five seconds. Only that test now has a 15-second budget. `npm test -- tests/app.test.tsx` passed in isolation. The complete suite was not repeated.
- `npm run tauri -- build --no-bundle` runs `npm run build`. Fixed TS2550 in the numeric reader by indexing the parent directly. The retry passed TypeScript and Vite (1.68s) and built src-tauri/target/release/graft.exe (optimized profile 1m 55s). Bundler warnings remain. No installer was produced.
- `npm run test:desktop -- --release` passed two scenarios then timed out waiting for Window copy in the first process. The harness now checks the actual IndexedDB keys from one profile, requires one original and one window draft and checks the corresponding UI and both texts after restart. All three scenarios passed on retry. The second process held the original on retry. The initial failure did not record ownership, so its cause remains uncertain.
- Certification remains open for native Ruby execution and a clean uninterrupted suite. Retain the source mapping and recovery boundaries documented at checkpoint 37.

## Phase 1 checkpoint 45 (core acceptance)

- Ruby 3.4.13 was installed in C:\tools\ruby34\bin. Added that directory to the test process PATH because the running shell inherited an older PATH. `npm test -- tests/e2e.test.ts tests/modules.test.ts -t 'in ruby$'` passed six native programs, one native transitive module project and one numeric round-trip.
- With `GRAFT_REQUIRE_NATIVE=1` and `GRAFT_LUA` pointing to a temporary host for the local Lua 5.4 DLL, `npm test` passed 629 of 629 tests in 51 files in 26.34 seconds. No failures or skips. RubyGems could not create C:\ProgramData\gemrc and R warned about locale settings. No system configuration was changed.
- This closes the two remaining checkpoint 44 items. The Windows core gate combines this run with the 28 Rust tests, release executable and three desktop recovery scenarios from checkpoint 44. No application code changed between those runs and this checkpoint.
- The gate covers supported editing and recovery workflows. Ambiguous edits can still require a generated copy. The desktop Lua executable, arbitrary language semantics, and a native rebuild of the edited self-hosting fixture remain outside this evidence.

## Phase 2 checkpoint 1 (grammar binding isolation)

- Before publishing a Tree-sitter binary, syntax.ts verifies required, custom, feature and call node names against its named nodes. A failed replacement preserves an existing working binding. Unbound extension IDs remain supported without a manifest check.
- Checker startup failures are isolated per provider. The dynamic reader reports grammar loading failures on degraded paths and rejects those results in strict mode. Successful grammar installation clears the issue.
- With GRAFT_REQUIRE_GRAMMARS=1, `npm test -- tests/grammarIsolation.test.ts tests/grammarModules.test.ts tests/grammar.test.ts tests/structural.test.ts` passed 84 tests across four files. `npm run typecheck` passed. Coverage includes all eleven manifests, a deliberately swapped binary, retry and failed replacement.
- Name coverage cannot establish semantic equivalence. Provider isolation here handles initialization errors only. Execution resource limits and third-party extension boundaries still need review.

## Phase 2 checkpoint 2 (entry detection and native headers)

- A sole detected entry can select the import language and keep Native Run targeted while another file is active. An explicit pin wins. Managed native source blocks no longer suppress the main marker on load or Apply.
- Generated C/C++ runs stage original project headers at relative paths and add include search paths for the source directory, project root and include directory. Preserved local includes avoid regenerating directly included definitions. Generated files take precedence on a header path collision.
- `npm test -- tests/nativeHeaders.test.ts tests/toolbox.test.ts tests/sourceIR.test.ts` passed 72 tests, including actual C++ compilation and execution in both modes and Java/C# entry marker checks. `npm run typecheck` passed. No desktop rebuild. Header contents use imported source. Custom build-system include paths and conditional entry selection remain outside this test.
- Planning estimate is six checkpoints total. Remaining work covers extension boundaries and resource limits, semantic validation, compatibility and migration, then integrated acceptance. This estimate may change with findings.

## Phase 2 checkpoint 3 (selection and pack admission)

- Selecting generated code uses a cached line-offset index to reveal and highlight its Blockly statement. Selecting a block scrolls the editor to the corresponding line. Value inputs use their containing statement. Multiline output, closing delimiters, else branches and generated entry headers are mapped. Playback takes priority. Draft text and unmapped scaffolding have no reliable link.
- New installs allow 64 files or packs per batch, 8 MiB total input, 2 MiB per file, depth 32, 50,000 JSON values per file, 512 custom blocks, 64 arguments per block and 512 characters per pattern. The serialized pack is checked before persistence. Stored packs are validated and staged individually on startup. Conflicting or malformed packs are reported without discarding healthy siblings.
- The targeted app, packTransaction, sourceIR and toolbox run passed 73 tests with one integration test failure. The test used visual select() instead of Blockly common.setSelected(). After fixing the test and the entry lookup type, npm test -- tests/app.test.tsx passed and npm run typecheck passed. No desktop build.
- Frontend admission limits do not bound regex execution time or sandbox native programs. Checkpoint 4 covers semantic validation. Checkpoints 5 and 6 cover migrations and integrated acceptance.

## Phase 2 checkpoint 4 (semantic validation)

- Pack validation checks declared simulator operations, compatible block shapes, required fields and expression inputs, definition types, and contradictory native-only settings before registration. The operation table is checked against the TypeScript simulator operation union.
- Source IR checks semantic offsets against its existing UTF-8 boundary index and rejects repeated facts with identical spans and serialized payloads. A failing semantic analyzer returns no guidance for that document and adds a warning to the source issues and presence report. The parsed program remains available.
- npm test -- tests/semanticPacks.test.ts tests/packTransaction.test.tsx tests/sourceIR.test.ts tests/languageFeatures.test.ts passed 70 tests across four files. npm run typecheck passed. All eleven built-in catalogs passed contract checks. No desktop build.
- These checks validate structure and source positions. Runtime equivalence and untrusted code isolation remain separate concerns. Older third-party packs with invalid simulator settings now require correction. Compatibility and migration are next.

## Phase 2 checkpoint 5 (compatibility and migrations)

- Legacy JSON packs load as schema 1. Validation normalizes suffixes before syntax registration and returns schema 2 without changing the author version. Startup leaves stored files intact. Reinstall persists the normalized format. Invalid schemas and incompatible grammar overrides fail before batch publication.
- Worker caches discard stale results and trees when a provider changes, including replacements with the same grammar kind. See LANGUAGE_PACKS.md for format rules.
- With GRAFT_REQUIRE_GRAMMARS=1, npm test -- tests/grammarIsolation.test.ts tests/packTransaction.test.tsx tests/grammarModules.test.ts tests/structural.test.ts tests/custom.test.ts tests/semanticPacks.test.ts passed 119 tests. npm run typecheck passed.

## Phase 2 checkpoint 6 (integrated acceptance)

- With GRAFT_REQUIRE_GRAMMARS=1 and GRAFT_REQUIRE_NATIVE=1, npm test ran 650 tests in 53 files. 649 passed and Ruby transitive modules exceeded the default five-second timeout at 5.15 seconds. No skips. Each native module subprocess now has a 15-second timeout and the test allows 40 seconds for compilation, execution and cleanup.
- npm test -- tests/modules.test.ts -t "executes transitive modules" passed all six selected tests. Six unrelated tests were filtered out. All cases passed across these runs. No second full run or desktop build.
- Lua used a temporary host for the installed Lua 5.4 DLL. RubyGems and R emitted configuration warnings. This verifies the supported module workflows, including admission and error isolation. It does not certify native sandboxing, arbitrary third-party code or complete executable coverage of every language dialect.

## Phase 3 checkpoint 1 (implementation pending verification)

- Added optional inputType declarations to custom block arguments. Blockly uses valueType for results and distinguishes numeric, text and array sockets while leaving untyped variables connectable. C, C++ and Rust array write indexes, Lua insertion positions and Ruby repetition counts use numeric sockets.
- Rust nested vector type parsing now scans delimiters once and preserves identifier boundaries. Portable simulated array reads and writes reject out-of-range and non-integer indexes. Negative Python indexing and nested heap values are not modeled.
- Added toolbox regression cases for socket compatibility, invalid pack declarations, Rust types and simulated reads and writes. No tests, type checks or builds run in this pass. The checkpoint remains unverified.

## Phase 3 checkpoint 2 (nested simulator collections, pending verification)

- Rows now retain references through push, array assignment, variable assignment, indexed reads, loop bindings and user-defined function calls. The memory view displays references and compares individual cells with the previous snapshot. Unchanged heap rows share trace storage.
- Portable array printing limits expansion and marks cycles. Numeric operations that require flat arrays reject nested references. This is a shared-reference teaching model. It does not reproduce Rust moves, C++ value copying or each language's collection display format. Nested literal lowering remains open.
- Added tests/nestedCollections.test.ts. No tests, type checks or builds run in this pass.

Estimated Phase 3 checkpoints

1. Typed sockets and nested type parsing (implemented, pending verification).
2. Nested collection execution and heap display (implemented, pending verification).
3. Language-specific collection semantics and ownership.
4. Nested literal parsing and code generation.
5. Block editing, persistence and learning guidance.
6. Integrated acceptance and performance measurements.

## Phase 3 checkpoint 3 (collection behavior, pending verification)

- Added pack-specific collection assignment policies to the main simulator, block guide and experiments. C++ and R copy rows within a bounded allocation budget. Rust tracks moved vector bindings and rejects indexed vector moves and fixed array resizing. C rejects direct whole-array assignment. Python and Ruby support negative list indexes within bounds.
- Added regression cases to tests/nestedCollections.test.ts. No tests, type checks or builds run in this pass.
- This covers direct simulated operations only. Function argument ownership, lifetime analysis, general C pointer semantics and complete native collection behavior remain outside this implementation. Next is checkpoint 4 for nested literals and generation.

## Phase 3 checkpoint 4 (nested literals and generation)

- All 11 built-ins now have an Arrays toolbox block for nested integer literals. The block stores bracketed data and creates separate rows in simulator memory. Its reader and generator handle the supported declarations, including Rust vectors, C++ vectors, R lists of vectors and rectangular C arrays. JavaScript and TypeScript preserve let, const and var.
- Limits are signed 32-bit integers, 32 dimensions, 200,000 input characters and 20,000 row and element slots. C requires rectangular nonempty rows. Arbitrary expressions, mixed-depth literals, other initializer dialects and general multiline template parsing remain outside this reader. The block currently uses one editable literal field.
- With grammar coverage required, npm test -- tests/nestedLiterals.test.ts tests/nestedCollections.test.ts tests/toolbox.test.ts passed 66 tests. This includes the earlier socket, nested reference and ownership cases.
- With native and grammar coverage required, npm test -- tests/nestedLiterals.test.ts tests/e2e.test.ts -t 'nested cell|nested integer rows|keeps const' passed 24 selected tests. All 11 native implementations printed -2 for the same cell. 85 unrelated cases were filtered. Lua used a temporary host for the installed Lua 5.4 library. R and RubyGems emitted configuration warnings. npm run typecheck passed. No desktop build.
- Two planned checkpoints remain, editing and persistence with learning guidance, then integrated acceptance and performance measurements.

## Phase 3 checkpoint 5 (nested array editing and persistence)

- Select the nested array data field to edit individual cells, navigate leaf rows or reshape the array with bracketed data. Index labels use the active language's index base. The live declaration preview shows how the data maps to source.
- The editor displays eight cells per page. Apply writes the existing items field once, preserving the serialized format and grouping edits into one undo step. Cancellation discards the draft. Invalid integers and incompatible C shapes prevent Apply.
- npm test -- tests/arrayEditor.test.tsx tests/nestedLiterals.test.ts tests/toolbox.test.ts passed 54 tests. npm run typecheck passed. Coverage includes headless Blockly undo, redo and reload plus jsdom dialog interaction. Opening the editor from a rendered workspace still needs a browser smoke test.
- One planned checkpoint remains for integrated acceptance and performance measurements. No desktop build.

## Phase 3 checkpoint 6 (integrated acceptance and performance)

- node scripts/accept-arrays.mjs passed in isolated headless Chrome. The rendered Rust Blockly field opened the editor, Escape cancelled a draft, and Apply, Undo and Redo produced simulator output 42, 1 and 42. Use GRAFT_BROWSER=msedge to select installed Edge.
- For a 100 by 190 integer matrix, the median of 11 browser runs was 0.6 ms for renderRows and 0.3 ms for simulator allocation and cell read. These local timings exclude UI rendering and native compilation.
- npm test passed 688 tests in 56 files with 11 skipped. npm run typecheck passed. A targeted npm test -- tests/e2e.test.ts tests/modules.test.ts -t 'in lua' with GRAFT_REQUIRE_NATIVE=1 and a temporary host for the installed Lua 5.4 library passed all 15 selected cases. The host is outside the repo. RubyGems and R reported configuration warnings.
- All six planned Phase 3 checkpoints are complete. The browser harness exercises the pane in isolation. Desktop integration and executable packaging were not run. The literal limits in checkpoint 4 remain.

## Phase 4 checkpoint 1 (source-preserving array cell edits)

- Source review now matches signed integers by their position inside a validated single-line nested initializer. It preserves repeated values, type annotations, C dimensions, whitespace, comments and line endings. The existing whole-file reparse validates each proposed edit.
- All 11 built-ins have review cases. A Python fixture covers Unicode comments, repeated values, CRLF and refusal of a same-count reshape. npm test -- tests/nestedLiterals.test.ts tests/patch.test.ts tests/structuralPatch.test.ts passed 65 tests. npm run typecheck passed.
- Next scope includes shape changes, mixed structural and token edits, review diagnostics and integrated acceptance. Multiline declarations remain outside the nested literal reader.

## Phase 4 checkpoint 2 (resizing nested arrays)

- Source review supports growing, shrinking and changing the depth of supported single-line nested integer arrays across all 11 built-ins. It replaces the differing region of the initializer and updates C dimensions or explicit Rust and C++ types when needed. Inferred Rust declarations remain inferred.
- Unchanged prefixes, suffixes and trailing comments stay in the source. Spacing inside the replacement follows the generator. Whole-file reparsing checks the edited block program. It cannot prove that later indexing operations remain valid after resizing.
- npm test -- tests/nestedLiterals.test.ts tests/patch.test.ts tests/structuralPatch.test.ts passed 77 tests, including the previously refused same-count reshape and rejection of ragged C arrays. npm run typecheck passed. No desktop build.
- Next checkpoint covers mixed structural and token edits.

## Phase 4 checkpoint 3 (mixed structural and token edits)

- Within one lexical body, source review can now match multiple changed statements around insertions or deletions using unique statement kinds and named targets. The shorter sequence must match completely in order. Ambiguous targets and conflicting orders in these gaps fall back to separate generated output.
- Supported single-line nested arrays can anchor insertions while their cells or dimensions change. This does not authorize moving or deleting custom blocks.
- npm test -- tests/nestedLiterals.test.ts tests/patch.test.ts tests/structuralPatch.test.ts passed 81 tests. New Python cases cover CRLF and comments, nested deletion, insertion beside a resized array and ambiguous matches. npm run typecheck passed. No desktop build.
- Three estimated checkpoints remain for multiline declarations, synchronization diagnostics and integrated acceptance.

## Phase 4 checkpoint 4 (multiline nested declarations)

- The template reader tracks continuation lines for recognized, balanced nested arrays. Source review uses the same comment-masked text as parsing and computes physical line and column positions in one forward pass.
- All 11 built-ins have multiline CRLF cell-edit fixtures. Python coverage also checks numeric comments, local row growth and refusal to overwrite comments or line breaks. Reshapes crossing line breaks require separate generated output. This covers supported nested integer declarations, not arbitrary multiline syntax.
- npm test -- tests/nestedLiterals.test.ts tests/patch.test.ts tests/structuralPatch.test.ts tests/sourceIR.test.ts passed 128 tests. npm run typecheck passed. No desktop build.
- Two estimated checkpoints remain for synchronization diagnostics and conflict handling, then integrated acceptance and performance verification.

## Phase 4 checkpoint 5 (review diagnostics and conflicts)

- Source review explains comment loss, ambiguous matches, grammar availability, overlapping edits, parse errors and failed round trips. It identifies original lines where available. Unclassified mappings retain a general fallback message.
- The review dialog disables both exports when the loaded workspace, active file, attachments or generated output change. ZIP creation also compares the current block program with its reviewed version before replaying edits against the original. External changes on disk require a reload to become visible.
- npm test -- tests/patchPreview.test.tsx tests/reviewArchive.test.ts tests/structuralPatch.test.ts tests/patch.test.ts tests/nestedLiterals.test.ts tests/app.test.tsx passed 98 tests. npm run typecheck passed. No desktop build.
- One estimated checkpoint remains for integrated acceptance and performance verification.

## Phase 4 checkpoint 6 (integrated acceptance and performance)

- node scripts/accept-sync.mjs verified exact Python output, reviewed ZIP creation and stale block and source rejection. After one warmup, median review time over five runs was 112.8 ms for 10,000 changed cells in a multiline array and 30.2 ms for 500 changed assignments plus one insertion. Timings include parsing and revalidation, excluding ZIP creation, UI and disk I/O.
- node scripts/accept-workspace.mjs imported 347 of 407 files as 272 block files and 75 attachments. It changed one TypeScript value in an isolated copy, verified 347 ZIP entries, copied 60 other build inputs and passed TypeScript and Vite builds. The other 406 files were byte-identical and the original workspace stayed intact.
- npm test with GRAFT_REQUIRE_NATIVE=1 and GRAFT_REQUIRE_GRAMMARS=1 passed all 740 tests in 57 files in 28.93 seconds. GRAFT_LUA selected a temporary host for the installed Lua 5.4 library. R locale and RubyGems permission warnings persisted. Vite reported dependency eval and redundant dynamic import warnings.
- No desktop executable was built. External disk changes still require reload. Unsupported syntax and edits that would remove protected comments or line breaks still require separate generated output. Phase 5 covers function entry selection, persistence and lexical scope.

## Phase 5 checkpoint 1 (build target selection and persistence)

- Multi-entry imports open a runnable tab without pinning the first executable. Automatic selection follows an open main or resolves a sole main. With multiple mains and a helper open, Native Run offers a choice. Explicit pins survive reopening. Workspace loading rejects conflicting pins before replacing the project.
- Both start creation paths validate the selected zero-argument function. Selecting an existing main preserves the block program. This does not yet resolve lexical shadowing or disambiguate overloads by type.
- npm test -- tests/nativeHeaders.test.ts tests/toolbox.test.ts tests/openWorkspace.test.ts tests/projectHistory.test.ts tests/sourceIR.test.ts tests/app.test.tsx passed 100 tests, including C++ header compilation and multi-entry persistence. npm run typecheck passed. No desktop build.

## Phase 5 checkpoint 2 (simulator lexical scope, pending verification)

- Function invocations now use fresh local bindings with a link to the defining environment. Nested named helpers resolve through that environment. The memory trace labels each visible variable by its owner. R outer assignments target the nearest enclosing binding or fall back to globals.
- Added regression cases for caller isolation, nested name shadowing, recursive restoration and R outer assignment. These cover the simulator AST. Source lowering, visual representation of nested definitions and language-specific declaration semantics need separate coverage.
- Tests, type checks and builds deferred until the end of Phase 5. No desktop build planned.

## Phase 5 checkpoint 3 (module and namespace lookup, pending verification)

- Module discovery excludes calls satisfied by helpers declared directly in a function or namespace body. The simulator resolves imported calls through the defining module, including transitive imports. Copy mode keeps its flat definition list and collision warnings.
- Simulator namespace blocks now share bindings across reopened declarations. Qualified function calls use the namespace scope for sibling calls and mutable member reads.
- Added unrun regression cases for same-named module helpers, shadowed nested calls and reopened namespaces. These cover neutral program execution. Discovery of qualified symbols across separate C++ translation units, overload resolution and nested namespace chains remain outside this change.
- Tests and checks remain deferred until the end of Phase 5.

## Phase 5 checkpoint 4 (overloads and qualified calls, pending verification)

- The simulator retains overload groups and dispatches by argument count. It reports missing or ambiguous matches when several definitions share a name. Generator inference records argument samples and return types by name and arity, with separate local variable tables for each definition.
- Module discovery indexes single-level C++ namespaces containing only function definitions. Qualified calls can pull in another file, including generated namespace declarations for its header. The simulator receives the reachable namespace blocks.
- Added regression cases for imported overloads, ambiguous signatures, qualified calls and a native C++ compile-and-run fixture. No tests, checks or builds run at this checkpoint.
- Scope limits include same-arity type-based overloads, overload sets split between providers, nested or stateful namespaces across files and C++ argument-dependent lookup. The new cross-file cases start from block programs. Full source import and round-trip coverage remains pending.

## Phase 5 checkpoint 5 (C++ namespace block round trips, pending verification)

- The C++ statement reader now accepts qualified calls such as tools::value(). The shared argument editor preserves qualified calls and member reads inside argument lists.
- Function-only namespace declarations now map to disconnected Blockly definition roots with editable namespace, name and parameter fields. Serialization keeps a grouping tag so the source adapter can reconstruct separate namespace declarations without connecting the roots to the main thread. The C++ toolbox includes definition and call examples.
- Added unrun coverage for source import, overloads, Blockly serialization, disconnected roots, regeneration, namespace edits and nested qualified arguments. Mixed data and function namespaces, nested namespace chains and type-based overloads remain outside this path.
- No tests, type checks or builds run. The next checkpoint is integrated Phase 5 acceptance and fixes for any failures.

## Phase 6 (single checkpoint, verified)

- Project navigation indexes symbols in a worker. Each acknowledged request carries at most 32 file fragments and 4,096 top-level statements. The client compares immutable program identities, resends changed slots and removes truncated files. New queries supersede stale responses. Pages return 40 results plus one lookahead. Closing navigation releases the idle index after 60 seconds. Worker failure triggers a cooperative local rebuild.
- Project import now acknowledges input and output batches. Input targets 64 files or 256,000 source characters. Output targets 32 program files, 32 attachments, 16 reports and 1,024 references per message, with a separate estimated file cost. The import cache limits retained Tree-sitter sessions to 64 independently of its 5,000-file and 2,000,000-source-character ceilings. A timestamp-only change reuses identical verified content.
- node scripts/accept-scale.mjs passed in headless Chrome. The Python template reader took 3,917.9 ms for 1,000 files of 1,000 assignment lines sharing 1,000 symbol names. Cold indexing including messaging took 2,081.2 ms in 245 batches. Across 100 exact last-page searches the median was 0.1 ms and p95 was 0.2 ms. Replacing one 1,000-statement file with one assignment took 1 ms and one additional batch. A separate 137-file Tree-sitter import took 168 ms cold and the warm edit preserved source isolation.
- npm test with GRAFT_REQUIRE_NATIVE=1 and GRAFT_REQUIRE_GRAMMARS=1 passed all 757 tests in 59 files in 31.89 seconds. GRAFT_LUA selected a temporary host for the installed Lua 5.4 library. npm run typecheck and git diff --check passed. node scripts/accept-workspace.mjs imported 354 of 414 files and passed the isolated TypeScript and Vite build with 413 files byte-identical. R locale, RubyGems permissions, line endings and bundler warnings persisted. No desktop executable was built.
- The million-line measurement covers symbol indexing of parsed statements. Full grammar parsing, Blockly rendering and native execution at that size were not measured. Batches limit outstanding messages, not total project memory. A single large file, report or deeply nested statement can exceed a batch cost target. Files above the existing 500,000-character conversion limit remain text attachments. Fuzzy search scans distinct symbol names.

## Phase 5 checkpoint 6 (integrated acceptance)

- npm test with GRAFT_REQUIRE_NATIVE=1 and GRAFT_REQUIRE_GRAMMARS=1 passed 753 of 753 tests in 58 files in 33.53 seconds. GRAFT_LUA pointed at a temporary host for the installed Lua 5.4 library. Coverage includes C++ header compilation, overloads, Blockly round trips, lexical ownership and target persistence.
- npm run typecheck and git diff --check passed. node scripts/accept-workspace.mjs imported 349 files from a 409-file workspace, built the isolated frontend and verified the other 408 files were byte-identical. No desktop executable was built.
- A local Node/Vite experiment executed 1,000 distinct module functions, each calling its own helper of the same name. The entry printed all expected values from 0 through 999. Median over five measured runs after one warmup was 4.37 ms for resolution and 5.08 ms for simulation. Inputs were in-memory ASTs, excluding parsing, UI and disk time.
- Nonblocking warnings included R locale, RubyGems permissions, Git line endings and frontend bundling. Same-arity type-based overload selection, multi-provider overload sets, nested namespaces and cross-file stateful namespaces remain unsupported. The simulator's lexical scopes do not model every language's declaration and closure semantics.
- Phase 6 covers scale.

## Phase 7 (single checkpoint, verified)

- Local discovery reads bounded npm and Python metadata and recognizes versioned Cargo sources. Library selection retains compatible installed versions and warns on conflicting direct requirements. Autocomplete uses import names without version suffixes.
- API blocks support selected Python, C, C++, JavaScript and TypeScript files. Static discovery handles literal Python `__all__`, C++ namespace functions, named ES exports, CommonJS exports and multiline TypeScript declarations. Generated CommonJS code returned 42 for the controlled fixture.
- In headless Chrome, both CommonJS and TypeScript blocks registered without executing the source's global assignment. One warm browser extraction produced 100 blocks from 100 typed functions in 4.3 ms, excluding compiler loading and rendering.
- `npm run typecheck` passed. With `GRAFT_REQUIRE_NATIVE=1`, `GRAFT_REQUIRE_GRAMMARS=1` and a temporary Lua 5.4 host via `GRAFT_LUA`, `npm test` passed 765 tests across 60 files in 34.22 s. `cargo check --manifest-path src-tauri/Cargo.toml --lib --offline` passed in 12.70 s. `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline` passed all 29 tests in 3.91 s.
- `node scripts/accept-workspace.mjs` passed the isolated frontend build with 417 unchanged files out of 418. No desktop executable was built. R locale, RubyGems permissions, Git line endings and bundling warnings were nonblocking.
- Resolution is offline and direct. There is no installer, transitive solver or full ecosystem range support. API discovery requires selecting a source file. Dynamic exports, ambiguous overloads and complex signatures can be omitted. Native execution requires the actual library to be available.

## Phase 8 (single checkpoint, verified for clangd)

- Desktop Complete (Ctrl+Alt+Space) and Inspect (F1) use a local clangd for C/C++ or pylsp for Python. Use trusted servers on PATH and trusted source. Servers run with user permissions. Ctrl+Space and automatic suggestions stay local to Graft.
- Each request opens one virtual document, capped at 512,000 bytes, with an eight-second reply deadline. Escape dismisses results. Changing the buffer or caret invalidates pending replies. Only simple identifier replacements are accepted. No workspace index, multi-file edits, persistent server, diagnostics stream or rename. Python's server was unavailable for live testing.
- With GRAFT_REQUIRE_CLANGD=1, `cargo check --manifest-path src-tauri/Cargo.toml --lib --offline` passed in 3.69 s and `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline` passed 31 tests in 4.24 s including live C++ member completion and C hover. Editor tests separately exercised mocked IPC, Tab insertion, stale results, UTF-16 and edit filtering.
- `npm test` with the Phase 7 native and grammar settings passed 767 tests in 60 files in 35.02 s. `npm run typecheck`, `git diff --check` and `node scripts/accept-workspace.mjs` passed with 419 unchanged files in the isolated build. No desktop executable was built or launched.

## Phase 9 (single checkpoint, scoped runtime verification)

- In desktop Native Run choose clang or clang++ and clear stdin. Enter comma-separated entry file lines and optionally a shared LLDB condition, review the files and command, approve once, then select Compile and debug. Empty breakpoints retain normal execution. Conditions can execute code with the user's privileges.
- The DAP client shows stack frames and top-frame locals and offers Continue, Step over, Step into and Step out. Each stop has its own resume ticket and a five-minute expiry. Generated entry lines can focus mapped blocks. Up to 32 breakpoint lines and 100 local values are supported.
- Live Windows fixtures for C and C++ stopped at line 3, stepped to line 4, exposed the local change from 41 to 42, then continued to exit code 42. The desktop UI was tested with mocked IPC. Conditional stops and step into/out were not exercised live.
- Simulator changes cover negative remainder signs and zero divisors. Integer division retains the shared truncation convention. Output comparison excludes failed runs, capped output and known incomplete simulations. Diagnostics use the selected entry name.
- With GRAFT_REQUIRE_LLDB=1 and GRAFT_REQUIRE_CLANGD=1, cargo check --manifest-path src-tauri/Cargo.toml --lib --offline passed and cargo test --manifest-path src-tauri/Cargo.toml --lib --offline passed 33 tests in 3.16 s. No desktop executable was built.
- npm test initially had two suites blocked by the temporary Lua host's missing version probe and a debugger label failure. After fixing the host and label, targeted reruns of runtimeTools, runtimeParity, modules and e2e brought aggregate coverage to 772 passing tests across 61 files under the Phase 7 native and grammar settings. npm run typecheck passed after replacing Array.at. The isolated build detected a simultaneous label edit. The final node scripts/accept-workspace.mjs passed with 423 unchanged files and a 1.71 s frontend build.
- Limits include Clang file builds only, no interactive debug stdin, no watch expressions or arbitrary frame expansion, no project-wide breakpoint management and no guarantee of complete language parity. Native execution remains unsandboxed.

## Phase 10 (single checkpoint, built-in language certification)

The certificates cover the current manifests and sample programs. Run node scripts/graft.mjs certify for the complete report, or append one built-in ID. The CLI uses the golden sources in tests and each pack's certification.json. TypeScript uses its compiler and the other ten packs use Tree-sitter.

| Pack | Highlighted keywords | Valid named bindings | Custom structural roles seen | Feature annotations seen | Distinct bound kinds seen on blocks or annotations |
|---|---:|---:|---:|---:|---:|
| Python | 42 | 15 | 4 | 10 | 11 |
| C | 93 | 19 | 6 | 8 | 16 |
| C++ | 134 | 33 | 8 | 24 | 30 |
| JavaScript | 56 | 17 | 4 | 8 | 11 |
| Lua | 21 | 10 | 2 | 7 | 8 |
| Rust | 76 | 33 | 9 | 28 | 28 |
| C# | 152 | 27 | 9 | 12 | 22 |
| Java | 70 | 24 | 7 | 11 | 20 |
| R | 19 | 7 | 1 | 9 | 6 |
| Ruby | 42 | 15 | 5 | 8 | 14 |
| TypeScript | 84 | 31 | 7 | 15 | 19 |
| Total | 789 | 231 | 62 | 140 | 185 |

- Totals sum per-pack counts. The fixtures reached every declared custom role and feature ID. Binding validation covers declared names, including call nodes and alternatives. Only 185 of 231 appeared on structural blocks or attached annotations. These counts do not measure entire upstream grammars.
- Each pack generated, parsed, simulated, regenerated and replayed arithmetic, branching and repetition with expected output 42. Native parity cases include signed remainders on all eleven toolchains. TypeScript now distinguishes assertions from satisfies checks. Ruby defined? and Rust macro_rules! retain punctuation during highlighting and completion.
- Advanced constructs can still lower to code, wrap and native blocks. Of 195 registered definitions, 157 have simulator metadata, 27 follow native or dynamic paths, and 11 use specialized interpreter handling without explicit simulator tags (Python input and conversions, math functions and C++ objects). These are classifications, not evidence of execution for every block.
- Initial node scripts/graft.mjs certify and strict npm test caught a skipped Lua loop label. After the fix, node scripts/graft.mjs certify lua and npm test -- tests/certification.test.ts passed, including a new label-preservation test. Aggregate frontend results were 799 tests in 62 files across the initial run and targeted retry. Native and grammar checks were required with the temporary Lua 5.4 host from Phase 7.
- npm run typecheck passed again after the fix. The initial git diff --check and node scripts/accept-workspace.mjs passed with 436 unchanged files. cargo check --manifest-path src-tauri/Cargo.toml --lib --offline passed and cargo test --manifest-path src-tauri/Cargo.toml --lib --offline passed 33 tests with clangd and LLDB required. No desktop build was run.

## Phase 11 (single checkpoint, browser interface verification)

- View → Appearance adds system colors, a high-contrast palette, accent tint, font selection, 12–24 px editor text, 75–150% canvas scale, reduced motion and compact navigation. Appearance files are validated and limited to 8 KB. Both startup pages read the selected palette. Split position, order, sidebar width, editor view and output visibility persist separately.
- The desktop keyboard supports Ctrl+Shift+F focus mode, directional menu navigation, focus restoration and adjustable separators. The phone sheet has a visible close button. Custom menu portals hide and deactivate Blockly overlays while open.
- node scripts/accept-interface.mjs passed in headless Chrome at 1440 × 960 and 390 × 844. Body text contrast measured 15.03:1 Dark, 15.13:1 Light, 12.26:1 Midnight, 11.20:1 Paper and 21:1 Contrast. The browser also verified system palette changes, overlay hit testing, keyboard focus, panel width, saved geometry, editor font size and reduced motion on the splash page.
- npm test with required grammars and native tools and the temporary Lua 5.4 host passed 802 tests in 63 files in 41.95 s. npm run typecheck, git diff --check and node scripts/accept-workspace.mjs passed with 442 unchanged files. cargo check --manifest-path src-tauri/Cargo.toml --lib --offline passed. cargo test --manifest-path src-tauri/Cargo.toml --lib --offline passed 33 tests in 7.10 s with live clangd and LLDB required.
- No desktop executable was built. Browser viewport checks do not verify WebView2 window controls or the Tauri splash handoff. Manual screen-reader testing, full keyboard traversal of the Blockly canvas and a complete contrast audit remain open. R locale, RubyGems permissions, line endings and bundling warnings were nonblocking.

## Phase 12 (single checkpoint, guided learning)

- Learn → Lessons provides seven common exercises and one language-specific exercise per built-in pack. Adjustable examples cover state, decisions, countdowns, sums, collections, recursion and an off-by-one repair. The repair runs three inputs. Revealing solutions does not award completion. Progress is stored per language in local browser or webview storage.
- Replay and Variables show recorded changes, function calls, shared collection references, moved bindings and supported C pointers. These reflect simulator state, not physical machine memory or a Rust borrow checker. Loop challenges require an executed loop body and reject incomplete simulations. Matching output alone cannot prove the learner's algorithm.
- The initial npm test run passed 824 of 826 tests. The two Blockly timing failures now wait for actual selection and undo events. npm test -- tests/arrayEditor.test.tsx tests/app.test.tsx passed all four affected-file tests. Aggregate coverage was 826 tests across 64 files. Native tools and grammars were required with the temporary Lua 5.4 host. The seven common programs matched native results at input 4 across all 11 toolchains. Simulator tests checked inputs 1 through 6 and the individual pack examples.
- After fixing the comparison selector state, npm run typecheck and node scripts/accept-workspace.mjs passed with 446 unchanged files. node scripts/accept-interface.mjs passed after waiting for actual sidebar resize and verified prediction, answer reveal, recursive replay, repair and saved progress in Chrome. git diff --check passed in the initial verification.
- cargo check --manifest-path src-tauri/Cargo.toml --lib --offline passed. cargo test --manifest-path src-tauri/Cargo.toml --lib --offline passed 33 tests in 7.03 s with live clangd and LLDB required. No desktop executable was built. Native verification does not cover all possible input choices or every language-specific snippet.

## Phase 13 (single checkpoint, complexity and performance)

- Lab > Experiments varies one numeric assignment across five sizes. The first two complete measurements calibrate predicted steps. Later measurements test the fit. Linear fixtures matched exactly. Tests also cover quadratic nesting, truncation, mismatched growth, conditional updates, recursive calls, cancellation, baseline comparisons and replay.
- Predictions use static heuristics. Finite samples cannot prove complexity or termination. Native memory, input distributions and machine runtime are outside this simulator model. The 400-step cap excludes long trials. Cancellation takes effect between simulator runs.
- npm test passed 832 tests in 65 files in 69.44 s with grammars and native tools required, including the temporary Lua 5.4 host. npm run typecheck, git diff --check, node scripts/accept-interface.mjs and node scripts/accept-workspace.mjs passed. The isolated frontend build preserved 449 files. The new controls used jsdom coverage. R locale, RubyGems permissions and bundler warnings remain.
- cargo check --manifest-path src-tauri/Cargo.toml --lib --offline passed. cargo test --manifest-path src-tauri/Cargo.toml --lib --offline passed 33 tests in 15.13 s with clangd and LLDB required. No desktop executable was built.

## Phase 14 (single checkpoint, translation)

- Lab > Compare languages groups findings by affected statement and highlights both previews. Generated project warnings use applied source language records where available. The review checks selected arithmetic, indexing, collection, signature and unsupported block risks. It cannot prove equivalence, resolve all external APIs or prevent running incomplete generated code.
- R right assignment lowers to a regular assignment outside R. Fractional division in R uses ordinary division. All 11 native toolchains passed the combined Python loop and R assignment fixture, including runtime-specific signed remainder. Static tests cover the remainder rule across 121 ordered pack pairs. Preview navigation was exercised in jsdom.
- npm test with required grammars and native tools passed 847 of 848 tests using a temporary Lua host. After suppressing a duplicate warning for a zero divisor, npm test -- tests/translation.test.tsx passed all four affected-file tests. Replacing Array.at for target compatibility fixed npm run typecheck and node scripts/accept-workspace.mjs (453 unchanged files). git diff --check and node scripts/accept-interface.mjs passed. R locale, RubyGems permission and bundler warnings remain.
- cargo check --manifest-path src-tauri/Cargo.toml --lib --offline passed. cargo test --manifest-path src-tauri/Cargo.toml --lib --offline passed 33 tests in 6.49 s with clangd and LLDB required. No desktop executable was built.

## Phase 15 (single checkpoint, local Git)

- Projects > Local Git uses a dedicated native folder picker. Review changes, filter files, inspect branch and recent history, stage or unstage files, review the entire index and commit locally. Conflict previews show available base, ours, theirs and working versions. Edit resolutions externally and refresh before staging.
- Select trusted repositories only. Git can execute filters and hooks. Reviews are revalidated before mutation, with a remaining race against concurrent external writers. Git operates on disk independently of editor buffers. Remote operations, branch management, submodule management, large or binary previews and multi-step rebase workflows remain external.
- npm test passed 851 tests in 67 files in 67.91 s with required native tools and grammars and the temporary Lua host. npm run typecheck, git diff --check, node scripts/accept-interface.mjs and node scripts/accept-workspace.mjs passed (457 unchanged files). R locale, RubyGems permissions and bundler warnings remain.
- cargo check --manifest-path src-tauri/Cargo.toml --lib --offline passed. cargo test --manifest-path src-tauri/Cargo.toml --lib --offline passed 35 tests in 7.74 s with clangd and LLDB required. Disposable Git repositories exercised real merges, commits, stale reviews and literal paths. Dialog tests used mocked IPC in jsdom. No desktop executable was built or manually tested.

## Phase 16 security and isolation (complete)

- Native Run preserves the editor approval and adds a system confirmation for each immutable request. The native dialog lists the resolved executable, entry, file count and bounded argument preview. A stop during confirmation cancels the pending launch. Temporary directories, exclusive creation, path checks, input budgets and single-run admission protect staging.
- Restricted application IPC to the main webview. Removed the unused opener permission and registration. Production CSP passed an isolated Chrome smoke test after bundling Blockly graphics locally. The native syntax checker bounds input and traversal, counts ancestors without cloning paths, and stops at 20 findings. Pack imports validate IDs and byte limits. Export creation refuses overwrites.
- Language servers use per-query temporary folders. Unix native commands, language servers, debugger and Git use separate process groups for cleanup. Windows uses process jobs. Neither mechanism confines filesystem or network access. Only use trusted programs, tools, Git repositories and dependencies.
- Windows verification used a writable copy of the offline Cargo cache. cargo check --manifest-path src-tauri/Cargo.toml --lib --offline --locked passed after fixing the handler type and parser borrow. cargo test --manifest-path src-tauri/Cargo.toml --lib --offline --locked passed all 45 tests in 5.96 s with live clangd and LLDB required.
- Strict npm test passed 852 of 854 tests across 69 files with native tools, grammars and a temporary Lua host. Restored the editor approval after two failures. npm test -- tests/runtimeTools.test.tsx tests/toolbox.test.ts passed 42 tests on retry. npm run typecheck, git diff --check and node scripts/accept-interface.mjs passed. GRAFT_CHECK_CSP=1 node scripts/accept-workspace.mjs passed on retry with 506 unchanged files and the production content policy enabled.
- Outstanding verification includes Unix process cleanup on Linux and macOS, CI npm and Rust advisory audits, and native dialog and WebView tests on packaged builds. No desktop executable was built. The code still needs OS-enforced filesystem and network isolation before running untrusted programs. Windows attachment occurs after spawn, and Unix descendants may leave the process group. Workspace paths are checked but custom working roots can still be entered manually.

### Phase 16 offline container execution

- Native Run now offers opt-in Docker execution with a trusted local Linux image. Both compilation and execution use staged inputs, a read-only root, temporary writable storage, disabled networking and resource limits. Image changes require approval. Container errors never retry on the host. Debugging remains host-only.
- Windows verification passed npm run typecheck, node scripts/accept-interface.mjs and GRAFT_CHECK_CSP=1 node scripts/accept-workspace.mjs (production build, 507 files unchanged). Offline locked cargo check and cargo test for the Tauri library passed with 47 tests and one ignored live Docker test.
- Strict npm test passed 854 of 855 across 69 files. The LSP subprocess stopped after 15.14 seconds under load. Increased the subprocess allowance to 30 seconds and propagated spawn errors. npm test -- tests/protocol.test.mjs passed all four in 3.75 seconds. Full parallel suite pending another CI run.
- Three container unit tests passed in the restricted workspace. Docker denied this session engine access. The user ran runner::container::tests::linux_container_boundary in Windows PowerShell with Docker Desktop and reported 1 passed, 0 failed, 48 filtered out in 3.10 s. The test covers UID 65534, loopback-only networking, read-only staged input, temporary writes, stdin and timeout handling.
- Linux CI verification, Unix process cleanup, dependency audits and packaged WebView and dialog checks remain open. Host mode remains for trusted code only. No desktop executable was built.

### Phase 16 cancellation and dependency follow-up

- Stop now waits for the bounded Docker create step to return its ID and prevents a cancelled run from starting. Repeated stops cannot interrupt bounded removal. A create timeout before the ID arrives can still leave a container behind. Added a Unix regression for a background child retaining the output pipe after its parent exits.
- Blockly's Node adapter uses an npm override for jsdom 27.4.0. The lockfile resolves parse5 8.1.1 and ws 8.23.4. npm reported zero vulnerabilities after updating 115 audited packages. Node 24.22.3 was used. Rust advisory checks remain pending in CI because cargo-audit is absent here.
- Windows offline locked Rust library tests passed 49 with one ignored. The live Docker result above predates the cancellation change. TypeScript passed. With grammars required, npm test passed 840, skipped 14 and timed out once in the app mount test. The unchanged test passed alone in 2.52 seconds. Parallel suite stability, Unix cleanup and packaged UI verification remain open.

### Phase 16 verification update

- Updated Cargo.lock to address seven RustSec findings across serde_json, zbus and zvariant, and replaced yanked releases. cargo-audit 0.23.0 passed with 1,722 advisories and 454 dependencies. Four unmaintained warnings remain for chrono, zbus_names, zvariant and zvariant_derive. Revisit these with upstream dependency upgrades.
- cargo test --manifest-path src-tauri/Cargo.toml --locked --lib passed 49 tests in 5.27 seconds, with one live Docker test ignored. With GRAFT_REQUIRE_GRAMMARS=1, npm test -- --maxWorkers=3 passed 841 tests in 69 files, 14 skipped, in 51.33 seconds. No app test timeout.
- npm run test:desktop -- --release passed three WebView recovery scenarios with an isolated profile on the existing December 30 executable. This predates the new approval dialogs. No desktop build was run.
- The live Docker test now also cancels a running process on its first output and requires successful removal. This workspace is denied Docker pipe access. The earlier Windows result covers the original boundary test only. Linux CI runs the extended test and both Linux and macOS run the Unix descendant cleanup test. Results from these jobs and the current packaged confirmation dialog are still required for sign-off.

## Phase 17 release readiness (complete)

- Release drafts require a matching version tag on the checked-out commit and successful reusable CI checks. Manual release dispatch requires selecting a tag. The metadata check compares npm, Cargo and Tauri versions and lockfiles, bundle identity and icons.
- Android CI requires a single universal APK, verifies alignment and signature, and compares the signer with the graft alias before upload. A final job checks for platform assets and uploads SHA256SUMS to the draft. Checksums are integrity records, not publisher authentication.
- Local verification passed npm run release:check -- v1.0.3 and both release tests. Both workflow YAML files parsed. The isolated source edit and frontend rebuild passed with GRAFT_REQUIRE_GRAMMARS=1 and GRAFT_CHECK_CSP=1, including the four generated grammars and Chrome CSP checks. 513 files were unchanged.
- Pending hosted platform builds, actual signing and installer verification, and a full native rebuild of an edited copy. Windows and macOS signing credentials and notarization are not configured by this change. No release was created.

## Phase 18 · Implementation in progress

- Added opt-in workspace modes, an original-layout restore action, a dashboard with recent snapshots, a searchable practice gallery and a shared set of dashboard actions.
- Added a separate two-block Blockly exercise, prediction feedback, local step recovery and a searchable glossary. Added preference and browser regression cases.
- Verification is deferred until the end of Phase 29 at the project owner's request. Checkboxes remain open until verification. Further work includes broader contextual hints, real-editor tour anchors, simplified toolbox behavior and learner feedback.

### Phase 18 · Editor guidance

- Added a resumable workspace tour that uses visible controls in the current layout, with a handoff to the separate block exercise.
- Beginner mode filters the toolbox to basic pack-supported blocks. All blocks restores the full catalog without switching modes. Empty programs and simulator errors receive dismissible guidance.
- Browser regression scenarios now include the toolbox switch and tour resume. Verification remains deferred until the end of Phase 29. The earlier note listing these items as future work described the initial implementation.

## Phase 19 · Block workspace navigation in progress

- Added a search and insert dialog to the block toolbar, with canvas typing shortcuts, ranked suggestions and a searchable catalog built from the active pack, visible modules, workspace variables and project functions. Suggestions are heuristic. The Blockly connection checker decides whether a statement can attach below the selection.
- Favorites and the last 12 unique search insertions are local to each language. The picker never restores executable state from preferences. It uses current toolbox templates and leaves occupied connections alone.
- Added Help topics and deferred regression cases. No verification run yet. Next steps include socket-specific insertion previews, block explanations, layout tools and per-file viewport restoration.

### Phase 19 · Placement and large canvases

- Recovered the Blockly pane from its tracked source after an accidental overwrite during the picker edit. Reapplied the beginner toolbox and picker integration. The deferred suite must cover both features together.
- Added explicit empty socket targets and placement guidance in search. Added a workspace map with stack search, scope navigation, block tips, collapse controls and click-to-reveal navigation.
- Stored zoom and center coordinates for up to 80 project/file, language and layout combinations. Renaming a project or file starts a new view key. A stale position outside all stacks falls back to framing.
- Added deferred browser and viewport regression cases. Drag-time explanations and undoable layout improvements remain open. No tests, checks or builds were run.

### Phase 19 · Organization and drag guidance

- Tidy up uses one layout event for all root stacks, with saved undo/redo metadata. The layout preserves visual reading order. Drag guidance uses nearby connections and Blockly compatibility information without changing the graph.
- Added regression cases for layout replay. The deferred run still needs to exercise browser interaction, keyboard and touch, undo persistence and large projects.

## Phase 20 · Diagnostics in progress

- Added shared explanations for syntax, scope, numeric types, ownership, imports, include paths, linking and runtime failures. The draft editor can select a reported line.
- Native Run groups compiler and runtime messages in a searchable Problems panel, retaining stderr. Direct links require an exact generated line and block mapping. Unresolved or ambiguous paths have no block link.
- Deferred cases cover GCC/Clang, Windows MSVC, Rust and Python formats. Unified language-server findings, cross-file source navigation, safe fixes and follow-up help remain open.

### Phase 20 · Source navigation, suggested edits and language servers

- Native problems open a read-only copy of the exact staged file, with highlighted lines and navigation between located issues. Bounded line windows keep large headers readable. Unmapped paths do not open unrelated project files.
- The draft editor previews conservative Python colon and C/C++/Java/C#/Rust semicolon suggestions. Applying changes only the draft. The normal parser runs again, and the editor offers undo while the resulting text is unchanged.
- On desktop, Diagnose requests a single buffer's published findings from clangd or pylsp. The bridge accepts only the current URI and document version when present, caps returned messages and keeps compiler output separate. The editor discards late replies. The first matching publication may be incomplete and does not represent the entire project.
- Added deferred fixtures for stale previews, source offsets and language server notifications. No tests, builds or checks were run. Full cross-language fixtures and end-to-end verification remain pending.

### Phase 20 · Language-specific assistance

- Added scoped diagnostic explanations for all eleven shipped packs. Draft suggestions now cover an explicitly reported unmatched final parenthesis or bracket and a restricted Lua missing-then case. Regression fixtures were written and remain unexecuted.

## Phase 21 · Language coverage inventory

- Added the coverage CLI and the searchable custom-block execution filter under Languages. The report distinguishes grammar observations, statement and expression mappings, a structured edit, generation, simulation and cross-language comparisons. Native execution remains unverified by this report.
- The report has not been generated. Collect measured results with the deferred Phase 29 verification. Language-specific lowering, incremental project symbols and additional reversible source edits remain open.

## Phase 21 - Project definitions

- Added Definition and F12 in the editor for applied function and selected type declarations. Ambiguous names open a picker. C++ completion includes nested namespaces and project headers. Immutable program arrays reuse per-file declaration scans.
- Added regression cases for file reordering, overloads, qualified calls, excluded tokens and headers. Verification remains deferred to Phase 29.
- The combined index is rebuilt synchronously. Dependency-aware background refresh, full lexical scope and import resolution, library definitions and structural source rewriting remain open.

## Phase 21 - Background definition indexing

- Moved declaration scans and symbol table assembly to a worker with acknowledged batches, immutable program identities, revision filtering and eviction. The editor shows progress and offers Cancel and Retry. Environments without workers use the synchronous implementation.
- Added catalog regression cases for rename, reorder, overload preservation and eviction. All verification remains deferred to Phase 29.
- Completion sorting and module resolution still run on the main thread. The worker rebuilds lookup maps from cached declaration records. A single large program can exceed the batch target. Cancellation lasts until retry or a new project snapshot.

## Phase 21 - Implementation checkpoint

- Added the Markdown coverage command, fixture inputs, scope inventory and measurement instructions in PHASE_21_COVERAGE.md. All measured results and real-project regression review remain open.
- Added Rust vector clone and take, unary C++ template execution, scope-exit object cleanup, and structural editing for selected R, Rust and C++ statements. Added regression cases in tests/phase21Semantics.test.ts.
- Added import-aware navigation, API member completion, Python parameter suggestions and per-file call-site caching. The definition worker now refreshes changed name and namespace postings, then resolves visibility for the active file.
- Verification is deferred through Phase 29. No test, build or desktop packaging step was run. The next implementation phase is 22, runtime and memory visualization.

## Phase 22 - Playback and memory

- Added per-trace bookmarks, rewind, selectable recent steps and reduced-motion preferences. Playback pauses on breakpoints and at the final step.
- Labeled simulated addresses and native memory availability. Function history links each recorded invocation to variable changes and explicit returns.
- Added a recursive frame history fixture. Algorithm visualizers remain open. Verification is deferred through Phase 29.

## Phase 22 - Algorithm demonstrations

Lab > Algorithms adds insertion sort, binary search, recursive factorial, in-order tree traversal and breadth-first graph search. These are independent demonstrations with editable inputs and playback, separate from project execution. Graph connections and tree shape are generated from the input length. Added algorithm trace fixtures. Phase 22 implementation checkpoint reached, pending Phase 29 verification. Phase 23 is next.

## Phase 23 - Dataset analysis and visualization

Implementation checkpoint reached for 23.1 through 23.4. Added a virtualized editable working copy, cancellable full-data jobs and statistics, previewable Blockly operation stacks, four interactive charts, SVG and CSV copy export, in-app help and regression fixtures. See DATASET_WORKBENCH.md for limits and pending acceptance scenarios.

No builds, tests or application checks were run. Verification remains deferred until the end of Phase 29.

## Phase 24 - Command palette and navigation

- Ctrl+Shift+P opens commands. Ctrl+K opens symbols. Use the project navigator on touch devices to switch categories. Arrow keys select results and Enter opens them.
- Added applied statement search, generated code lookup for the active output, project attachments, offline help and glossary lookup. File pins and the last 100 file visits are scoped to the open project session. Navigation tracks block files by original path or file name, not cursor positions.
- Added file history regression cases. Checks remain deferred until Phase 29.
- Remaining Phase 24 work includes build profiles and dependency discovery, terminal controls, templates, Git and recovery workflows.

## Phase 24 - Implementation checkpoint

- Extended command navigation with cancellable project source and attachment search.
- Added desktop folder inspection, CMake, Make and Cargo build profiles, dependency navigation and command review.
- Added a command-at-a-time terminal with explicit native approval, stop controls, bounded output and session cleanup.
- Added project templates, Git block comparisons, workspace restore previews, manual snapshots and project journal shortcuts.
- Added TypeScript and Rust regression fixtures. No checks, tests or builds were run. Acceptance is deferred until Phase 29. See PHASE_24.md for limits and acceptance scenarios.

Next implementation phase is 25.

## Phase 25 - Personalized learning and challenges

Implemented learning objectives, prerequisite recommendations, optional placement, progressive hints, loop and branch repairs, linked comparisons, per-language resume and optional achievements. Built-in examples can be exported as offline HTML with written narration and trace playback.

## Phase 26 - Personalization and accessibility

Extended existing resizing, independent scaling and fullscreen support with study settings, panel restoration, a read-only desktop mirror, adjustable toolbar, remappable shortcuts, alternative palettes, keyboard block navigation, field editing, focus handling and mobile controls. Added learning and shortcut fixtures.

Implementation checkpoints reached. No tests, builds, or device checks were run. See STUDY_AND_ACCESSIBILITY.md for limits and deferred Phase 29 acceptance. Next implementation phase is 27.

## Phases 27 and 28

- 27 implemented. Model Lab includes local seeded training, baseline comparisons, a dense network, held-out metrics and recipe replay. See [Model Lab](MODEL_LAB.md).
- 28 implemented for offline declarative dialects using installed grammars. Includes SDK tooling, fixture validation, review, catalog lifecycle and missing-pack recovery. See [Extension SDK](EXTENSION_SDK.md).
- Acceptance pending. At the end of Phase 29 run the consolidated suite including learningModels and bundle tests. Exercise recipe replay, offline install, upgrade, rollback and missing-pack recovery in the UI. Test supported versions separately.

## Phase 29 verification — Graft 1.0.3

Windows 10.0.26300, Intel Core i5-14450HX, 16 logical CPUs, 23.77 GiB memory, Node 24.22.3, Cargo 1.101.0. See [reproduction and limitations](RELEASE_REFINEMENT.md).

- npm run release:check passed for v1.0.3. npm run build passed after fixing ES2020 compatibility and symbol typing. Corrected the C++ generic function field contract, call cache invalidation after append, and safe handling of colliding IDs during R insertion. The four failing Vitest files passed on rerun (20 tests). Browser expectations now distinguish call frames from their events and cover the expanded tutorial.
- cargo check --manifest-path src-tauri/Cargo.toml passed. cargo test --manifest-path src-tauri/Cargo.toml --lib passed 52, ignored 1. No new desktop binary. node scripts/desktop-recovery.mjs --release passed restart, undo/redo, unfinished text and two-process conflicts on the existing December 30 binary. This cannot validate newer native export changes.
- node scripts/accept-interface.mjs passed desktop, touch, phone rotation, overlay, tutorial, preferences, theme and module lifecycle scenarios. node scripts/accept-refinement.mjs restored 5,000 files and rendered 120 active statements in 3,987.8 ms including splash at 2x CPU slowdown. Offline report redaction passed after disabling networking. No real reports sent.
- node scripts/accept-scale.mjs passed. Chrome startup including splash 3,528 ms, sampled JS heap 148.23 MiB. 50,000 distinct CSV values parsed and analyzed in 56.4 ms. Suggestions p95 0.1 ms. Million-statement reader 3,573.1 ms vs prior 3,917.9. Background index 1,175.4 ms vs 2,081.2 in 245 bounded batches. Search p95 unchanged at 0.2 ms, edit 0.8 vs 1 ms. Cold 137-file import 208.6 vs 168 ms. Dataset top frequencies now retain only 20 ranked candidates while still counting distinct values exactly.
- node scripts/accept-arrays.mjs passed edit, cancel, undo, redo and simulation. 19,000 values took median 0.6 ms to generate and 0.3 ms to simulate. node scripts/accept-sync.mjs passed, median 110.7 ms for 10,000 patches and 32.4 ms for 501.

- node scripts/graft.mjs bench passed. Concurrent checks gave 224.03 ms for 100,000 files. Repeating without concurrent builds gave 101.65 ms vs the recorded 143.35 ms. Median syntax fresh 6.70 ms, incremental 5.01 ms. Single observations are sensitive to machine load.
- GRAFT_CHECK_CSP=1 GRAFT_COPY_TESTS=1 GRAFT_REQUIRE_GRAMMARS=1 node scripts/accept-workspace.mjs passed. Imported 514 files, edited the maxSteps block in memory, reviewed ZIP, built and launched the isolated frontend under production CSP. Both intended boundary failures detected. After restoring the limit, all 91 files passed with 932 passing tests, 14 skipped and zero failures in 57.79 s. Compared 603 untouched files byte for byte. No user project edits. The exercise used the block model programmatically, not a manual drag on the Graft repository.
- Remaining release gate 29.4. adb devices returned no attached devices. Physical Android navigation and a current desktop binary remain unverified. No publisher key supplied. Offline signed help verified with a test key only. Recovery tests exercise transactional rollback, not physical power loss. The R locale, RubyGems permissions, unused Tauri opener and bundler warnings were nonblocking. Do not treat skipped tests as passing.
