# Threat model

One page, plain language. Assets, trust boundaries, then each threat with its
mitigation, enforcement point and proving test.

## Assets

Files the user processes (never uploaded), clipboard contents, saved preferences
and recents in localStorage, the desktop queue config under Tauri's app-data dir.

## Trust boundaries

File input (picker), drag-drop (native event, Rust side), clipboard paste,
worker messages (`postMessage`), Tauri IPC commands, dependency updates.

## Threats and mitigations

| Threat | Mitigation | Enforced in | Test |
| --- | --- | --- | --- |
| Malicious archive entry (zip-slip) | Entry names must be relative, no `..`, no drive/UNC prefix; symlinks refused | `caps.ts safeEntryName` via `checkArchiveEntry`; browser extraction never touches disk (blobs + `safeFileName` names) | redteam: traversal fixtures refused; backslash name flattened |
| Zip bomb | Ratio 200:1, 20k entries, 1 GiB/entry, 4 GiB total caps | `caps.ts ARCHIVE_LIMITS` in the unzip filter (`archives.ts`) | redteam: 40 MiB zeros refused `ratio`; layered bomb caught at layer 2; entry-count at 20,001st |
| SVG XSS | Strip script/foreignObject/handlers/SMIL/external refs, keep internal fragments | `sanitize.ts sanitizeSvg` (`text.ts` svg-clean, `media.ts` preview) | security + redteam: hostile SVG inert |
| Markdown/HTML XSS | Escape before markup; href/src via `safeUrl` (http/https/mailto only) | `markdown.ts`, `sanitize.ts sanitizeHtmlFragment` | security: allowlist tests |
| Regex DoS | Untrusted patterns run in a worker killed at a 2 s deadline; 1000-match cap | `workers/client.ts` terminate on deadline, `regex.ts` | regex-tools: `(a+)+$` terminated; redteam: 2 s wall-clock, match cap |
| Prototype pollution | Merge skips `__proto__`/`constructor`/`prototype` keys | `caps.ts mergePlain` | redteam: hostile JSON merges clean |
| PDF JavaScript | pdf.js has no script engine; the app only calls getDocument/getPage/getTextContent; payload never reaches text output | `tools/pdf.ts`; browser side also behind CSP `script-src 'self'` | redteam: OpenAction `/JavaScript` PDF parses to text layer only |
| Oversized files | 64 MiB drop-read cap, 4 MiB hash slices, per-tool memory budget | `drops.ts` / `drops.rs`, `tools/secret.ts` | redteam: 2 GiB refused before first read; 5 MB chunked hash = one-shot |
| Dependency supply chain | CI gates below; no network at runtime (`connect-src 'self'`) | `.github/workflows/security.yml` | CI; `npm audit`/`cargo audit` in release prep |

## CSP

Web build: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self';
worker-src 'self' blob:; object-src 'none'; frame-src 'none'; base-uri 'self';
form-action 'self'` (injected by vite.config.ts). Desktop: same shape, plus
`connect-src ipc: http://ipc.localhost`, no remote origins, `base-uri 'none'`
(`src-tauri/tauri.conf.json`).

## IPC boundary

Dropped paths are recorded natively; JS sees opaque ids plus name/size/type only
(`drops.rs`). `dropped_read(id, offset, length)` serves 4 MiB chunks from known
drops; the only path-taking command (`open_output_folder`) canonicalizes and
confines to saved outputs (`queue.rs can_open`).

## Dependency findings (2026-12-16, lane-d)

- npm: `11 vulnerabilities (9 moderate, 2 high)` — all inside the production
  tree via `exceljs` (unzipper HIGH zip-slip, uuid) and `js-beautify`
  (minimatch/glob DoS-class). The flagged packages (unzipper, glob, archiver,
  editorconfig, rimraf) are Node-only paths of those libraries and are not
  reachable from the browser bundle; fixes need version bumps (breaking), so
  they are reported for the integrator, not patched here.
- cargo: 9 advisories — `zip 4.6.1` (5, one critical 9.1 symlink/permission,
  fixes in zip >=9) and `serde_json 1.0.154` (3, fixes in 1.0.156/157); plus
  unmaintained (chrono, proc-macro-error, zbus) and yanked-version warnings.
  These affect the desktop app; upgrading is not lane-d's call.

## Manual checks (no local test possible)

- A 2 GB file in the browser: streaming design says memory stays flat; verify
  on a real machine (hash-file and a zip open).
- Clean-machine install: app works with zero network access (firewall it) and
  makes no third-party requests (DevTools network panel).
- Open a downloaded cleaned SVG standalone; only shapes render, nothing runs.
