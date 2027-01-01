# Graft

Graft is a local visual programming editor built with Tauri, React, Blockly and Tree-sitter. Edit blocks, compare generated code, explore a folder of related programs and step through the shared simulator. Language coverage varies by construct.

## Development

Use Node 24, npm and a recent stable Rust toolchain. Desktop builds also need the platform prerequisites for Tauri 2.

~~~sh
npm ci
npm run grammars
npm run dev
npm run tauri -- dev
~~~

Run the grammar installer before building or starting the app on a fresh checkout. It downloads pinned parser packages and validates the four additional WASM binaries. For an offline setup, see the [grammar guide](docs/LANGUAGE_PACKS.md). Check the actual parser in the Languages panel or run `node scripts/graft.mjs languages`.

Choose the browser or desktop command. Native execution needs the desktop app and an installed toolchain. For Java source runs use JDK 17 or later. The C# preset targets the .NET 10 file-based runner.

## Try a conversion

Open `examples/countdown.py` and switch between Blocks, Split and Code. Use Scratch to export the open block program. The green flag clears the Output list and runs the script. Extracting a green-flag script adds a new file. The original archive stays unchanged.

The Scratch bridge handles numeric assignments and changes, arithmetic, comparisons, Boolean conditions, branching, repeat and while loops, constant integer ranges and printed output. Speech maps to print. Initialise variables in the script. Scratch may coerce numbers and strings differently. Avoid fractional repetition counts and relying on integer division across languages.

The Scratch dialog lists event scripts by sprite and trigger. Extraction copies one script body to blocks. Event timing, concurrent scripts, saved variables, costumes and sounds are not simulated. **Download merged copy** adds a separate stage script to the archive, preserving the original targets and assets. New variables and output lists have separate IDs. Running the green flag may activate other scripts too. The CLI requires a single green-flag script when reading an archive. Archives and expanded content are limited to 128 MiB each, with up to 4096 flat entries. The project JSON is limited to 8 MiB and individual assets to 64 MiB. Unsupported statements in the selected script produce errors. The exporter creates a stage with a list monitor. It cannot recreate an arbitrary Scratch game.

## Editor

- Open **Learn → Lessons** to change an example's input, compare generated code and predict its output. A correct answer saves progress by language on this device. Showing a solution opens replay without awarding credit. In the repair exercise, choose a loop comparison that works for three different inputs.
- Select a value or function call to jump to its recorded step. **Add practice file** copies the example into a new project file. **Learn → My program** returns to your own program's walkthrough. **Variables** shows the same history controls for the workspace trace.

- **View → Appearance** selects a palette or follows the system. Adjust the accent tint, font, code size, block scale, motion and navigation density. Import or export the appearance settings as JSON. Layout settings stay on this device.
- **Ctrl+Shift+F** toggles focus mode on desktop. Drag the side or split divider, or focus it and use arrow keys. Home and End move to the limits. Enter or double-click restores the default size. **View → Reset layout** restores the split view, sidebar width, output panel and navigation density.
- **Arrow Down** or **Arrow Up** opens a focused desktop menu. Left and Right switch menus. Escape closes the menu and restores focus. Run `node scripts/accept-interface.mjs` with Chrome installed for a browser accessibility and layout smoke test.

