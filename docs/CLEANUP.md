# Cleanup audit (2026-12-26, branch sprint-3-cleanup)

Rule for this audit: "looks unused" is not proof. Every finding below names the
check that produced it. Sizes are bytes from `ls -l` / `du -sb` unless marked
`du -sh`.

## 1. Sizes before the cleanup

| What | Size | How measured |
| --- | --- | --- |
| Repo working tree without node_modules, .git, .build | 124M (`du -sh`) | `du -sh --exclude=node_modules --exclude=.git --exclude=.build` |
| of which tracked files | 8,223 KB | `git ls-files` sizes summed |
| .git | 12M | `du -sh .git` |
| node_modules | 391M | `du -sh node_modules` |
| Web build `.build/web` | 47,186,259 B (45.0 MiB) | `du -sb .build/web` |
| of which `.build/web/ocr` | 41,919,741 B (88.8%) | `du -sb .build/web/ocr` |
| Installers `installers/` (local, gitignored, built 2026-12-16) | 37M | `du -sh installers` |
| Cargo target `C:\dev\omniconvert-target` | does not exist | `ls -d` and `du -sh` both report "No such file or directory"; an earlier `cargo clean` removed it and the next cargo build recreates it |

Inside the 124M: public 42M, brand 42M, installers 37M, src-tauri 1.2M,
src 810K, docs 678K, dist 491K, ci-logs 320K, tests 260K, scripts 96K.

Inside `.build` (`du -sh .build/*`): browsers 702M (Playwright), wt 372M,
big.bin 300M, test 91M, web-subpath 46M, web 46M, tmp 42K, dbg 28K.

### 20 largest tracked files (KB)

    4020 public/ocr/eng.traineddata
    1100 public/ocr/hin.traineddata
     240 package-lock.json
     204 src-tauri/icons/icon.icns
     128 src-tauri/Cargo.lock
      84 brand/icon-1024.png
      76 docs/screens/offline.png
      76 docs/screens/home-desktop.png
      64 docs/screens/subpath-offline.png
      44 src-tauri/icons/icon.png
      44 docs/screens/settings-desktop.jpeg
      40 src/tools/devtools.ts
      40 docs/screens/home-mobile.png
      40 docs/screens/hash.png
      36 src-tauri/src/media.rs
      36 src-tauri/icons/icon.ico
      36 docs/screens/subpath-tool.png
      36 docs/screens/hindi-desktop.png
      32 src/tools/pdf.ts
      32 src/tools/parity-e.ts

### 20 largest files in the web build (KB)

    4587 .build/web/ocr/tesseract-core-relaxedsimd.wasm.js
    4580 .build/web/ocr/tesseract-core-simd.wasm.js
    4016 .build/web/ocr/eng.traineddata
    3814 .build/web/ocr/tesseract-core-relaxedsimd-lstm.wasm.js
    3808 .build/web/ocr/tesseract-core-simd-lstm.wasm.js
    3805 .build/web/ocr/tesseract-core-lstm.wasm.js
    3375 .build/web/ocr/tesseract-core-relaxedsimd.wasm
    3370 .build/web/ocr/tesseract-core-simd.wasm
    2795 .build/web/ocr/tesseract-core-relaxedsimd-lstm.wasm
    2790 .build/web/ocr/tesseract-core-simd-lstm.wasm
    2788 .build/web/ocr/tesseract-core-lstm.wasm
    2522 .build/web/assets/index-CNP4w6jO.js
    1296 .build/web/pdfjs/pdf.worker.min.mjs
    1096 .build/web/ocr/hin.traineddata
     495 .build/web/assets/pdf-CIKGb8FZ.js
     425 .build/web/assets/es-x5ymjyRt.js
     108 .build/web/ocr/worker.min.js
     100 .build/web/assets/index-BAU08Xed.js
      80 .build/web/icon-1024.png
      50 .build/web/assets/DesktopApp-3tFznkYF.js

## 2. Findings

Risk is "safe" only when the check proves nothing can break.

