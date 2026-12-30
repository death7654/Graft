# 0001. Keep source provenance alongside the typed statement tree

The editor uses UTF-16 offsets. Files and structural reports use UTF-8 bytes. Mixing these units can target the wrong text after non-ASCII identifiers or comments.

Retain the original string as the authority for trivia. During parsing, copy the concrete syntax hierarchy into preorder records with parent indices and half-open spans in both coordinate systems. Never keep WebAssembly handles after tree disposal. Compiler-only adapters without concrete syntax report that limitation. Missing ranges cannot be used for editing.

Version 1 stores language, path and source. Rebuild derived indexes on restore, including when reading legacy path/text records. Reject unknown versions. A block occurrence links the existing typed Stmt to a deterministic source identity. Structural symbol IDs remain owned by presence.ts. The editor worker sends diagnostics and parsed statements only. No Tauri command changes.

An unchanged statement tree returns the original source. Edited documents pass through token verification and reparse. Unsupported statements and their trivia remain in the source. This decision covers valid UTF-8 text. Encoding detection and raw file transport remain open.

Next decisions cover typed language extensions, transactional workspace history, and the command and plugin API. Gate each decision on integrated tests.