- **Ctrl+K** searches block files, symbols, reachable imports and menu commands. Start a symbol search with `=` for an exact name. Results show lexical occurrences, including names shared across scopes. The Calls tab follows function definitions and callers, reports ambiguous names and argument counts, and can rename unambiguous functions in structured block files. Save a copy before refactoring. The tool rejects custom blocks and conflicts that could hide references. Original source snapshots, external code and library references stay unchanged.
- **F5** plays or pauses a simulator trace. **F10** advances one step. **Shift+F5** resets. Use the execution panel to step over nested frames, watch variables, predict a value or inspect frequently visited blocks. The editor records at most 400 steps.
- **Apply to blocks** parses an editor draft. **Save as source** keeps the text separately, including comments or unfinished syntax. Drafts over 500,000 characters use the source path.
- **Review original source edits** previews token changes and compares block explanations. The editor can export a copy when changes to numbers, simple names and double-quoted strings can be located and the patched text parses back to the edited blocks. Unsupported changes fail without overwriting the original.
- **Export project ZIP** includes the Graft project JSON, generated outputs and retained source files under `sources/`. Original files and generated blocks are separate. Keep an independent copy of your repository. Binary assets, hidden paths and build folders are outside source import.
- Folder imports of eight or more files or individual sources of at least 32,000 characters use a background worker when available. Its cache holds at most 5000 parsed inputs and two million source characters. The worker expires after one idle minute. Conversion can fall back to processing batches on the UI thread.
- **Export previous desktop save** recovers the previous saved project JSON from the Projects panel. Desktop saves check tracked paths, replace individual files and commit the current project JSON last. This is not an atomic transaction across the entire folder. Keep repository backups.
- **Native Run** uses the selected project entry or imported source. Review every file and the command first. The native confirmation displays the resolved tool, entry, file count and a bounded argument preview before each run. Commands, dependencies and build scripts run with your account permissions. Temporary directories, timeouts and one-run approval do not isolate the filesystem or network. Windows processes join a job after spawn with a 2 GiB aggregate memory ceiling and cleanup on job closure. Processes created before attachment may escape that cleanup. Unix hosts use separate process groups for the runner, debugger, language server and Git. Descendants that create a new session can outlive their group.
- Native Run accepts one request at a time. Use an absolute executable path or a tool name on an absolute PATH entry (Windows uses .exe). The staging limits are 8,192 files, 128 MiB of source, 1 MiB of stdin and 2,048 arguments totaling up to 128 KiB. These limits apply to native execution only.

## Command line

Run these commands from the checkout after installing development dependencies. Output paths must be new. Without an output path, text results go to standard output. Scratch export always requires a destination.

~~~sh
npm run graft -- languages
npm run graft -- certify
npm run graft -- certify rust
npm run graft -- validate examples/language-packs/lua.json
npm run graft -- analyze examples/countdown.py
npm run graft -- analyze examples
npm run graft -- diff src-tauri/src/workspace.rs HEAD
npm run graft -- convert examples/countdown.py blocks countdown.json
npm run graft -- convert examples/countdown.py scratch countdown.sb3
npm run graft -- convert countdown.sb3 java Countdown.java
npm run graft -- convert examples/countdown.py javascript countdown.js
~~~

Folder analysis groups calls by language, skips hidden paths, symbolic links and common build directories, and reports skipped or unreadable supported files. Files larger than 500,000 bytes are excluded from CLI folder analysis. The diff command compares a local revision with a working-tree file by matching block explanations in order. It is a structural summary and can omit formatting, comments or other distinctions. Use Git for the exact diff. Conversion reads one source file or Scratch archive at a time. It checks generated text with the target reader. This cannot establish behavioural equivalence or replace a compiler. Inspect the result and compare outputs before relying on translations.

## Language modules

Run `npm run grammars` first. The `certify` command checks built-in keyword highlighting, grammar bindings, structural fixtures, thread isolation, malformed input and three simulator round trips per pack. It returns JSON and exits with an error for missing required coverage. Use `node scripts/graft.mjs certify` for JSON without the npm banner. Inspect `fixtures[].lowered` for generic code and wrapper blocks. The report groups registered definitions by simulator metadata. Some specialized interpreter paths have no such metadata and appear under `unclassified`. Native execution is tested separately in `tests/e2e.test.ts`.

Python, C, C++, JavaScript, Lua and Rust use Tree-sitter. TypeScript uses compiler syntax diagnostics. R, Ruby, Java and C# use Tree-sitter after grammar installation. Without their WASM files, R uses an offline expression and statement parser while Ruby, Java and C# fall back to structural checks. These last five languages use templates for structured conversion. Syntax-checked files outside the templates can be preserved as native source blocks. They require the original language runtime and are skipped by the simulator. Run `node scripts/graft.mjs syntax examples/countdown.py` to check syntax independently of conversion. Available grammar support does not guarantee native simulation or structured blocks for every construct. See [language packs](docs/LANGUAGE_PACKS.md) for the extension API.

## Verification

~~~sh
npm test
npm run build
cargo test --locked --manifest-path src-tauri/Cargo.toml
~~~