### A. Safe (changed in this branch)

**A1. Eight tesseract core files that this app can never request ship in every
build.** Size: 24,870,872 B, 52.7% of the web build.

Checks:
- `src/lib/ocr.ts:55` is the only `createWorker` call: `createWorker(lang, 1, {...})`.
  `1` is `OEM.LSTM_ONLY`.
- `node_modules/tesseract.js/src/createWorker.js:36`:
  `lstmOnlyCore = [OEM.DEFAULT, OEM.LSTM_ONLY].includes(oem) && !options.legacyCore`.
  The app never sets `legacyCore` (`git grep legacyCore` finds nothing in src).
- `node_modules/tesseract.js/src/worker-script/browser/getCore.js` then loads,
  by CPU support, exactly one of `tesseract-core-relaxedsimd-lstm.wasm.js`,
  `tesseract-core-simd-lstm.wasm.js`, `tesseract-core-lstm.wasm.js` through
  `importScripts`. It never names a plain `.wasm` file.
- `git grep -nE "tesseract-core|worker\.min\.js"` over every tracked file:
  only `scripts/copy-ocr-assets.mjs` (the list that copies them),
  `scripts/ocr-browser-check.mjs` (worker path) and `src/lib/ocr.ts` (worker path).
  Workflows, Tauri config and the service worker do not name any core file.
- Each kept `.wasm.js` embeds its wasm as one base64 blob. Decoded sizes:
  lstm 2,855,361 B, simd-lstm 2,857,601 B, relaxedsimd-lstm 2,862,266 B. These
  equal the sibling `.wasm` files byte for byte, and the scripts never mention
  the sibling by name (0 hits each). So the plain `.wasm` files are never fetched.
- Lazy loading and offline: `brand/sw.js` precaches only `./`, the manifest,
  two icons and the `/assets/` files named in `index.html` (lines 11 and 16).
  `/ocr/*` is cached the first time it is fetched. OCR is therefore already
  loaded only when an OCR tool runs, and keeps working offline after that
  first use. Nothing about that changes here.
- Runtime proof on the final build: `scripts/ocr-browser-check.mjs` now prints
  every `/ocr/` file the browser requests (see section 6).

**A2. Generated copies in `public/` that nothing reads.** Size on disk:
`public/ocr` 41,919,741 B + `public/pdfjs` 1,327,591 B; 38,011,493 B of that
is generated (the rest is the tracked language data).

Checks: `vite.config.ts` sets `publicDir: "brand"`, so neither the dev server
nor a build serves `public/`. `src-tauri/tauri.conf.json` uses
`frontendDist: "../.build/web"`. `git grep "public/ocr"` finds only the copy
script and one error-message string in `src/lib/ocr.ts` that tells a person
where to put language data. The copy script wrote every file twice.

**A3. Dependency `ajv` is declared but never used.** Size: 1.9M in
node_modules (`du -sh node_modules/ajv`), 0 B in the build.

Checks: `git grep -i ajv` over every tracked file gives `package.json`, one
row in `docs/DEPENDENCY_LICENSES.md`, one history line in `docs/PROGRESS.md`,
and two comments (`src/lib/json-schema.ts:1`, `src/tools/data.ts:266`) that
explain why ajv is not used: it needs `eval`, which the content security policy
blocks, so a hand-written draft-07 subset validator is used instead. No import
in src, scripts, tests, `vite.config.ts`, `index.html` or any workflow.

**A4. Outdated statements in docs.** See section 5. Size: a few lines.

### B. Needs the owner (left alone)

**B1. `sql-formatter` and `terser` load on first visit, not on demand.**
`src/tools/devtools.ts` lines 5-6 import both statically; only `js-beautify`
uses `import()` (line 18). They are inside the 2.5 MB main script. Moving them
to `import()` would cut the first load, but `brand/sw.js` precaches only the
chunks `index.html` names. The SQL-format and minify tools work offline today
even before first use; after the change they would not. That is an offline
behaviour change, so it needs a decision: keep as is; accept the change; or
make the worker precache every chunk first and then make them lazy.
Related inaccuracy: `docs/SPACE_REPORT.md` line 60 says all three load on demand.

