# Project undo and redo

The File menu operates on project actions. Blockly controls continue to replay individual workspace events. Keeping the two timelines separate allows a project rename to be undone without replacing the current blocks.

ProjectHistory retains at most 50 reversible actions for this session. Each operation records an inverse. Replaying an operation derives a fresh inverse from current state. For example, undoing file creation captures the file at removal time, including work added since creation. Redo can then restore that work. Repeated changes to the same name or library input within 750 ms form one action.

Adding or deleting a block file changes indices. The transition reindexes local editor buffers and serialized Blockly histories together, retains attachment buffers independently and restores the active tab. Metadata edits avoid serializing Blockly. Project replacement clears the journal. Creating a main through file commands retires superseded target selection actions so later project undo does not replay those choices.

The live journal is checkpointed into the same IndexedDB transaction as files and editor buffers. Recovery compares the project name, linking mode, ordered file names, libraries and entry flags. The journal excludes active tab selection and block content from this comparison because users can edit those independently. Validate each stack from its next action backwards, adjusting the file count for each simulated insertion and removal. Discard a malformed or incompatible record without discarding the current files.

Only contiguous recent actions fit into the persistence budget of four million UTF-16 code units, including the layout key. Undo gets priority over redo. Deleted file contents can remain in local storage while their undo step is retained. This data stays out of project exports. A quota failure retries the draft without either journal and displays a warning if the smaller save succeeds. The 50-action bound limits action count rather than total bytes. Removed files can retain substantial memory. Disk saves, root selection, whole-project replacement, pack installation and global preferences are outside this journal.

## Mixed file operations

Imports, adding attachments, converting an attachment and choosing a language use a single reversible action. Each action describes the contiguous range of block files and text attachments to exchange. Replay captures the current contents of removed ranges, including their draft buffers and serialized Blockly histories. Draft indices outside each range shift by the difference in range sizes. The project layout key includes ordered attachment paths and the language. Older records without those fields can only restore the earlier action kinds.

Switches across language families store explicit main flags for the retained files. They do not replace code on replay. The target pack must be available before replay can proceed. Language installation and removal are separate operations. Opening a different project clears the current journal or restores the journal belonging to its window draft.

## Function renames

A project rename targets the defining file index, the definition block ID and its expected name. The call browser's traversal number is only valid within its current view. Apply, undo and redo resolve the current call graph, including nested expression calls and recursion. Matching callers added after a rename also follow the function on replay. An absent or renamed target, a conflicting name, or an opaque custom block can prevent replay. A rejected edit leaves both history stacks intact.

Before publishing any files, the editor stages each changed program in a temporary Blockly workspace. All changed files must round-trip without statement or entry marker loss. The inverse retains the affected files' prior Blockly histories for conditional recovery on undo. The journal may omit those optional snapshots to keep the rename within its persistence budget.

This action changes the block programs only. Original source, applied-source provenance, local code drafts, text attachments and external libraries remain unchanged. Source export still requires a separate review.

## Source attachment edits

Plain text changes and explicit region saves use a path- and content-checked project action. Consecutive typing within 750 ms in the same file shares an undo step. Explicit applies remain separate. Replay refuses a changed source or a pending region draft on the target. Keep the active editor mounted during typing. Discard stale region selection offsets after replay. The journal stores full text pairs, so large attachments may exceed the existing recovery budget.
