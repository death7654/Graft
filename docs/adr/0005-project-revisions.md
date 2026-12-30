# 0005. Desktop project revisions

The project directory owns a versioned .graft-revisions JSON file. It records SHA-256 fingerprints of .graft-files and its tracked contents, including project.json. Digests detect changes. They do not authenticate a project. The save journal includes the revision file. Open, save and remove run on blocking workers under the same process-local writer lock.

load_project returns json, revision and an optional conflict message. save_project accepts expectedRevision and returns path and revision. The frontend retains that token only for the open desktop destination. An existing project requires its current token. A different destination must be new. A delayed save response is discarded when another project replaces the current one.

Before changing files the backend checks for a stale token, an altered manifest, missing tracked files and byte changes. Conflicts stop the operation. Save under a new name to keep local changes. Opening a pre-index project reads the current files as its baseline without writing metadata. The next successful save persists it.

A concurrent external writer after verification can still race the commit. This design has no cross-process lock, automatic merge or live filesystem watcher. The first baseline cannot establish whether pre-index contents were previously modified. A project reopened from a draft or arbitrary JSON has no revision token.
