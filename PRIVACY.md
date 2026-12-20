# Privacy

RoCore performs local file analysis and calculations. It has no telemetry, updater, paid API, HTTP client or background game process. The Studio probe uses Roblox HttpService solely to encode JSON in memory.

- A plain scan reads the selected project. The running process retains a bounded cache of script facts, paths, identifiers, module references and digests for faster repeat scans. Restarting the process clears that cache.
- Results can include relative filenames, affected line numbers, rule IDs, callback names, settings and timing statistics. A tune preview also includes exact matching constructor literals. The plugin applies limited redaction to path labels. Labels may still identify your game.
- Claude Code receives requested MCP results. Its normal model, retention, billing and file access policies apply. Use the CLI by itself to keep the workflow entirely local. Independently installed Studio tools also have their own permissions.
- `.rocore/imports/` contains recordings provided by the user. `baselines/` contains file and rule counts. `reports/latest.html` includes findings and grouped timing peaks. `backups/` stores inverse constant edits and hashes. `kit/` contains exported module copies. RoCore creates a local ignore file if missing.
- Review files before sharing. Removing `.rocore/` discards local evidence and rollback data. Finish any planned rollback and keep needed recordings before cleanup.
