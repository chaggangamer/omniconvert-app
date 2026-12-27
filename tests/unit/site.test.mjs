// Checks the site that actually gets built: the policy Vite injects, what dev
// mode gets, and that the desktop build leaves the policy to tauri.conf.json.
// Uses the Vite API in process, so nothing is downloaded and no browser starts.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { build, createServer } from "vite";
import { APP_NAME } from "../../src/appname.ts";

const INDEX = "index.html";
const POLICY = /http-equiv="Content-Security-Policy" content="([^"]*)"/;

// A remote URL in a source file is only acceptable where it can never become
// a request: comments, licence headers, XML namespaces, and literal sample
// text shown to the user in a placeholder.
const COMMENT_LINE = /^\s*(\/\/|\/\*|\*|<!--)/;
const LICENCE_LINE = /SP-License-Identifier|(MIT|Apache|BSD|GPL|ISC|Mozilla) Licen[cs]e|Copyright\b/i;
const PLACEHOLDER_LINE = /placeholder\s*[:=]/;

function* walk(root) {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}

/** Remote URLs that survived the inert-context filters, as "file:line" strings. */
export function remoteHitsIn(dir) {
  const hits = [];
  for (const path of walk(dir)) {
    if (statSync(path).isFile() === false) continue;
    const lines = readFileSync(path, "utf8").split("\n");
    lines.forEach((line, index) => {
      if (COMMENT_LINE.test(line) || LICENCE_LINE.test(line)) return;
      if (line.includes("xmlns") || PLACEHOLDER_LINE.test(line)) return;
      for (const match of line.matchAll(/https?:\/\/[^\s"'`)]+/g)) {
        hits.push(`${path.replaceAll("\\", "/")}:${index + 1}: ${match[0]}`);
      }
    });
  }
  return hits;
}

test("no source file points at a remote host", () => {
  const hits = remoteHitsIn("src");
  assert.deepEqual(hits, [], `remote URLs outside inert contexts:\n${hits.join("\n")}`);
});

test("dev HTML gets the app name and no policy that would block the refresh script", async () => {
  const server = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
  try {
    const html = await server.transformIndexHtml("/", readFileSync(INDEX, "utf8"));
    assert.ok(html.includes(`<title>${APP_NAME}</title>`));
    assert.ok(!html.includes("%APP_NAME%"));
    assert.ok(!html.includes("Content-Security-Policy"), "dev mode needs its inline refresh script");
  } finally {
    await server.close();
  }
});

// Link-like strings inside library error messages are inert; what must never
// appear is an actual load of a remote resource.
const LOADER = /(?:fetch|import|new Worker)\s*\(\s*["'`]https?:/g;

test("the web build carries a strict policy, no inline script and no remote load", async () => {
  const outDir = ".build/test/site-web";
  await build({ logLevel: "error", build: { outDir, emptyOutDir: true } });
  const html = readFileSync(`${outDir}/index.html`, "utf8");
  const policy = POLICY.exec(html)?.[1];
  assert.ok(policy, "the policy meta tag is missing");
  for (const rule of [
    "default-src 'self'", "script-src 'self'", "object-src 'none'", "frame-src 'none'",
    "connect-src 'self'", "worker-src 'self' blob:", "base-uri 'self'",
  ]) {
    assert.ok(policy.includes(rule), `policy lacks: ${rule}`);
  }
  assert.ok(!policy.includes("unsafe-eval"), "eval is never allowed");
  assert.ok(!/https?:/.test(policy), "the policy must not open remote hosts");
  assert.ok(!policy.includes("ipc.localhost"), "IPC belongs to the desktop policy only");
  assert.ok(html.indexOf("Content-Security-Policy") < html.indexOf("<script"), "the policy must precede scripts");
  assert.equal(/<script[^>]*>[^<]/.test(html), false, "built HTML must not contain an inline script");

  const assets = `${outDir}/assets`;
  for (const file of readdirSync(assets)) {
    const text = readFileSync(`${assets}/${file}`, "utf8");
    if (file.endsWith(".css")) {
      assert.ok(!/@import|url\(\s*["']?https?:|googleapis|cdn\./.test(text), `${file} pulls a remote resource`);
    }
    // Every script except the lazy desktop page belongs to the shell.
    if (file.endsWith(".js") && !file.startsWith("DesktopApp")) {
      assert.deepEqual(text.match(LOADER) ?? [], [], `${file} loads a remote resource`);
    }
  }

  // Stricter than the loader scan: no http(s) URL may appear anywhere in the
  // built shell (HTML + CSS). Built JS is covered by the LOADER scan above;
  // these files only ever reach the browser as styles and markup, so any
  // remote string is a load waiting to happen. Licence banners in vendored
  // CSS and namespace URIs are the only inert exceptions.
  const shell = [`${outDir}/index.html`,
    ...readdirSync(assets).filter((file) => file.endsWith(".css")).map((file) => `${assets}/${file}`)];
  const remote = shell.flatMap((path) => {
    const lines = readFileSync(path, "utf8").split("\n");
    return lines.flatMap((line, index) => {
      if (COMMENT_LINE.test(line) || LICENCE_LINE.test(line)) return [];
      if (line.includes("xmlns")) return [];
      return [...line.matchAll(/https?:\/\/[^\s"'`)]+/g)]
        .map((match) => `${path}:${index + 1}: ${match[0]}`);
    });
  });
  assert.deepEqual(remote, [], `remote URLs in the built shell:\n${remote.join("\n")}`);
});

test("a desktop build leaves the policy to tauri.conf.json", async () => {
  const outDir = ".build/test/site-desktop";
  process.env.TAURI_ENV_PLATFORM = "windows";
  try {
    await build({ logLevel: "error", build: { outDir, emptyOutDir: true } });
  } finally {
    delete process.env.TAURI_ENV_PLATFORM;
  }
  const html = readFileSync(`${outDir}/index.html`, "utf8");
  assert.ok(!html.includes("Content-Security-Policy"), "a second policy would not allow IPC");
  assert.ok(html.includes(`<title>${APP_NAME}</title>`));
});

test("the desktop config matches the build and keeps its capabilities minimal", () => {
  const tauri = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
  assert.equal(tauri.build.frontendDist, "../.build/web");
  const policy = tauri.app.security.csp;
  assert.ok(!policy.includes("unsafe-eval"));
  for (const rule of ["script-src 'self'", "connect-src 'self' ipc: http://ipc.localhost", "object-src 'none'"]) {
    assert.ok(policy.includes(rule), `desktop policy lacks: ${rule}`);
  }
  const allowed = new Set(["core:default", "dialog:allow-open"]);
  for (const file of readdirSync("src-tauri/capabilities")) {
    if (!file.endsWith(".json")) continue;
    const capability = JSON.parse(readFileSync(`src-tauri/capabilities/${file}`, "utf8"));
    for (const permission of capability.permissions) {
      assert.ok(allowed.has(permission), `unexpected capability: ${permission}`);
    }
  }
});
