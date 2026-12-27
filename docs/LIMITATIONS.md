# Known limitations

| Area | Behavior and limits |
| --- | --- |
| Memory | Browser tools run inside one tab's memory. Tools estimate the footprint first and warn when a file likely exceeds it; file hashing and archives stream in chunks, image decoding does not. Heavy jobs belong in the desktop app. |
| Video in the browser | Encoding runs through WebCodecs, so it needs a browser with a hardware or software H.264 encoder (Chrome, Edge). Where the encoder is missing the tool reports it and points to the desktop app. Frame extraction works everywhere; see docs/VIDEO_DECISION.md for why ffmpeg.wasm is not installed. |
| Regex sandbox | Patterns run in a worker with a 2 s deadline; the worker is killed on overrun, so a catastrophic pattern costs time but never the page. |
| Files by content | Types are detected from magic bytes; a lying extension is ignored, and unknown signatures are treated as unknown, not guessed. |
| Sanitizing | Rendered output only ever contains allowlisted tags and attributes; script blocks, event handlers, external SVG references, SMIL animations and DTDs are stripped. PDF text and page images render through pdf.js; PDF JavaScript never runs. |
| OCR | Tesseract runs on the device with the English and Hindi language data shipped in the app; a checkout without the generated assets refuses with the missing file names. Accuracy depends on scan quality and those two languages. |
| Network tools | Hidden until enabled in Settings; labelled; never send file contents. |
| Offline | The service worker caches same-origin assets. First visit needs the network; after install, reloads work offline. |
| Office files | LibreOffice filters decide fidelity; complex layouts, fonts, macros and advanced formulas can differ after conversion. |
| Archives | ZIP support covers stored and deflated single-volume archives. ZIP64, encrypted, embedded and linked entries are refused. Caps: 20,000 entries, 1 GiB per entry, 4 GiB expanded, 200:1 ratio. |
| Ebooks | Calibre filters decide layout. DRM-protected books are unsupported everywhere. |
| Desktop engines | Availability of codecs and filters depends on the installed engine builds. Hardware encoding depends on GPU and drivers. |
| Downloads | Only supported YouTube URL forms; content you own or are allowed to save. Playlists may mix resolutions. |
| Installers | GitHub Actions builds NSIS EXE and WiX MSI without an Authenticode signature. Installers are a few MiB because the WebView2 runtime is not bundled: Windows 10/11 normally ships it, and where it is missing the setup downloads it online, so an offline machine needs one online step (or a manual WebView2 install) before the desktop app starts. |
