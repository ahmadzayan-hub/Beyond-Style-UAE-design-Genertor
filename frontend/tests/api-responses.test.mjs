import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

// Exercise the exported API functions, including their fetch and storage
// behavior, without a running backend or a different JSON parser in the test.
const source = readFileSync(new URL("../lib/api.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

function client(response) {
  const storage = new Map([["bs_session_token", "synthetic-session"]]);
  const requests = [];
  const module = { exports: {} };
  const context = vm.createContext({
    module,
    exports: module.exports,
    process: { env: {} },
    fetch: async (url, options) => { requests.push({ url, options }); return response; },
    sessionStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
  });
  new vm.Script(compiled, { filename: "api.ts" }).runInContext(context);
  return { api: module.exports, storage, requests };
}

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "X-Request-ID": "synthetic-request" },
});

test("candidate resumption accepts the endpoint's array response", async () => {
  const rows = [{ candidate_id: "synthetic-candidate", diversity_rank: 1, name: "بشير" }];
  const { api, requests } = client(json(rows));
  assert.deepEqual(await api.listCandidates("synthetic-design"), rows);
  assert.equal(requests[0].url, "/api/designs/synthetic-design/candidates");
  assert.equal(requests[0].options.headers["X-Session-Token"], "synthetic-session");
});

test("an empty candidate array remains valid", async () => {
  const { api } = client(json([]));
  assert.deepEqual(await api.listCandidates("synthetic-design"), []);
});

test("candidate resumption rejects an unexpected successful object", async () => {
  const { api } = client(json({ placeholder: true }));
  await assert.rejects(api.listCandidates("synthetic-design"), (error) =>
    error instanceof api.ApiError && error.code === "BACKEND_UNAVAILABLE");
});

test("createDesign still rejects an unexpected array without writing identity", async () => {
  const { api, storage } = client(json([{ design_id: "not-a-valid-design-response" }]));
  await assert.rejects(api.createDesign("بشير"), (error) =>
    error instanceof api.ApiError && error.code === "BACKEND_UNAVAILABLE");
  assert.equal(storage.get("bs_session_token"), "synthetic-session");
  assert.equal(storage.has("bs_design_id"), false);
});

for (const method of ["listCandidates", "createDesign"]) {
  test(`${method} preserves an HTTP error instead of accepting its payload`, async () => {
    const { api } = client(json({ detail: "Synthetic service failure", error_code: "BACKEND_UNAVAILABLE" }, 503));
    await assert.rejects(api[method]("synthetic"), (error) =>
      error instanceof api.ApiError && error.status === 503 && error.code === "BACKEND_UNAVAILABLE" &&
      error.requestId === "synthetic-request" && error.message === "Synthetic service failure");
  });

  test(`${method} rejects a 200 HTML hosting placeholder`, async () => {
    const { api, storage } = client(new Response("<html>Hosting placeholder</html>", {
      status: 200, headers: { "Content-Type": "text/html" },
    }));
    await assert.rejects(api[method]("synthetic"), (error) =>
      error instanceof api.ApiError && error.code === "BACKEND_UNAVAILABLE");
    assert.equal(storage.has("bs_design_id"), false);
  });
}
