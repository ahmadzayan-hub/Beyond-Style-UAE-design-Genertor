import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import nextConfig from "../next.config.mjs";

// Compile the dependency-free protocol module with the project's pinned TS.
// No test-only implementation or extra package is substituted for the code.
const source = await readFile(new URL("../lib/shopifyEmbed.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
}).outputText;
const protocol = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);
const { acceptEmbedInit, embedLanguage, embedStatusMessage, embedHeightMessage,
  isReadyResponse, hasUsableSessionStorage, SHOPIFY_PARENT_ORIGINS } = protocol;
const nonce = "5ec2bc26-8274-4e61-b093-57d1c64b18b2";
const init = { type: "beyondstyle:embed:init", version: 1, channel: nonce };
const origin = "https://www.beyondstyle.ae";

test("only the three exact connected-shop origins may initiate a frame", () => {
  assert.deepEqual([...SHOPIFY_PARENT_ORIGINS], [
    "https://beyondstyle.ae", "https://www.beyondstyle.ae", "https://1jd1cv-mr.myshopify.com",
  ]);
  for (const valid of SHOPIFY_PARENT_ORIGINS) {
    assert.deepEqual(acceptEmbedInit(init, valid, true, null), { origin: valid, channel: nonce });
  }
  for (const invalid of [
    "null", "*", "http://www.beyondstyle.ae", "https://www.beyondstyle.ae.evil.test",
    "https://evil.test/beyondstyle.ae", "https://another-shop.myshopify.com",
    "https://admin.shopify.com", "https://www.beyondstyle.ae:444", `${origin}/`,
  ]) assert.equal(acceptEmbedInit(init, invalid, true, null), null, invalid);
  assert.equal(acceptEmbedInit(init, origin, false, null), null, "another frame is not the parent");
});

test("init rejects altered protocol and pins the origin plus channel for this load", () => {
  const pinned = acceptEmbedInit(init, origin, true, null);
  assert.deepEqual(acceptEmbedInit(init, origin, true, pinned), pinned);
  for (const invalid of [
    null, [], "ready", { ...init, version: "1" }, { ...init, version: 2 },
    { ...init, type: "beyondstyle:embed:ready" }, { ...init, channel: "short" },
    { ...init, channel: "x".repeat(129) }, { ...init, channel: "token?secret=value" },
    { ...init, customer: "must never be accepted" },
  ]) assert.equal(acceptEmbedInit(invalid, origin, true, null), null);
  assert.equal(acceptEmbedInit({ ...init, channel: "different_valid_nonce" }, origin, true, pinned), null);
  assert.equal(acceptEmbedInit(init, "https://beyondstyle.ae", true, pinned), null);
});

test("outgoing messages carry only the version, nonce, status and bounded height", () => {
  const channel = { origin, channel: nonce, token: "private", design_id: "private", customer: "private" };
  assert.deepEqual(embedStatusMessage(channel, "beyondstyle:embed:ready"), {
    type: "beyondstyle:embed:ready", version: 1, channel: nonce,
  });
  assert.deepEqual(embedStatusMessage(channel, "beyondstyle:embed:unavailable"), {
    type: "beyondstyle:embed:unavailable", version: 1, channel: nonce,
  });
  for (const [input, expected] of [[0, 480], [479, 480], [600.1, 601], [1e9, 2400], [NaN, 480], [Infinity, 480]]) {
    assert.deepEqual(embedHeightMessage(channel, input), {
      type: "beyondstyle:embed:height", version: 1, channel: nonce, height: expected,
    });
  }
});

test("readiness refuses an error HTTP status, HTML, partial readiness and arbitrary truthy bodies", () => {
  assert.equal(isReadyResponse(200, { status: "ready", checks: {} }), true);
  for (const [status, body] of [
    [503, { status: "ready" }], [204, { status: "ready" }], [200, { status: "not_ready" }],
    [200, { ready: true }], [200, "ready"], [200, "<html>login</html>"], [200, null], [200, []],
  ]) assert.equal(isReadyResponse(status, body), false);
});

test("session storage probe does not read, replace or remove existing sessions", () => {
  const values = new Map([["bs_session_token", "existing-session"], ["bs_design_id", "existing-design"]]);
  const calls = [];
  const storage = {
    getItem: (key) => { calls.push(["get", key]); return values.get(key) ?? null; },
    setItem: (key, value) => { calls.push(["set", key]); values.set(key, value); },
    removeItem: (key) => { calls.push(["remove", key]); values.delete(key); },
  };
  assert.equal(hasUsableSessionStorage(() => storage, () => nonce), true);
  assert.deepEqual([...values], [["bs_session_token", "existing-session"], ["bs_design_id", "existing-design"]]);
  assert.ok(calls.every(([, key]) => key === `bs_embed_probe_${nonce}`));
  assert.equal(hasUsableSessionStorage(() => { throw new Error("denied"); }, () => nonce), false);
  assert.equal(hasUsableSessionStorage(() => ({ ...storage, setItem: () => { throw new Error("quota"); } }), () => nonce), false);
  values.set(`bs_embed_probe_${nonce}`, "do-not-touch");
  assert.equal(hasUsableSessionStorage(() => storage, () => nonce), false);
  assert.equal(values.get(`bs_embed_probe_${nonce}`), "do-not-touch");
});

test("only the safe language parameter is consumed", () => {
  assert.equal(embedLanguage("?lang=en&origin=https://evil.test&design=private"), "en");
  for (const query of ["", "?lang=ar", "?lang=EN", "?lang=javascript:alert(1)", "?origin=https://evil.test"]) {
    assert.equal(embedLanguage(query), "ar");
  }
});

test("only the exact customer embed route relaxes framing; staff and other pages keep DENY", async () => {
  const require = createRequire(import.meta.url);
  const { pathToRegexp } = require("next/dist/compiled/path-to-regexp");
  const rules = await nextConfig.headers();
  const headersFor = (path) => {
    const found = rules.filter((rule) => pathToRegexp(rule.source).test(path));
    assert.equal(found.length, 1, `header rules must be disjoint for ${path}`);
    return Object.fromEntries(found[0].headers.map(({ key, value }) => [key.toLowerCase(), value]));
  };
  for (const path of ["/", "/admin", "/workshop", "/me", "/approve/token", "/styles", "/embed/admin", "/embedding"]) {
    const headers = headersFor(path);
    assert.equal(headers["x-frame-options"], "DENY", path);
    assert.ok(headers["content-security-policy"].includes("frame-ancestors 'none'"), path);
  }
  for (const path of ["/embed", "/embed/"]) {
    const headers = headersFor(path);
    assert.equal(headers["x-frame-options"], undefined);
    const ancestors = headers["content-security-policy"].split("; ").find((directive) => directive.startsWith("frame-ancestors "));
    assert.equal(ancestors, `frame-ancestors ${SHOPIFY_PARENT_ORIGINS.join(" ")}`);
    assert.equal(headers["x-content-type-options"], "nosniff");
    assert.ok(headers["permissions-policy"].includes("payment=()"));
  }
});
