# Decisions

Each row: the open question, the default used until the owner decides, and why.

| Question | Default until decided | Reason |
| --- | --- | --- |
| phone/ app deployment | Retired from deployment; the phone app source was later removed (commit 38c528a) | The toolbox is responsive from 360 px and ships as a PWA; deployment retired 2026-12-13 when pages.yml moved to the toolbox; row updated 2026-12-26 |
| WebView2 install mode | downloadBootstrapper instead of the offline installer | Shrinks the installers from ~288 MiB to ~3-4 MiB; WebView2 ships with updated Windows 10/11; offline machines need one online step |
| jszip (transitive of exceljs) | Accept under its MIT option; the GPL-3.0 arm is not exercised | The allowlist permits jszip under MIT; recorded 2026-12-12 when exceljs pulled it in |
| Product name | Keep "OmniConvert" | Chosen: OmniConvert (the NAME_OPTIONS list is resolved and removed) |
| MD5 / CRC32 hashes | Implement in-tree, pure TypeScript | crypto.subtle lacks MD5; ~100 lines, no dependency, unit-tested |
| YAML, TOML, XLSX, QR, bcrypt | Superseded: all five shipped with vetted libraries (smol-toml, yaml, exceljs, qrcode, bcryptjs) | The libraries passed the licence allowlist, so the earlier "needs a package" hold is closed; row updated 2026-12-26 |
| Video conversion in browser | Superseded: the common cases shipped 2026-12-14 with WebCodecs and mp4-muxer (MIT); heavier work stays on the desktop FFmpeg | ffmpeg.wasm needs a GPL core and cross-origin isolation headers static hosts may not send; see docs/VIDEO_DECISION.md; row updated 2026-12-26 |
| Routing | Hash-based routing in App.tsx, no router package | Works from file:// and any static host; zero new dependencies |
| i18n | Tiny own table module (en, hi) | No dependency; strings live in one place per language |
| State management | React hooks and context only | No redux/zustand until a real need appears |
| Test runner | node --test on erasable-syntax TypeScript | Node 24 strips types natively; no test framework dependency |
| Build output directory | .build/ (gitignored) | Keeps generated files out of the source tree and out of any folder sync service |
| Rust license audit depth | Direct Cargo.toml licenses listed; transitive audit deferred | Cargo lockfile carries no license fields; reading the cargo registry cache is outside this folder |
| Phone app reuse | Closed: phone/ was removed in commit 38c528a; the web app is responsive from 360 px | A separate phone app only if needed; row updated 2026-12-26 |
