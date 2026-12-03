import test from "node:test";
import assert from "node:assert/strict";

async function config(env) {
  const names = ["VERCEL", "NEXT_PUBLIC_API_URL", "BACKEND_URL"];
  const previous = Object.fromEntries(names.map((key) => [key, process.env[key]]));
  try {
    for (const key of names) {
      if (env[key]) process.env[key] = env[key];
      else delete process.env[key];
    }
    return (await import(`../next.config.mjs?${++config.version}`)).default;
  } finally {
    for (const key of names) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
}
config.version = 0;

test("Vercel diagnostics and CSP use the same origin as the client", async () => {
  const cfg = await config({ VERCEL: "1", NEXT_PUBLIC_API_URL: "https://api.example.org/" });
  assert.equal(cfg.env.NEXT_PUBLIC_API_URL, "https://api.example.org");
  assert.deepEqual(await cfg.rewrites(), [
    { source: "/__diag/backend-health", destination: "https://api.example.org/health" },
  ]);
  const csp = (await cfg.headers())[0].headers.find(({key}) => key === "Content-Security-Policy");
  assert.ok(csp.value.includes("connect-src 'self' https://api.example.org;"));
  assert.ok(!csp.value.includes("replit.app"));
});

test("local diagnostics and all proxies use the same local server", async () => {
  const cfg = await config({ BACKEND_URL: "http://127.0.0.1:8787/" });
  assert.equal(cfg.env.NEXT_PUBLIC_API_URL, "");
  const rules = await cfg.rewrites();
  assert.equal(rules.length, 4);
  assert.ok(rules.every(({destination}) => destination.startsWith("http://127.0.0.1:8787/")));
});

test("Vercel rejects a non-origin or insecure backend override", async () => {
  await assert.rejects(config({ VERCEL: "1", NEXT_PUBLIC_API_URL: "https://api.example.org/health" }), /must be an origin/);
  await assert.rejects(config({ VERCEL: "1", NEXT_PUBLIC_API_URL: "http://api.example.org" }), /must be an origin/);
});
