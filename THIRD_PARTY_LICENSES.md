# Third-party licenses

This project is MIT-licensed (see LICENSE). It bundles no third-party code in its
distribution; everything below is a build- or runtime dependency installed from the npm
registry at development time.

Regenerate the full list with:

```text
node scripts/scan-licenses.mjs
```

## Direct npm dependencies

| Package | License | Used for |
| --- | --- | --- |
| react, react-dom, @types/react, @types/react-dom | MIT | UI |
| lucide-react | ISC | Icons (tree-shaken SVGs) |
| tailwindcss, @tailwindcss/vite | MIT | Styling |
| vite, @vitejs/plugin-react | MIT | Build tooling (not shipped) |
| typescript | Apache-2.0 | Type checking (not shipped) |
| @tauri-apps/api, @tauri-apps/cli, @tauri-apps/plugin-dialog | MIT OR Apache-2.0 | Desktop wrapper |
| @imagemagick/magick-wasm | Apache-2.0 | WASM image ops (dev dependency of the old desktop UI) |
| playwright | Apache-2.0 | Browser tests (dev only) |

## Runtime JavaScript shipped to the browser

Only React, ReactDOM, and lucide-react icons. The shipped bundle contains no other
vendor code.

## Copyleft review

The scan on 2026-12-11 found no GPL/AGPL/LGPL packages among the 91 installed npm
packages. Any future dependency under GPL or AGPL will be flagged here before it is used.

## Rust dependencies (desktop wrapper)

Direct crates and their declared licenses from Cargo.toml: tauri, tauri-plugin-dialog,
tauri-plugin-opener, dunce, serde, serde_json, tempfile, url, zip, windows-sys — all
"MIT OR Apache-2.0" except zip (MIT) and libc (MIT OR Apache-2.0, unix only). A full
transitive audit needs the cargo registry cache and was not run in this session.
