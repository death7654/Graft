# 0004. Source bytes and reversible project saves

File and folder selection decode bytes strictly. UTF-8 is the default. A leading byte-order mark selects utf8-bom, utf16le or utf16be and is removed once before parsing. The optional encoding travels with original and text-only files. Preserve all remaining Unicode and line separators. Reject invalid sequences, embedded NUL and UTF-32 before replacing the project.

The ZIP writer receives encoded bytes for marked originals. The Tauri save_project command keeps its existing pairs of paths and text. An optional encodings map supplies the format for source copies under sources/. The save_text command accepts an optional encoding for reviewed copies. Generated outputs and project metadata remain UTF-8.

The desktop writer records changed file contents in temporary sibling files before replacement. It saves the previous snapshot, outputs, file list and project.json under a single writer lock. On a reported failure it restores the changes in reverse order and removes newly created empty directories. Cleanup failures surface to the caller. Unchanged bytes require no replacement.

This journal handles returned errors. It does not provide crash recovery, isolation from external file writers or atomic visibility to readers. An interrupted process can leave recovery files. The encoding guarantee is for unchanged imported text and reviewed token patches. Browser textareas can normalize line separators during manual edits.