**B2. Unreferenced files in `brand/`** (the folder is on the do-not-remove
list): `favicon-16.png` 619 B, `favicon-32.png` 1,309 B, `icon-1024.png`
82,820 B (ships in every web build and installer), `logo-horizontal-text.svg`
951 B. Check: for each tracked brand file, `git grep -lF "<name>"` over every
other tracked file. The other nine brand files are each named by `index.html`,
`manifest.webmanifest`, `pages.yml`, `README.md` or src.

**B3. `src-tauri/icons/icon.icns`** 204 KB is macOS-only. All five files in
`src-tauri/icons` are listed in `tauri.conf.json`, so removing one is a config
decision.

**B4. Local disk, not part of the repo** (all untracked or gitignored):
- `.build/wt/lane-4`, `lane-5`, `lane-6`: 372M. `git merge-base --is-ancestor`
  shows all three are merged into this branch and `git status --porcelain` is
  empty in each. Each holds a `node_modules` junction to the root folder, so
  the junction must be removed before the worktree (the rule in
  `docs/PROGRESS.md`): `cmd /c rmdir <worktree>\node_modules`, then
  `git worktree remove <worktree>`, then `git worktree prune`.
- `.build/big.bin` 300M (`scripts/browser-check.mjs:133`), `.build/test` 91M
  (`tests/unit/site.test.mjs`), `.build/web-subpath` 46M
  (`scripts/browser-check-subpath.mjs`): test scratch, rebuilt on each run.
  `npm run clean` now lists them (this branch).
- `dist/` 491K: a build from 2026-12-05, gitignored, in the `npm run clean` list.
- `installers/` 37M: installers built on 2026-12-16 for the clean-machine test.

**B5. Screenshots nobody shows.** 8 of the 12 images in `docs/screens`
(298,524 B in total) are named by no tracked file outside that folder:
home-desktop.png, home-mobile.png, hindi-desktop.png, hindi-mobile.png,
settings-desktop.jpeg, settings-mobile.jpeg, tool-hash-desktop.jpeg,
tool-hash-mobile.jpeg. All are regenerated by `scripts/browser-check.mjs` on
each run, so deleting them without changing the script brings them back. They
are kept as proof of the browser check.

### C. Checked and found clean

