# Offline extension SDK 1

From the repository root, generate a teaching dialect, edit the JSON, then seal and validate it.

    node scripts/graft.mjs bundle starter study.json
    node scripts/graft.mjs bundle seal study.json release.json
    node scripts/graft.mjs bundle verify release.json

Use a unique lowercase ID beginning with a letter, followed by letters, numbers or underscores. Match pack.id to id and pack.version to release. Give the dialect a distinct file extension. Include publisher, learner documentation and an inclusive minimum and maximum app version in numeric major.minor.patch format.

Choose a built-in base. Copy its exact manifest and retain a matching syntax grammar. Customize declarative generator templates and blocks in pack. SDK 1 reuses installed grammar and diagnostic implementations. Adding a new grammar engine requires a Graft release. Leave permissions as ["declarative"]. Omit project scaffolds, scripts, executable hooks and native commands.

Provide 1 to 24 fixtures, each with source up to 32768 characters and expected statement kinds in traversal order. Use the block ID for custom statements. The validator checks required structure and compares the sequence before and after code generation. Include negative cases in your own tests. Matching statement kinds alone cannot prove semantic equivalence.

Run verify with each supported Graft checkout before widening the compatibility range. Try the example in a disposable project. Increase release and pack.version together for upgrades. Older supported pack schemas are migrated during validation. Keep the old bundle for recovery.

## Review and recovery

Open the catalog under Languages. Review the publisher, permissions, compatibility, warnings and examples before installation. Compare the digest with one obtained independently from the author. SHA-256 covers compact JSON with sha256 set to an empty string in original key order. Reseal after edits or key reordering. Anyone can recompute a digest, so a publisher name is a claim, not authenticated identity.

Export the local review report to share findings after checking notes for private details. No online publication is required. Disable an extension to temporarily remove it from use. Re-enable it or roll back to the retained previous release if an upgrade causes trouble. Export a backup before removal. When opening a project with a missing dialect, restore that ID before editing. Preserve the original project and any recovery draft.
