<h1><img src="brand/logo-horizontal.svg" width="420" alt="OmniConvert" /></h1>

> **Beta.** Development is paused while I am busy with exams. I will continue afterwards. More is coming soon.
> On Android 10 and older, saving files may not work yet.

A local-first toolbox for everyday file tasks. Everything runs on your device:
nothing is uploaded, ever. Works in the browser (including offline), on Windows,
and on Android. MIT licensed.

## Use it

### In the browser (any device, including iPhone)

Open the site: **https://chaggangamer.github.io/omniconvert-app/**

- Convert, compress, edit and inspect files right on the page.
- On iPhone: tap the Share button in Safari, then **Add to Home Screen**. It
  then opens full-screen and works offline like an app.
- On a computer: the browser offers "Install app" in the address bar; accept
  it to keep the toolbox one click away and offline.

### On Windows

Download the installer from **https://github.com/chaggangamer/omniconvert-app/releases**
(the newest release, file `OmniConvert_0.1.0_x64-setup.exe`).

- The download has no publisher signature, so Windows SmartScreen shows
  "Unknown publisher". Click **More info → Run anyway**. Verify the file
  first with `SHA256SUMS.txt` in the same release:
  `Get-FileHash .\OmniConvert_0.1.0_x64-setup.exe` in PowerShell, then
  compare with the value in the file.
- The Windows app adds native engines (FFmpeg, ImageMagick, QPDF, 7-Zip,
  LibreOffice, Calibre) for the heaviest formats.

### On Android

Download the APK from the same releases page (file ending in `.apk`, plus its
SHA-256 in `SHA256SUMS-android.txt`).

- Android warns that the app is unknown; allow "install from this source"
  once for your browser or file manager. Verify the checksum before
  installing if you can.
- The APK bundles the same web app; it works offline like the installed site.

## What works where

| Works | Browser site | Windows app | Android APK |
| --- | --- | --- | --- |
| Text, data, JSON/CSV/YAML, hash, secrets, QR | yes | yes | yes |
| Images (convert, crop, palette, favicon, OCR) | yes | yes | yes |
| PDF (merge, split, rotate, text, OCR and more) | yes | yes | yes |
| Audio and video in the browser (WebCodecs) | yes, small files | yes | yes |
| Audio/video via FFmpeg, GIF, subtitles, YouTube | no | yes | no |
| Office documents and ebooks (LibreOffice, Calibre) | no | yes | no |
| 7z archives, PDF compress/protect (7-Zip, QPDF) | no | yes | no |
| Works offline | yes (after first load) | yes | yes |

The complete tool list with statuses is inside the app itself.

## Private by design

Files are read and converted on your device. The site makes no network
requests after it loads; the one exception is the optional YouTube tool,
which fetches only the video you name and only in the Windows app.

## For developers

```text
npm ci
npm run dev          # web app at http://127.0.0.1:1420
npm run test:unit    # node --test suites, no browser needed
npm run build        # static site in .build/web
npm run tauri -- dev # desktop shell on Windows
```

The Android APK is built by GitHub Actions (`.github/workflows/android.yml`);
no Android SDK is needed on your computer.

### Sign the Android APK (owner steps)

Releases ship a debug-signed APK until you add your own signing key:

1. Create a keystore once, on any computer with Java:
   `keytool -genkeypair -v -keystore upload-keystore.jks -keyalg RSA -keysize 2048 -validity 10000 -alias omniconvert`
2. On GitHub: **Settings → Secrets and variables → Actions → New repository
   secret**, and add four secrets:
   - `ANDROID_KEYSTORE_BASE64` — the keystore file, base64-encoded
     (`certutil -encode upload-keystore.jks keystore.txt` on Windows, then
     copy the lines between BEGIN/END, or `base64 -w0 upload-keystore.jks`)
   - `ANDROID_KEYSTORE_PASSWORD` — the keystore password you chose
   - `ANDROID_KEY_ALIAS` — `omniconvert`
   - `ANDROID_KEY_PASSWORD` — the key password you chose
3. Re-run the **Android APK** workflow (or push a new tag). The next APK is
   signed with your key.

Never commit the keystore or the passwords; they live only in GitHub secrets.

See SECURITY.md to report a vulnerability, docs/USER_GUIDE.md for per-tool
help, and docs/DECISIONS.md for how the project is run.
