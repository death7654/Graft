# Phase 24 · Project tools

## Navigate

Use Ctrl+Shift+P for commands or Ctrl+K for symbols. On touch screens open Navigate project and choose a category. Code searches generated lines in the active output. Source searches the last applied or imported file text and project attachments. It opens the matching file and reports the source line. Unapplied buffers can differ. Block tabs support pinning and up to 100 file visits in this project session. A rename can invalidate a name-based pin.

## Build and terminal

Open File → Build and terminal in the desktop app. Choose a trusted local folder. This reads the disk version independently of the open editor. Save changes first. Selecting a folder reads manifests without launching a compiler, shell or package manager.

- Select a manifest and explore Used by and Depends on. Follow a link to change the center of the graph. Targets and paths come from static parsing of common syntax. Macros, generated sources, package resolution, workspace inheritance and toolchain-specific configuration may need manual commands.
- CMake uses separate Debug and Release build directories. Configure first and then Build. Make receives CONFIG and an optional target. Makefiles decide whether CONFIG changes compiler flags. Cargo offers default builds and discovered binary targets.
- Review the working directory and JSON argument vector. Each execution needs native approval. Commands use your account permissions. Build scripts can access files and the network. No sandbox is implied.
- The terminal starts PowerShell on Windows or /bin/sh on Unix for one command at a time. Standard input is supplied before launch. It is not a persistent PTY. Shell variables, directory changes and interactive prompts do not carry over. Command history is in memory until the folder changes or the panel closes. Avoid entering secrets.
- Stop or close the panel to cancel. A command has a five-minute limit. Captured output is capped at 64 KiB per stream. The final display groups stdout and stderr. Graft uses process groups on Unix and process jobs on Windows. Detached processes can escape process-tree cleanup.
- Scanning is bounded to 20,000 directory entries, 256 KiB per manifest and approximately 1 MB of manifests. Build caches, linked paths and selected dependency directories are skipped. PATH detection reports candidate executables without probing versions.

## Templates, Git and recovery

File → Project templates opens a comparison before creating a separate workspace. Templates include a two-file function example, a dataset exercise and sample-based projects. Local Git → Working diff or Staged diff → Compare visual blocks maps supported source files up to 256 KiB per side. Review the Git text as well. Comments, formatting, unsupported syntax, merge conflicts and commit-wide changes need textual review.

File → Restore points shows the five most recent snapshots. Compare files, block differences and attachment changes before restoring. The outgoing workspace is captured first. Storage quota limits can make a snapshot session-only. Save a project copy for durable backup. Restore changes the editor, not the source folder.

Ctrl+Alt+Z and Ctrl+Alt+Shift+Z replay project operations through the existing journal. Individual Blockly and text edits retain their editor undo stacks.

## Deferred Phase 29 acceptance

Exercise command and source search, session pinning, journal replay, template selection and recovery with pending drafts. Use disposable Git repositories to compare untracked, working, staged and deleted files. In trusted temporary folders, review detected target paths for all three build systems. Confirm declining approval runs nothing, stopping a long command releases its child processes, output is capped, the terminal closes cleanly and Native Run is unaffected. Verify these behaviors on Windows and Unix. Do not package the desktop executable as part of this workflow.
