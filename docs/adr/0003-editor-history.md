# 0003. Source identity and editor history

Source records v2 retain the exact editor string, language, normalized path and an ordered list of statement ordinals. Restore recomputes spans and rejects duplicate or invalid ordinals. Legacy and v1 records are reindexed. A count mismatch rebuilds the index using the current grammar.

Within one worker session the last successful index anchors unchanged statements by path, language, kind, name and a bounded first-line label. Match unchanged sites before reusing unmatched ordinals for edits. Identical labels use occurrence order. This cannot disambiguate arbitrary moves of identical statements.

Apply records one native Blockly event after verification. Undo exchanges its saved workspace with the live workspace and restores the corresponding entry flag and applied source snapshot. Ordinary Blockly events retain their order. A new edit invalidates redo. Replacing a file, language, pack or entire workspace clears incompatible history. Events are local to one live workspace and capped at 100 entries. Project serialization retains the last applied source, not the undo stack.

The last applied text is an optional draft recovery point. It does not overwrite original imported files. Textarea newline normalization and file encoding remain separate transport concerns.