- **No unused source file.** A script walked every import, dynamic
  `import()`, `require`, `new URL(...)`, CSS `@import`/`url()` starting from
  the real entry points: `index.html` (`src/main.tsx`), every file in
  `scripts/` and `tests/`, `vite.config.ts` and `brand/sw.js`. 125 of 133 code
  files are reached. The other 8 are the 6 runtime-fetched OCR/pdf.js files
  and `src/vite-env.d.ts` (TypeScript's ambient types file). No import is
  unresolved.
- **No unused script.** All 11 files in `scripts/` are run by `package.json`
  or a workflow (copy-ocr-assets inside `npm run build`, bundle-budget,
  browser-check, browser-check-subpath, clean, typecheck/test/build/tauri), or
  named in docs as manual checks (a11y-check, egress-check,
  ocr-browser-check, scan-licenses, tools-status, video-check).
- **Every other dependency is imported** (`grep -rlE "(from|import|require)
  ... <name>"` over src, scripts, tests, `vite.config.ts`, `index.html`):
  @tauri-apps/api (backend, App, drops, DesktopApp), plugin-dialog
  (WatchFolder, DesktopApp, VideoOptions), bcryptjs, cron-parser, exceljs,
  fflate, js-beautify, lucide-react (11 files), mp4-muxer, pdf-lib, pdfjs-dist,
  qrcode, react (17 files), react-dom, smol-toml, sql-formatter, terser,
  tesseract.js, yaml. Dev dependencies: @vitejs/plugin-react and
  @tailwindcss/vite in `vite.config.ts`, tailwindcss in `src/styles.css`,
  playwright in 7 check/test files, typescript/vite/@tauri-apps/cli through
  the npm scripts, the four @types packages through the compiler.
- **No committed build output.** Tracked total is 8,223 KB and its largest
  files are the two language-data files. `dist/`, `.build/`, `installers/`,
  `brand/ocr/` and `public/pdfjs/` are gitignored.
- **Only one duplication with size**: finding A2. `shared/tokens.css` and
  `shared/choices.css` are imported once each (`src/styles.css` lines 2-3).
- **45 exports in `src/` that no other file imports.** Each is used inside its
  own file, so only the word `export` is surplus and the bundler already drops
  the unused ones. No size effect; not changed. They are the pure helper
  functions in `src/tools/parity-b.ts` to `parity-f.ts`, `devtools.ts`,
  `secret.ts`, `text.ts`, `src/lib/color.ts`, `src/lib/json.ts`, plus small
  type exports and `src/ui/DropZone.tsx: DonutPicker`.

## 3. What changed in this branch

| Commit | Change | Effect |
| --- | --- | --- |
| b25d1da | This audit | None |
| 34228fc | `scripts/copy-ocr-assets.mjs` now ships `worker.min.js`, the three `*-lstm.wasm.js` cores, the two language files and the pdf.js worker, into `brand/` only, and removes files an older run left in `brand/ocr`. `.gitignore` drops the three rules for the `public/` copies. `scripts/ocr-browser-check.mjs` prints every `/ocr/` file it fetches. | Web build 47,186,259 B to 22,315,387 B (-24,870,872 B, -52.7%). Offline behaviour is unchanged. |
| b29833c | `ajv` removed from `package.json` and `package-lock.json`, together with the four packages only it needed (fast-deep-equal, fast-uri, json-schema-traverse, require-from-string). Its row left `docs/DEPENDENCY_LICENSES.md`. | Five packages fewer to install (ajv alone was 1.9M on disk). No change to the build: ajv was never bundled. |
| c7bdde3 | `scripts/clean.mjs` also removes `.build/test`, `.build/web-subpath` and `.build/big.bin`. | `node scripts/clean.mjs --dry-run` reports 779.1M on this machine, 369.3M of it the three merged worktrees. |
| next commit | Docs only: this file, `DECISIONS.md`, `SPACE_REPORT.md`, `HANDOFF.md`, one line in `PROGRESS.md`. | None |

Done on this machine only, not a commit: the stale generated copies in
`public/ocr` (11 files) and `public/pdfjs` were deleted, 38,011,493 B, and the
new copy script removed 7 stale files from `brand/ocr`. Both are copies of
files that still exist in `node_modules`.

Left alone on purpose: B1 to B5 above and the 45 surplus `export` words.

## 4. Why the registry says 170 rows

`node scripts/tools-status.mjs` (and `docs/TOOLS_STATUS.md`, which it
generates) counts five groups: ready 134, planned 3, desktop 24, needs a
library 7, and **will not be built 2** (`pdf-edit`, `pdf-redact`). The
handoff sentence added only the first four: 134 + 3 + 24 + 7 = 168. The two
"will not be built" rows carry a recorded reason each (editing positioned
glyph runs corrupts the layout; black boxes leave the text extractable), which
is why they stay listed instead of being deleted.

## 5. Doc statements corrected here

- `docs/DECISIONS.md`: two rows said `phone/` "stays frozen as reference"; the
  source was removed in commit 38c528a. One row said YAML, TOML, XLSX, QR and
  bcrypt wait for libraries; they shipped with vetted MIT libraries. One row
  said video conversion is desktop-only; the browser path shipped 2026-12-14.
- `docs/SPACE_REPORT.md`: "devtools trio ... to dynamic import()" is true for
  js-beautify only (finding B1).
- `docs/HANDOFF.md`: the tool count sentence missed the two "will not be built"
  rows, and the OCR note ("five core variants may offer a lazy-load cut") is
  settled by finding A1.

## 6. Results

The full check ran twice — on c7bdde3 (all code changes) and on the final
docs-only commit — with identical results:

| Command | Result |
| --- | --- |
| npm run typecheck | exit 0 |
| npm run test:unit | 229 pass, 0 fail |
| npm run build | exit 0 (9.3s) |
| npm run test:budget | PASS, 2,522.1 KB of 3,324.5 KB first-load |
| node scripts/egress-check.mjs | 134 tools, 0 violations, 0 crashes |
| node scripts/a11y-check.mjs | 3/3 pages, 0 violations |
| node scripts/browser-check.mjs | 31/31, offline reload included |
| node scripts/browser-check-subpath.mjs | exit 0 (6 checks) |
| node scripts/ocr-browser-check.mjs | PASS, English and Hindi recognised |
| cargo test | 55 lib + 6 lifecycle pass |
| cargo test --test native_smoke -- --ignored | 11/11 (21.1s) |
| cargo audit | exit 0; no vulnerabilities; 11 yanked-crate warnings |
| npm audit | 7 advisories (2 high), all transitive — finding B6 below |

Sizes after: web build 22,315,387 B, of which /ocr/ is 17,048,869 B (worker,
three LSTM cores, two language files). First load unchanged at 2,522.1 KB.

Runtime OCR proof (real browser, the check above): the page fetched
`/ocr/eng.traineddata`, `/ocr/hin.traineddata`, `/ocr/worker.min.js` and
`/ocr/tesseract-core-relaxedsimd-lstm.wasm.js` — no non-LSTM core and no
plain `.wasm` file was ever requested.

**B6. npm advisories (needs owner).** `npm audit`: 7 advisories (5 moderate,
2 high) — unzipper <=0.12.4 (high, Zip Slip) and uuid <11.1.1 through
exceljs 4.4.0; glob/minimatch/editorconfig through js-beautify 2.0.3. Both
packages are at the latest version, so every fix npm suggests is a downgrade
marked "breaking" (exceljs@1.7.0, js-beautify@1.15.4). Left to the owner;
the Security workflow (audit-level high) runs on pull requests and weekly.

**B6 evidence check, 2026-12-26 (owner asked where the vulnerable code actually
runs).** The chains: exceljs -> unzipper -> fstream -> rimraf -> glob ->
minimatch, exceljs -> archiver -> glob -> minimatch, exceljs -> uuid 8.3.2;
js-beautify -> glob -> minimatch, js-beautify -> editorconfig -> minimatch.
The bundler resolves exceljs to its prebuilt browser bundle
(dist/exceljs.min.js via the package's "browser" field) and js-beautify to its
browser entry; neither references the Node-only packages. A grep of the
shipped site (.build/web) finds no unzipper, PullStream, minimatch, Minimatch,
braceExpand, editorconfig, "invalid pattern" or "pattern string required", so
those four advisory packages do not ship in the web build; the desktop app
ships this same build (tauri.conf.json frontendDist) and the Rust side has no
JavaScript dependencies. uuid is different: exceljs's browser bundle inlines
the whole uuid package, and the shipped main chunk contains its literals
("Invalid UUID", "Stringified UUID is invalid", the v1 rate-limit message, the
NIL uuid). uuid's index exports v1, v3, v4 and v5, so the v3/v5 code the
advisory names ships too — but exceljs's only call site is
`const { v4 } = require("uuid")`, so the vulnerable v3/v5/v6 paths are never
invoked and cannot be reached from the app (the bundle is closed over;
nothing is exported). Verdict per the owner's stop rule: the exception was
NOT added, because uuid's code does ship. Note for future size work:
sheets.ts imports exceljs statically (line 3), so the exceljs bundle — uuid
included — is part of the 2.5 MB first load, not a lazy chunk.

Not verified here: the installer size after the trim (no local Tauri build;
Windows CI compiles it), and the two LSTM cores that this CPU never fetches
(simd-lstm, plain lstm — fallbacks, proven from the tesseract.js source).
