# API

Browser tools expose no network API: each tool is a pure function from an input
record to an output (`src/tools/types.ts`), called in the page and, for untrusted
regex, in a worker. There is no server.

The desktop wrapper keeps its Tauri command surface, registered in
`src-tauri/src/desktop.rs` with camelCase arguments from `src/backend.ts`.

| Commands | Contract |
| --- | --- |
| `inspect_files`, `conversion_capabilities` | File metadata, available tools, formats, actual defaults |
| `dropped_list`, `dropped_read` | Files dragged onto the desktop window; bounded chunk reads |
| `enqueue`, `list_jobs`, `cancel_job`, `retry_job`, `repeat_job`, `clear_history` | Queue and history. Retry keeps the ID; run again creates a new job |
| `probe_download`, `cancel_probe` | Source formats and allowed container/height choices, or a classified error |
| `list_dependencies`, `install_dependency`, `install_progress`, `cancel_install` | Native engine checks and installation |
| `get_settings`, `save_settings`, `get_diagnostics` | Preferences and local errors |
| `watch_rule`, `save_watch`, `preview_media`, `open_result`, `open_output_folder`, `result_thumbnail` | Local rules, media arguments, saved-output actions |

CLI: `omniconvert convert INPUT... --to FORMAT [--output DIR] [--quality 1-100]
[--width PX] [--height PX] [--dpi N] [--pdf-pages RANGE] [--name TEMPLATE]
[--strip-metadata]`; `omniconvert --help` lists the conversion options.