The native output matrix detects installed tools. Set `GRAFT_JAVA` to a Java executable if the default launcher is unavailable. Some language and runtime combinations have no native test adapter. CI runs frontend checks across Windows, macOS and Linux and Rust tests on Windows.

## Working with an unfamiliar language

Choose **File → Add any UTF-8 source file** to add a file with any extension, up to 8 MiB. Binary data and malformed UTF-8 are rejected. This explicit import preserves the UTF-8 byte-order mark and line endings. Folder import uses a separate extension filter and skips hidden and generated directories.

Source blocks are editable sections of text. Their headings use leading words, blank lines and an 80-line size limit. They can split a construct or mistake a comment for a declaration. Use **Customize blocks** to map a leading word to a label for this extension on this device. Each page shows up to 30 blocks. Expand a block and choose **Edit block** to change it. Apply saves into the project copy. Plain text edits update that copy immediately. Export the project to keep the source under sources/.

Install a matching pack and choose **Try language pack** to convert the current text to executable blocks. Conversion uses the existing 500,000-character ceiling. It keeps the source snapshot, and code generated from blocks can differ from that snapshot. Inspect native-only operations before running. Source blocks alone do not define runtime semantics.

In Languages, **Design a custom block** creates statement, value or container templates. For example, point({x}, {y}) gives a block two inputs. Review and apply the resulting pack to add it under My blocks. The generated call requires a matching native implementation. For compatible templates, choose a simulator behavior and optionally add a prediction exercise.

Open **Learn > Block guide** or **Lab > Block guide** to search the current language's blocks. Predict the example output, check individual lines, reveal a hint or trace, then add a separate practice file to experiment in split view.

## Learning Lab

Open Lab with **Ctrl+Shift+L** (Command+Shift+L on macOS). Follow imports and callers in Architecture, compare generated languages by block, or pin a recorded step in Replay to inspect memory changes. Experiments varies a numeric assignment in a copy of the program. Elapsed time includes recording snapshots. Treat truncated trials as lower bounds. Ctrl+K accepts partial command names in order.

**Check blocks** shows inferred assignment types and possible mistakes in the selected file. Select a finding to jump to its block. **Predict output** uses recorded print operations, the expression and the preceding memory snapshot. Enter an answer, then inspect the corresponding simulator step. These exercises reflect the recorded simulation and may differ from a native run.

## Developer tools

Use Node 24 from the repository root.

~~~sh
node scripts/graft.mjs index examples graft.sqlite
node scripts/graft.mjs find graft.sqlite count
node scripts/graft.mjs bench
node scripts/graft.mjs outline examples/countdown.py
node scripts/graft.mjs api stats.hpp stats.json
node scripts/graft.mjs diff examples/countdown.py HEAD review.html
~~~

The optional SQLite index contains paths, hashes, complexity estimates and lexical symbols. Keep it private and outside version control. Repeat index to scan again. Every candidate is read and hashed, while unchanged files skip parsing. A transaction removes stale entries after a successful scan. Hidden entries, symlinks, common build folders and files over 500,000 bytes are excluded. Delete the database to rebuild from scratch. The desktop editor uses its own in-memory indexes.

The benchmark measures 10,000 generated two-line Python inputs and 100,000 exact in-memory key lookups. It also measures median syntax-tree creation over 15 edits in the middle of a 3,000-line Python file with and without reuse. This second measurement excludes diagnostics and block conversion. A separate workload builds the project symbol index for 100,000 synthetic one-assignment programs already in memory. It verifies 10,000 exact lookups and records their 95th percentile. CI logs timings. This workload excludes disk, SQLite, rendering and startup. The Git report requires a tracked file in the chosen revision and a fresh output path. It compares explanations and may omit formatting and source-only changes.

API discovery reads Python definitions, simple C/C++ header prototypes, explicit CommonJS exports and simple TypeScript function declarations. Check generated signatures and supply the library separately. Discovery never installs packages or runs module initialization.

### Editor connections

Configure a client to spawn Node with the absolute path to scripts/graft.mjs and one argument, lsp or dap. Use standard input and output directly so package manager logs cannot corrupt protocol frames.

