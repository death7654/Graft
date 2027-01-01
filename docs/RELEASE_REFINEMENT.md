# Production refinement

## Recovery

Open File > Window drafts. Preview the current or previous revision before switching windows. Export recovery copy writes the selected JSON without replacing the live draft. The previous revision is a single inverse delta, stored with the current IndexedDB transaction. It keeps changed and removed rows, editor data and project metadata. It omits undo journals. It depends on the current database and cannot recover a deleted database. A conflicting writer gets a separate window slot.

Tauri text export stages bytes in the destination directory, syncs the file and publishes without overwriting existing files. If the process stops before publication, an incomplete temporary file can remain. The browser handles downloads independently.

## Support and offline help

Open Help > Feedback and updates, or Getting started on mobile. Reports contain the chosen category, app version and user-entered text. Check the redacted preview. Export saves a local file only. Share it through a trusted channel after review. Never include credentials or private source.

Release maintainers can configure VITE_GRAFT_RELEASE_JWK with their public P-256 verification JWK at frontend build time. Never put signing keys in the build or the notice. Distribute the notice JSON through a trusted channel with two string fields.

- payload is the exact JSON string containing version (numeric major.minor.patch), notes and docs (nonempty plain text).
- signature is standard base64 of the 64-byte P1363 ECDSA P-256 signature over the UTF-8 payload using SHA-256.

Importing verifies the notice, rejects downgrades relative to the saved notice, and replaces the offline help supplement. Opening the panel verifies it again. No configured key means verification is unavailable. There is no unattended download, report delivery or installer.

## Reproduction

Run npm test, npm run build, npm run release:check, cargo check --manifest-path src-tauri/Cargo.toml and cargo test --manifest-path src-tauri/Cargo.toml --lib. Run the following scripts with Chrome installed. Use the same machine and splash setting to compare timings. The startup measurements include the configured splash hold.

    node scripts/graft.mjs bench
    node scripts/accept-scale.mjs
    node scripts/accept-arrays.mjs
    node scripts/accept-sync.mjs
    node scripts/accept-interface.mjs
    node scripts/accept-refinement.mjs

The refinement script uses the existing frontend build, a disposable browser profile and a local IndexedDB fixture. It throttles CPU by 2x and disables network access after startup. Heap figures are browser estimates, not process peaks.

For the isolated edit, provision all four optional grammars and set GRAFT_REQUIRE_GRAMMARS, GRAFT_CHECK_CSP and GRAFT_COPY_TESTS to 1. Run node scripts/accept-workspace.mjs. It imports the working tree, changes a numeric block in memory, reviews and exports it, and builds a disposable copy. Raising the undo bound intentionally breaks two tests. Both must detect the mutation. The suite then runs with the original source restored in the copy. The script compares bytes before cleanup. Do not edit the tree during that run.

Use node scripts/desktop-recovery.mjs --release with an existing Windows release. Record its age. Physical Android checks still require a connected device and both navigation modes.
