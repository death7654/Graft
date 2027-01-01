# Graft product roadmap · Phases 18–29

Status: proposed. The original 17 phases remain complete. This plan covers 12 new phases with four checkpoints each. Estimates are planning units, not equal amounts of engineering time. Mark a checkpoint complete only when its acceptance evidence is recorded.

## Product goal

A first-time programmer can build and explain a small program, then grow into editing, debugging and shipping a multi-file project without leaving Graft. The same project must work in every experience mode.

| Mode | Starting layout | Guidance | Tools |
|---|---|---|---|
| Beginner | Blocks and visible output | Guided steps, plain-language errors, examples | Small toolbox, visual execution, lessons |
| Intermediate | Split view | Contextual hints, expandable technical details | Full toolbox, challenges, tracing |
| Professional | Code first | Raw diagnostics and on-demand documentation | Project builds, debugger, Git, modules |

Modes set reversible defaults. Preserve custom settings, breakpoints, unsaved code, block positions and project contents. Keep all tools discoverable through search. Existing users retain their layout until they opt in. Offer a preview, skip and reset. Store preferences locally with a version and migration tests.

## Delivery order

| Milestone | Phases | Evidence required |
|---|---|---|
| First independent program | 18–20 | A new learner can create, run, understand and repair a program without assistance. |
| Understand real programs | 21–22 | A multi-file edit survives reopening and the learner can explain the execution trace. |
| Work with projects and data | 23–24 | Import data, inspect it, build a real project and recover an earlier version. |
| Personal learning environment | 25–26 | Resume an offline learning path and use the editor by touch or keyboard. |
| Extend and ship | 27–29 | Reproduce a model experiment, install and remove a pack, and pass the release matrix. |

Deliver in numerical order. Dependencies below identify the interfaces that must be stable before each feature ships. Apply accessibility, performance and recovery checks from the first checkpoint onward.

## 18 · Beginner experience and onboarding

Build on the existing three-step score tutorial, Help dialog, block guide and lessons in src/components/learn. Integrate through src/App.tsx and src/components/layout.

- [ ] 18.1 Add the experience selector, settings migration and a reversible preview. Define shared actions for opening tools, help topics and example files.
- [ ] 18.2 Add a dismissible welcome dashboard with recent projects, resume lesson, new project, open folder and a searchable example gallery. Give each example a difficulty, expected output and learning goal. Add useful empty states to the editor, output and file browser.
- [ ] 18.3 Build a guided tour anchored to actual controls. In a disposable Blockly workspace, require placing a print block, connecting a value, predicting output and running it. Detect real workspace events. Offer keyboard and touch equivalents, skip, replay and resume.
- [ ] 18.4 Connect an offline glossary and contextual hints to the tour. Explain block, variable, loop, condition, function and output. Offer hints after repeated failed attempts, allow dismissal and never interrupt typing.

Acceptance: start from a clean profile on desktop and phone, finish the exercise and return to an existing unsaved project unchanged. Switch all three modes and restart. Record where first-time learners need assistance.

## 19 · Block workspace usability and navigation

Depends on 18.1. Extend src/components/blockly and the existing block guide.

- [ ] 19.1 Add type-to-insert search on the canvas, compatible next-block suggestions, favorites and recent blocks. Respect the active language, scope and socket type.
- [ ] 19.2 Preview valid connections during drag. Explain invalid drops without changing the program. Add hover, focus and long-press explanations with syntax examples.
- [ ] 19.3 Add undoable auto-arrange, collapsible groups, a minimap and file → class → function → scope breadcrumbs. Keep UDF stacks disconnected.
- [ ] 19.4 Persist zoom and pan per file. Restore the selected block in view after switching tabs, changing layout or rotating a phone. Offer Fit and Reset view.

Acceptance: navigate a large project with duplicate function names, insert a compatible block without a mouse, undo layout changes and compare the program structure before and after arrangement.

## 20 · Diagnostics and intelligent assistance

Depends on 18–19. Reuse parser reports, source spans and compiler output.

- [ ] 20.1 Normalize parser, simulator, compiler and language-server findings into file, range, block, severity, cause and optional remedy. Preserve the original message.
- [ ] 20.2 Add plain-language explanations, examples and technical details for common errors across shipped languages. Start with missing names, syntax, types, headers, entry points and runtime errors.
- [ ] 20.3 Add a searchable Problems panel with next/previous navigation and links to the relevant block, code, glossary and lesson. Show when the exact location is unknown.
- [ ] 20.4 Preview safe fixes as diffs. Revalidate on application, reject stale edits, support undo and offer a follow-up hint if the problem persists.

Acceptance: exercise valid and broken fixtures for every pack. Verify that a suggested edit affects only the intended span and that unsupported errors still show raw diagnostics.

## 21 · Language semantics and synchronization

Depends on 20. Extend src/languages, the pack SDK and the existing source review workflow.

