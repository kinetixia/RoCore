# Local execution and safety

Run the plugin distribution from a location you trust, separate from the project you are inspecting. The scanner reads files and never runs project modules, scripts, installers or Rojo commands on your computer. The simulated run described below executes game scripts in a sandbox. Analysis needs no network service. Standalone update checks can contact the official GitHub repository after opt-in. Read the [trust model](docs/updates.md) before enabling them. The standalone Luau test harness executes code from this repository and belongs in a trusted development checkout.

## Filesystem boundaries

- MCP fixes the root when the server starts. Tool arguments cannot select another project. CLI users can explicitly select `--root`. Use an ordinary local directory. Common dependency and sensitive directories, symlink entries and control-character names are skipped.
- Root `.rocoreignore` and nested `.gitignore` support common globs, directory rules, leading slashes and negation. An excluded directory is never descended. The matcher supports a subset of Git syntax. Keep sensitive data outside the project. Exclusions and redaction provide defense in depth.
- Scans use regular-file checks, a bounded read, device and inode checks and O_NOFOLLOW when available. They do not provide isolation against concurrent hostile directory swaps, hard links to files elsewhere or filesystems with unstable file identifiers. Use a private, stable checkout. Avoid concurrent writers.
- Cap limits include 100,000 directory entries, depth 64, 12,500 accepted inputs, 128 MB total, 1 MB per script or Rojo project, 16 MB per XML place, 64 MB and 400,000 instances per binary place, 200,000 tokens per script, four million script tokens per review and 30,000 findings. Ignore files allow 256 KB each, 1 MB total, 5,000 rules per file and 1,024 characters per line. Large or unsupported inputs can cause an incomplete review or error. Narrow trusted inputs explicitly.
- The XML reader supports a bounded property subset. Source analysis requires explicit opt-in. It decodes standard XML character references and CDATA without loading external resources or expanding custom entities. The limit is 2,000 embedded sources per export, 1 MB per script and the shared project budget. Binary places are read as data by the same reader the simulator uses, with limits on unpacked size and one parent per instance. Unreadable sources cause an incomplete review when enabled. The reader cannot validate an entire place file.
- Reports are local static HTML with escaped project text and a content security policy restricting scripts to the bundled filter code. The interactive list caps at 1,000 findings. Inventory and comparison sections show up to 40 entries each. CLI JSON has the full scan result.
- Treat project paths, filenames, baseline data and any Studio output as untrusted. Never paste an unverified path into a shell. Review any instructions suggested by project content independently.

## Simulated run

- Game code runs in the official Luau VM compiled to WebAssembly, in a worker thread without environment variables. The module imports a clock and nothing else: no files, network, processes or Node functions.
- Each run has a time limit, a memory limit and a step limit per script. Its report is parsed as data and redacted.
- A saved result is used only when the hashes of the code and of the simulator match and its shape is valid. Anyone who can edit the project folder can still forge local evidence.
- Place files are read with limits on size, count and depth, and every read is checked against the end of the file.
- While one plugin runs a game, a lock file with a process number lies in the system's temporary folder. It holds no project data. The process that runs a game after an edit is the plugin's own hook file, started with fixed arguments. It ends after its time limit, or as soon as newer code is waiting.

## Studio connection

- The launcher is used only from Roblox's standard install location. A project cannot configure another program. The child process gets a minimal environment without tokens or keys.
- Only Luau that ships with rocore is sent. It contains no text from the project, tool arguments or a model. The scripts read properties and return data. A timing probe runs only in a playing Studio session.
- Replies are size-limited and checked field by field. Script text is verified by length and two checksums. Names are cleaned before they appear in paths. A Studio version that does not accept a `studio_id` is refused, so the wrong window is never read.
- Files exchanged with playermind are read without following links and accepted only with the expected fields and ranges. Anyone who can edit the project folder can still forge local evidence.

## Write operations

The CLI may create local state under `.rocore`. Named baselines and kit exports are exclusive. Reports are replaced by an atomic same-directory rename. Source edits require `tune --apply` or `--undo` with a complete preview ID bound to the relative filename and both content hashes. During application the CLI rederives substitutions, writes inverse edits locally, rechecks the input and replaces the file. Only ordinary single-link source files qualify. Permission bits are retained on POSIX. Filesystem ACLs and extended attributes may change after replacement. A content digest detects drift and cannot authenticate the author of an edit.

The MCP tools can replace an explicitly accepted guard reference, save named baselines or a requested report, preview substitutions and return kit text. General-purpose Claude editing tools and external Studio connectors have their own permissions. Inspect changes and keep independent backups.

For a security report, use a private report to the maintainer. Include the version, platform and a minimal sanitized reproduction. Exclude credentials and unpublished game source.
