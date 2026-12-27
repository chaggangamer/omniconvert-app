// Tests for hashing and secrets, against published test vectors.
import test from "node:test";
import assert from "node:assert/strict";

import { Crc32, Md5, Sha256, digestText, generateApiKey, generatePassword, hmacText, uuidV4 } from "../../src/lib/crypto.ts";
import { findTool } from "../../src/tools/registry.ts";

const context = (signal = new AbortController().signal) => ({ signal, progress: () => {}, lang: "en" });
const run = async (id, values) => await findTool(id).run(values, context());
const failure = (fn) => {
  try {
    fn();
    return null;
  } catch (error) {
    return error.text ? error.text.en : error.message;
  }
};
const encoder = new TextEncoder();

test("SHA-256 matches the FIPS vector and works chunked", async () => {
  assert.equal(await digestText("SHA-256", "abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  const chunked = new Sha256().update(encoder.encode("ab")).update(encoder.encode("c")).digest();
  assert.equal(chunked, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  const zeros = new Uint8Array(1_000_000);
  const expected = await crypto.subtle.digest("SHA-256", zeros);
  const streamed = new Sha256();
  for (let offset = 0; offset < zeros.length; offset += 100_000) {
    streamed.update(zeros.subarray(offset, offset + 100_000));
  }
  assert.equal(streamed.digest(), [...new Uint8Array(expected)].map((b) => b.toString(16).padStart(2, "0")).join(""));
});

test("MD5 matches the RFC vectors", () => {
  assert.equal(new Md5().digest(), "d41d8cd98f00b204e9800998ecf8427e");
  assert.equal(new Md5().update(encoder.encode("abc")).digest(), "900150983cd24fb0d6963f7d28e17f72");
  assert.equal(
    new Md5().update(encoder.encode("The quick brown fox jumps over the lazy dog")).digest(),
    "9e107d9d372bb6826bd81d3542a419d6");
});

test("CRC-32 matches the standard check value", () => {
  assert.equal(new Crc32().update(encoder.encode("123456789")).digest(), "cbf43926");
});

test("HMAC-SHA-256 matches the published vector", async () => {
  assert.equal(
    await hmacText("SHA-256", "key", "The quick brown fox jumps over the lazy dog"),
    "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8");
});

test("UUIDs are v4-shaped and unique", () => {
  const pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const seen = new Set();
  for (let index = 0; index < 50; index += 1) {
    const value = uuidV4();
    assert.match(value, pattern);
    seen.add(value);
  }
  assert.equal(seen.size, 50);
});

test("passwords honour length, sets and the entropy maths", () => {
  const plain = generatePassword({ length: 12, lower: true, upper: false, digits: true, symbols: false, avoidAmbiguous: false });
  assert.equal(plain.password.length, 12);
  assert.match(plain.password, /^[a-z0-9]+$/);
  const pool = 26 + 10;
  assert.equal(plain.entropyBits, Math.round(12 * Math.log2(pool) * 10) / 10);
  const clear = generatePassword({ length: 12, lower: true, upper: true, digits: false, symbols: false, avoidAmbiguous: true });
  assert.doesNotMatch(clear.password, /[Il1O0o]/);
  assert.match(failure(() => generatePassword({ length: 0, lower: true, upper: false, digits: false, symbols: false, avoidAmbiguous: false })), /between 1 and 4096/);
  assert.match(failure(() => generatePassword({ length: 8, lower: false, upper: false, digits: false, symbols: false, avoidAmbiguous: false })), /one character set/);
});

test("API keys carry the prefix and the requested shape", () => {
  const hexKey = generateApiKey("sk_live", "hex32");
  assert.match(hexKey, /^sk_live_[0-9a-f]{32}$/);
  assert.match(generateApiKey("", "uuid"), /^[0-9a-f-]{36}$/);
  assert.match(generateApiKey("my app!", "base62"), /^myapp_[A-Za-z0-9]{32}$/);
});

test("secret tool run functions are wired, streaming and cancellable", async () => {
  const hashed = await run("hash-text", { text: "abc", algorithm: "SHA-256", output: "hex" });
  assert.equal(hashed.text, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal((await run("uuid", { count: 3 })).text.split("\n").length, 3);
  const file = new File([encoder.encode("123456789")], "check.txt");
  let sawProgress = false;
  const hashedFile = await findTool("hash-file").run({ file, hash: "crc32" }, {
    signal: new AbortController().signal,
    progress: (fraction) => { if (fraction === 1) sawProgress = true; },
    lang: "en",
  });
  assert.equal(hashedFile.text, "cbf43926");
  assert.equal(hashedFile.fileName, "check.txt.hash.txt");
  assert.ok(sawProgress);
  const stopped = new AbortController();
  stopped.abort();
  await assert.rejects(
    findTool("hash-file").run({ file, hash: "crc32" }, { signal: stopped.signal, progress: () => {}, lang: "en" }),
    /abort/i,
  );
  const password = await run("password", { length: 16, lower: true, upper: true, digits: true, symbols: true, clear: false });
  assert.equal(password.text.split("\n")[0].length, 16);
});

// ---- jwt-sign and aes-crypt (round 2, batch 3) ----

const rejectRun = async (id, values) => {
  try {
    await findTool(id).run(values, context());
    return null;
  } catch (error) {
    return error.text ? error.text.en : error.message;
  }
};
const b64urlDecode = (part) =>
  Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");

test("jwt-sign produces a verifiable HS256 token with unpadded base64url", async () => {
  const token = await run("jwt-sign", {
    header: '{"alg":"HS256","typ":"JWT"}',
    payload: '{"sub":"u1","exp":1900000000,"roles":["a","b"]}',
    secret: "s3cret-key",
    algorithm: "HS256",
  });
  const [head, body, signature] = token.text.split(".");
  assert.equal(token.text.split(".").length, 3, "compact JWS shape");
  assert.ok(!token.text.includes("=") && !token.text.includes("+") && !token.text.includes("/"),
    "base64url alphabet, no padding");
  assert.deepEqual(JSON.parse(b64urlDecode(head)), { alg: "HS256", typ: "JWT" });
  assert.deepEqual(JSON.parse(b64urlDecode(body)), { sub: "u1", exp: 1900000000, roles: ["a", "b"] });
  const key = await crypto.subtle.importKey("raw", encoder.encode("s3cret-key"),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = Buffer.from(await crypto.subtle.sign("HMAC", key, encoder.encode(`${head}.${body}`)))
    .toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  assert.equal(signature, expected, "signature matches an independent HMAC computation");
});

test("jwt-sign fills the header from the chosen algorithm and rejects bad input", async () => {
  const token = await run("jwt-sign", {
    header: "", payload: '{"sub":"u2"}', secret: "k", algorithm: "HS384",
  });
  assert.deepEqual(JSON.parse(b64urlDecode(token.text.split(".")[0])), { alg: "HS384", typ: "JWT" });
  assert.match(await rejectRun("jwt-sign", { payload: "{bad", secret: "k" }), /payload/i);
  assert.match(await rejectRun("jwt-sign", { payload: '{"sub":"u"}', header: "[]", secret: "k" }), /header/i);
  assert.match(await rejectRun("jwt-sign", { payload: '{"sub":"u"}', secret: "  " }), /secret/i);
  assert.match(await rejectRun("jwt-sign", { payload: "3", secret: "k" }), /payload/i);
});

test("aes-crypt round-trips with the header carrying the parameters", async () => {
  const enc = await run("aes-crypt", {
    mode: "encrypt", text: "hello world", password: "correct horse", iterations: 150000,
  });
  const [headerLine, blob] = enc.text.split("\n");
  assert.match(headerLine, /^OMNICONVERT-AES-GCM v1 pbkdf2-sha256 150000$/, "header states scheme and cost");
  const raw = Buffer.from(blob, "base64");
  assert.ok(raw.length > 16 + 12 + 12, "blob holds salt, iv and ciphertext");
  const dec = await run("aes-crypt", {
    mode: "decrypt", text: enc.text, password: "correct horse", iterations: 150000,
  });
  assert.equal(dec.text, "hello world");
  const unicode = await run("aes-crypt", { mode: "encrypt", text: "नमस्ते दुनिया", password: "p", iterations: 150000 });
  assert.equal((await run("aes-crypt", { mode: "decrypt", text: unicode.text, password: "p" })).text, "नमस्ते दुनिया");
});

test("aes-crypt rejects a wrong password, tampering and foreign input", async () => {
  const enc = await run("aes-crypt", {
    mode: "encrypt", text: "top secret", password: "right", iterations: 150000,
  });
  assert.match(await rejectRun("aes-crypt", { mode: "decrypt", text: enc.text, password: "wrong" }),
    /wrong password|corrupt/i);
  const blob = enc.text.split("\n")[1];
  const tampered = blob.slice(0, 20) + (blob[20] === "A" ? "B" : "A") + blob.slice(21);
  assert.match(await rejectRun("aes-crypt", { mode: "decrypt", text: `${enc.text.split("\n")[0]}\n${tampered}`, password: "right" }),
    /wrong password|corrupt/i);
  assert.match(await rejectRun("aes-crypt", { mode: "decrypt", text: "Zm9vYmFy", password: "right" }),
    /not an OmniConvert/i);
  assert.match(await rejectRun("aes-crypt", { mode: "decrypt", text: "OMNICONVERT-AES-GCM v1 pbkdf2-sha256 200000\nnot-base64!!", password: "r" }),
    /base64|corrupt/i);
  assert.match(await rejectRun("aes-crypt", { mode: "encrypt", text: "x", password: "", iterations: 150000 }),
    /password/i);
  assert.match(await rejectRun("aes-crypt", { mode: "encrypt", text: "x", password: "p", iterations: 1000 }),
    /150000/i);
  assert.match(await rejectRun("aes-crypt", { mode: "encrypt", text: "  ", password: "p", iterations: 150000 }),
    /text/i);
});
