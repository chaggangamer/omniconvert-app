// Regression tests for the v0.1.1 save flow: the platform-aware save
// service contract and the strings the UI renders. The platform writers
// themselves need a WebView (desktop dialog, Android Documents) and are
// covered by the browser suites; here we pin the pure logic so a silent
// save can never come back.
import test from "node:test";
import assert from "node:assert/strict";

test("save platform detection: desktop shell, Capacitor, plain web", async () => {
  const { savePlatform } = await import("../../src/lib/save.ts");
  // Node has neither __TAURI_INTERNALS__ nor Capacitor: plain web.
  assert.equal(savePlatform(), "web");
});

test("canOpenInBrowser gates the web Open action to viewable types", async () => {
  const { canOpenInBrowser } = await import("../../src/lib/save.ts");
  assert.equal(canOpenInBrowser("image/png"), true);
  assert.equal(canOpenInBrowser("application/pdf"), true);
  assert.equal(canOpenInBrowser("text/plain"), true);
  assert.equal(canOpenInBrowser("application/json"), true);
  assert.equal(canOpenInBrowser("audio/wav"), true);
  assert.equal(canOpenInBrowser("video/mp4"), true);
  // Archives and spreadsheets: nothing for the browser to show.
  assert.equal(canOpenInBrowser("application/zip"), false);
  assert.equal(canOpenInBrowser("application/octet-stream"), false);
  assert.equal(canOpenInBrowser(""), false);
});

test("saveFile never throws and resolves to an honest outcome", async () => {
  const { saveFile } = await import("../../src/lib/save.ts");
  const outcome = await saveFile(new Blob(["x"]), "x.txt");
  assert.ok(["saved", "cancelled", "failed"].includes(outcome.state), outcome.state);
  if (outcome.state === "saved") {
    assert.equal(outcome.fileName, "x.txt");
  }
});

test("save strings exist in English and Hindi with the same keys", async () => {
  const { en } = await import("../../src/strings/en.ts");
  const { hi } = await import("../../src/strings/hi.ts");
  const keys = [
    "tool.saving", "tool.savedName", "tool.savedDownloads", "tool.savedTo",
    "tool.saveFailed", "tool.saveCancelled", "tool.openFile", "tool.openFolder",
    "tool.open", "tool.openShare", "tool.openBlocked",
  ];
  for (const key of keys) {
    assert.ok(en[key], `en missing ${key}`);
    assert.ok(hi[key], `hi missing ${key}`);
  }
  // The placeholders survive translation.
  assert.ok(en["tool.savedName"].includes("{name}"));
  assert.ok(hi["tool.savedName"].includes("{name}"));
  assert.ok(en["tool.savedTo"].includes("{path}"));
  assert.ok(hi["tool.savedTo"].includes("{path}"));
  assert.ok(en["tool.saveFailed"].includes("{reason}"));
});