Implementation checkpoint reached. Verification and measured coverage remain open until Phase 29. See [Phase 21 coverage](PHASE_21_COVERAGE.md) for scope and limits.

- [ ] 21.1 Publish a coverage matrix for every shipped grammar. Track parse, structured edit, generation, simulation, native execution and translation separately. Prioritize gaps using real projects.
- [ ] 21.2 Expand executable mappings for language-specific constructs, including Rust ownership, C++ templates and RAII, and R assignments. Keep ordinary calls and loops generic. Require golden fixtures for each new mapping.
- [ ] 21.3 Add project-wide symbols, imports, overloads, installed library APIs, definition navigation and scope-aware completion. Update changed files and dependents in background workers with cancellation and visible progress.
- [ ] 21.4 Extend reversible block-to-source edits to structural changes. Preserve comments, whitespace, encoding and untouched files. Preview conflicts and export a separate copy when a safe rewrite cannot be proven.

Acceptance: edit, regenerate, reparse and run representative multi-file fixtures. Compare behavior and byte-level changes. Never silently replace unsupported syntax or connect independent functions.

## 22 · Runtime and memory visualization

Depends on 21. Reuse interpreter traces, variable history, call replay and native debug events.

- [ ] 22.1 Synchronize animated execution with selected blocks and code. Add playback speed, pause, rewind, bookmarks and reduced motion.
- [ ] 22.2 Visualize variables, arrays, references, pointers, stack frames and heap objects. Label simulated values and unavailable native data explicitly.
- [ ] 22.3 Show function calls, arguments, return values and recursion as an interactive call tree. Link each frame to its source and variable changes.
- [ ] 22.4 Build interactive sorting, searching, recursion, tree and graph visualizers with operation counts and complexity explanations.

Acceptance: compare each animation against recorded execution events. Check recursion, aliasing and empty collections. Bound trace memory and disclose truncation.

## 23 · Dataset analysis and visualization

Depends on 19 and 21. Extend src/services/dataset.ts and src/components/code/DatasetView.tsx beyond the existing CSV, TSV and ARFF preview.

Implementation checkpoint reached. Verification is deferred to Phase 29. See [Dataset workbench](DATASET_WORKBENCH.md) for workflow, limits and acceptance scenarios.

- [ ] 23.1 Add virtualized spreadsheet editing, column types, validation, undo and export to a new file. Support quoted values, sparse records and missing data.
- [ ] 23.2 Compute counts, missing values, min/max, mean, median, spread and category frequencies in a cancellable worker. Distinguish preview statistics from full-data calculations.
- [ ] 23.3 Add blocks for selecting, filtering, sorting, grouping, transforming, cleaning and normalizing data. Preview affected rows before applying a change.
- [ ] 23.4 Add interactive bar, line, scatter and histogram charts with labels, accessible tables, filters and export.

Acceptance: compare results with known CSV and dense/sparse ARFF fixtures. Verify that edits beyond the preview survive export, reopening and undo. Test large files without blocking input.

## 24 · Professional IDE and build systems

Depends on 20–21. Extend project search, Native Run, Git and project history.

Implementation checkpoint reached for 24.1 through 24.4. Acceptance remains pending Phase 29. See [Project tools](PHASE_24.md).

- [ ] 24.1 Add Ctrl+Shift+P and a touch-accessible command palette. Search commands, blocks, code, files, symbols and offline documentation. Support pinned editor tabs and navigation history.
- [ ] 24.2 Add a dependency graph and build profiles for CMake, Make and Cargo. Discover targets, include directories, libraries, toolchains and missing dependencies. Preview the exact build command and working directory.
- [ ] 24.3 Add a desktop terminal with explicit trust, stop controls, bounded output and session cleanup. Keep project scripts and downloaded packs from executing automatically.
- [ ] 24.4 Add project templates, visual Git block diffs, a restore-point timeline and consistent project-wide undo/redo. Preview restores and retain the current state for recovery.

Acceptance: build a multi-target C++ fixture with nested headers and a Rust workspace. Handle missing dependencies and cancelled builds. Restore a previous revision without losing an unsaved draft or unrelated files.

## 25 · Personalized learning and challenges

Depends on 18, 20 and 22. Extend the eight lessons per shipped pack, prediction and debugging activities.

Implementation checkpoint reached. Acceptance remains deferred to Phase 29. See [Study and accessibility](STUDY_AND_ACCESSIBILITY.md).

- [ ] 25.1 Define learning objectives, prerequisites and optional placement exercises. Recommend a next lesson from completed work and allow free exploration.
- [ ] 25.2 Add graded predict-the-output and repair challenges with progressive hints, edge cases, explanations and unlimited retries.
- [ ] 25.3 Compare equivalent programs in two languages with linked statements, output and translation limitations.
- [ ] 25.4 Add local progress, optional achievements and a resume dashboard. Export interactive demonstrations with source, narration, trace and replay controls. Exclude private files and credentials by default.