- LSP uses full document sync. The editor and language server each retain one prior syntax tree per active draft or open document for Python, JavaScript, C, C++, Rust and Lua. Changes are computed from the common prefix and suffix. Diagnostics and block conversion still process the document. In the editor, drafts of 12,000 characters or more wait 160 ms after the most recent edit before validation. Apply stays disabled until the current draft passes.
- The language server receives full source text. It publishes parser errors and portable checks, offers assignment type hover and completion, and indexes lexical definitions and references in open documents. Workspace symbol search returns up to 200 declarations. Locations are estimated from statement lines. Identical names in unrelated scopes can match.
- DAP launch accepts an absolute program path, optional inputs (strings) and stopOnEntry (default true). It records up to 400 simulator steps for one file. Inspect the current frame, step forward or back, and continue to a recorded line breakpoint. The trace cannot rewind external effects or debug native processes. Use trusted programs only. A trace limit does not bound memory allocated by a single expression.

### Measuring growth

Open Lab > Experiments, choose a numeric assignment used as a bound and run five trials. Each size doubles. Pin a complete baseline before editing, then use the same variable name, language, standard input and starting size. Compare steps and check the program output independently. Pinning lasts within the current project session. Click a frequent block or the peak memory step to replay the current workspace trace.

The curve compares simulated steps with a calibrated static model. The first two complete sizes set its scale and offset. The rest measure prediction error. Median timings include snapshots. Peak slots are simulator units. Native runtime, allocator overhead, termination and average-case input distributions require separate analysis.

### Comparing translations

Lab > Compare languages treats the left pack as the source and the right pack as the target. Select a finding repeatedly to visit affected statements. The review checks a subset of runtime differences, including signed remainder, collection policies, external calls and unavailable blocks. A clean review cannot guarantee equivalent behavior. Test the generated program with representative inputs and boundary cases before using it.

### Local Git on desktop

Install Git on PATH. From Projects > Local Git choose the root of a trusted working tree. This selection is independent of the editor folder. Git may execute configured hooks or filters. Save editor changes first if you want them included. Refresh after using another editor or Git client.

Review a working diff to stage a file, or a staged diff to unstage it. Review staged shows the whole index, including files staged outside Graft. A commit requires a message and a separate confirmation. Renames appear as a deletion and an addition. For conflicts, inspect base, ours, theirs and the working file. Edit the file externally, refresh, then review and stage the resolution. During a rebase, Git's ours and theirs roles may be reversed from what you expect.

Git actions are local. Use an external client for remotes, branch changes, submodules, binary or large changes, unusual path encodings, and continuing a rebase. Each Git output stream and working file preview is limited to 2 MiB. Reviews are rechecked immediately before applying. Avoid concurrent Git writes and refresh after a timeout.

### Offline container execution

In Native Run, set **Execution environment** to **Docker · offline Linux container**. Supply a trusted image already present on the local Linux engine, for example python:3.13-alpine with the python3 preset. Prefer a digest for repeatability. Use an image with /bin/sh, cp, the compiler or interpreter and all dependencies already installed. Use a bare tool name. Graft does not fetch images or retry a rejected container run on the host. The selection is saved per language.

The Docker CLI must be on PATH. Graft selects the local Docker named pipe on Windows or /var/run/docker.sock on Unix. Remote contexts and custom sockets are unsupported. The engine needs access to Graft's staged files. The container receives a read-only mount, a disposable working copy and standard input. It has no external network, runs as UID 65534 without added privileges, and is limited to one CPU, 1 GiB of memory and 128 processes. Compilation and execution share the selected timeout. LLDB requires host mode. Check Docker after an application crash or cleanup error.

This setting applies to Native Run only. Git, language servers and other integrations still run on the host. Use trusted tools and images. The host option continues to run code with your account permissions.

## Language coverage

Open **Languages**, select a pack and expand **custom blocks**. Search by block name, category, description or code template. The execution filter distinguishes simulator declarations, native-only blocks and missing mappings.

The command **npm run graft -- coverage** produces JSON for all built-in packs. Append a pack ID such as **rust** to limit the source language. The report lists grammar bindings and fixture observations separately from executable examples. It attempts a structural edit of the starting number in a loop program, regenerates and reparses the source, and compares simulated output with 43. Translation entries record results for this example only. Native execution is explicitly unverified by this command. A nonzero exit status indicates a failed pack certificate or structured edit. Review translation gaps and unobserved blocks separately.
