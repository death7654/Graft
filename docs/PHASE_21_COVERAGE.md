# Phase 21 language coverage

This is the scope of the coverage run. Results are pending the consolidated Phase 29 verification. Each row uses the shipped grammar, the pack certification examples and the structural and feature fixtures. Grammar coverage does not imply executable coverage.

| Language | Additional focus | Parse | Edit | Generate | Simulate | Native | Translate |
| --- | --- | --- | --- | --- | --- | --- | --- |
| C | Header paths and declaration APIs | Pending | Pending | Pending | Pending | Unverified | Pending |
| C++ | Templates, namespace ownership, scope exit | Pending | Pending | Pending | Pending | Unverified | Pending |
| C# | Member and type declarations | Pending | Pending | Pending | Pending | Unverified | Pending |
| Java | Member and type declarations | Pending | Pending | Pending | Pending | Unverified | Pending |
| JavaScript | Relative named imports and aliases | Pending | Pending | Pending | Pending | Unverified | Pending |
| Lua | Table and iterator fixtures | Pending | Pending | Pending | Pending | Unverified | Pending |
| Python | Named imports, parameters and library aliases | Pending | Pending | Pending | Pending | Unverified | Pending |
| R | Rightward assignments and source preservation | Pending | Pending | Pending | Pending | Unverified | Pending |
| Ruby | Pack-specific iteration fixtures | Pending | Pending | Pending | Pending | Unverified | Pending |
| Rust | Vector copy, transfer and moved bindings | Pending | Pending | Pending | Pending | Unverified | Pending |
| TypeScript | Relative named imports and aliases | Pending | Pending | Pending | Pending | Unverified | Pending |

## Measuring the matrix

During Phase 29, run **node scripts/graft.mjs matrix** for Markdown and **node scripts/graft.mjs coverage** for detailed JSON. Append a pack ID to restrict either command. The matrix reports fixture success counts. Inspect the JSON for mapping gaps, unobserved custom blocks and translation failures. Generation compares regenerated source. Simulation compares expected output after round-trip. These measurements share a pipeline, so an early parser failure can affect later columns.

Neither command launches native applications. Record native results separately with compiler versions and the project used. Prioritize real-project failures in this order.

1. Lost source, wrong entry points or changed behavior after saving and reopening.
2. Wrong symbol targets or missing headers in multi-file builds.
3. Differences between native output and simulator output for supported constructs.
4. Unsupported idioms, incomplete tooltips and unobserved mappings.

## Execution boundaries

- Rust vector clone performs a bounded recursive copy. Taking a vector transfers its contents and leaves an empty vector. These mappings cover mutable local declarations with a named source. Native Rust remains authoritative for borrowing, lifetimes and trait constraints.
- C++ supports a single typename parameter shared by the result and one argument, with an inferred scalar call. Use native compilation for specialization, constraints and complex overload resolution. Modeled automatic objects are destroyed in reverse order on scope exit. This is not a simulation of the C++ ABI or exception unwinding.
- R keeps assignment direction in source. The structural editor only admits selected statement forms and requires the patched source to reproduce the edited program. Review generated copies when the original cannot be changed safely.

## Navigation and indexing

F12 or Definition resolves applied declarations. Local definitions take priority. Named imports support simple single-line Python imports and relative JavaScript and TypeScript imports in the first 128 KiB of source. The picker keeps ambiguous targets separate. Package discovery supplies names. Member completion needs declaration data from API blocks or an available language server.

The worker batches changed immutable programs, removes obsolete declarations and refreshes affected name and namespace lists. The editor still receives a snapshot of the lookup maps. Module graph resolution, completion sorting and a no-worker fallback use the main thread. One very large file can exceed the batch target. A new project snapshot resumes a cancelled scan.