Acceptance: complete a path offline, restart, resume, reset progress and replay an exported demonstration without running untrusted native code.

## 26 · Personalization and accessibility

Depends on 18–19 and 24.

Implementation checkpoint reached. Acceptance remains deferred to Phase 29. See [Study and accessibility](STUDY_AND_ACCESSIBILITY.md).

- [ ] 26.1 Add distraction-free study layouts, resizable panels, desktop pop-out panels, dock restoration and a customizable toolbar.
- [ ] 26.2 Add independent block and text scaling, colorblind-friendly palettes, high contrast, non-color status indicators and optional transitions.
- [ ] 26.3 Add shortcut remapping with conflict detection, keyboard-only block editing, screen-reader labels and predictable focus restoration.
- [ ] 26.4 Refine Android pinch zoom, pan, long press, floating run controls, keyboard insets, rotation and fullscreen behavior. Keep essential actions reachable without gestures.

Acceptance: complete the tutorial and edit a project with keyboard only, screen reader and touch. Check 200% zoom, reduced motion, light/dark themes and physical Android devices with both navigation modes.

## 27 · Machine learning and neural networks

Depends on 22–23.

Implementation checkpoint reached. See [MODEL_LAB](MODEL_LAB.md). Acceptance checks deferred to the end of Phase 29.

- [ ] 27.1 Add feature and target selection, seeded train/test splitting and reusable preprocessing fitted only on training data.
- [ ] 27.2 Add pipeline blocks for fitting, predicting and evaluating simple baseline models. Report runtime and dependency requirements before execution.
- [ ] 27.3 Visualize neural network layers, tensor dimensions, activations and training history. Connect compatible ActFunction and NueralNetwork examples.
- [ ] 27.4 Add confusion matrices, accuracy, precision, recall and regression metrics with explanations, model comparisons and reproducible experiment export.

Acceptance: reproduce a seeded experiment, detect leakage and shape mismatches, handle missing values and compare metrics with a known reference. Keep datasets local by default.

## 28 · Language extension SDK and marketplace

Depends on 21 and 24.

Implementation checkpoint reached. See [EXTENSION_SDK](EXTENSION_SDK.md). Acceptance checks deferred to the end of Phase 29.

- [ ] 28.1 Package grammar bindings, manifests, block contracts, generators, diagnostics, docs and fixtures into a versioned SDK with a starter pack and validation CLI.
- [ ] 28.2 Support local installation, upgrades, migration, disable, removal and rollback without rebuilding Graft. Preserve projects when packs are missing.
- [ ] 28.3 Add an extension catalog with search, compatibility, permissions, publisher information and integrity verification. Separate declarative content from executable capabilities.
- [ ] 28.4 Add author documentation, review and reporting workflows, offline bundles and compatibility testing against supported application versions.

Acceptance: install an independently authored language, edit and run its supported example, upgrade it and roll back. Reject corrupted or incompatible packages without damaging other modules.

## 29 · Performance, recovery and production refinement

Depends on all preceding phases.

Implementation and automated verification recorded in [Phase 29 evidence](ROADMAP_STATUS.md). Full release sign-off awaits device and current desktop verification.

- [x] 29.1 Benchmark startup, memory, large-workspace rendering, background indexing, autocomplete and dataset operations against recorded baselines. Add progress, cancellation and bounded caches where measurements show stalls.
- [x] 29.2 Stress-test crash recovery, concurrent windows, autosave failures, interrupted exports and migrations. Offer a recovery preview and preserve the last readable copy.
- [x] 29.3 Add opt-in feedback, bug reports with redacted previews, offline documentation updates and signed update notifications. Require consent before sending reports or installing software.
- [ ] 29.4 Run the complete regression and release matrix. Reopen Graft inside Graft, edit a source file visually, rebuild an isolated copy, launch it and compare tests and untouched files.

Acceptance: record hardware, OS, versions, timings, memory and pass/fail evidence. Exercise desktop, browser and Android, including offline and low-resource scenarios. Document unresolved limits before release.

## Checkpoint workflow

1. Record the current behavior and a reproducible example. Identify existing functionality to reuse.
2. Implement the smallest complete user workflow, including cancellation, failure recovery and keyboard or touch alternatives.
3. Add regression fixtures during implementation. Run consolidated checks at the end of each phase, with targeted reruns for failures. Leave desktop executable builds to the project owner.
4. Record commands, results, skipped platforms and outstanding limitations in ROADMAP_STATUS.md. Update the corresponding checkbox only after verification.

## First checkpoint

Start with 18.1. Inventory the current layout preferences, draft restoration, mobile navigation and shortcut handlers. Add a versioned experience preference and an action registry shared by onboarding, Help and the future command palette. Verify that switching modes never changes a project snapshot and that an existing profile opens exactly as before.
