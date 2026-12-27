# Release checklist

Work through in order; stop at the first red step.

1. Bump the version in `package.json`, `src-tauri/tauri.conf.json` and
   `src-tauri/Cargo.toml`, keeping the three in sync.
2. `npm run typecheck && npm run test:unit && npm run build && npm run test:budget`.
   All four must pass; the budget check fails when first-load JS grows past its limit.
3. Real-browser checks against the fresh build (Playwright needs
   `PLAYWRIGHT_BROWSERS_PATH=.build/browsers`): `node scripts/a11y-check.mjs`,
   `node scripts/browser-check.mjs`, `node scripts/ocr-browser-check.mjs`,
   `node scripts/video-check.mjs` (video needs installed Edge and ffprobe).
4. `node scripts/scan-licenses.mjs`; review the copyleft section and update
   docs/DEPENDENCY_LICENSES.md if dependencies changed.
5. `npm audit` (fails the build on high or critical in CI) and `cargo audit`
   in `src-tauri/` (zero vulnerabilities expected).
6. `cargo test` in `src-tauri/`.
7. `npm run tauri -- build`. Install the NSIS EXE and the MSI on a clean Windows
   machine; run one browser tool, one native-engine tool, and
   `omniconvert convert` from the CLI.
8. `node scripts/tools-status.mjs` and commit the regenerated docs/TOOLS_STATUS.md
   if it changed.
9. Tag `v<version>`, publish the GitHub release with the installers and
   `SHA256SUMS.txt` (the README tells users how to verify them).
