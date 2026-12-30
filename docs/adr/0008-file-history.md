# 0008. Keep a bounded local Blockly history for each file

Save the workspace and both event stacks together in the local IndexedDB draft. Block IDs and coordinates are needed for replay. Reconstructing blocks from the neutral program alone changes the targets of later events. Project exports and Recent snapshots keep their existing formats.

ProgramCommands retains the active file's live Blockly history. On switching files, serialize native create, delete, change and move events and Graft replacement snapshots. Rebind replacement callbacks to the receiving editor. Never serialize a live workspace or event listener. Closing a file drops its record and adjusts later indices. Replacing the project clears the cache.

A matching schema, Blockly version, language, entry flag and decoded program inventory are required before applying cached blocks. Independent definitions may move. Statement order within the main and file threads must match. Invalid or unsupported histories fall back to loading the current program.

History is opportunistic. The live stack is capped at 100 events. Skip records larger than two million UTF-16 code units and evict oldest saved files above six million total. Limits apply to serialized records after encoding. Large snapshots may still incur transient memory and serialization costs. A completed draft write is required for recovery after a restart.

The Blockly stack getters expose mutable arrays in the installed version. Run the native field edit and replacement replay tests when upgrading Blockly. History is per file. There is no global project timeline or cross-window conflict resolution.
