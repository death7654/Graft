# 0007. Local recovery for unapplied code

The workspace's existing IndexedDB transaction stores a list of editor buffers alongside current metadata, files and attachments. Each buffer has a file index, language ID, text and last edit caret. Older records without editors open with an empty list. Renaming a file keeps its index. Deleting a file removes its buffers and shifts later indices. Workspace replacement starts a new collection, while Recent can explicitly restore an earlier collection.

The draft store notifies the checkpoint scheduler on edits. Only the count is observed by the application shell. A timer starts with the first change and subsequent keystrokes do not restart it. Page hide and document visibility changes also request a checkpoint. Browser shutdown can interrupt an asynchronous write. The recovery boundary is the last committed transaction.

Drafts remain local and count as unsaved. A desktop save or ZIP export uses the applied program. A restored buffer must be explicitly applied, reverted or saved as independent source. Parser errors and rejected conversions leave the buffer available. This does not cover the separate plain text attachment editor or synchronize simultaneous windows.
