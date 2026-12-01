import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createCoauthWriter, CoauthConflict } from "../src/coauth.js";

function server(handler) {
  return new Promise((resolve) => {
    const srv = http.createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      const json = body ? JSON.parse(body) : {};
      const out = await handler(req, json);
      res.writeHead(out.status, { "content-type": "application/json" });
      res.end(JSON.stringify(out.body ?? {}));
    });
    srv.listen(0, "127.0.0.1", () => resolve({ srv, url: `http://127.0.0.1:${srv.address().port}/coauth` }));
  });
}

test("requires a host token and doc session", () => {
  assert.throws(() => createCoauthWriter({ endpoint: "http://x", token: "", docSessionId: "d" }), /token/);
  assert.throws(() => createCoauthWriter({ endpoint: "http://x", token: "t" }), /docSessionId/);
});

test("sends incremental batches with auth and never a document body", async () => {
  const seen = [];
  const { srv, url } = await server(async (req, json) => {
    seen.push({ url: req.url, auth: req.headers.authorization, json });
    return { status: 200, body: { seq: 1, knowledge: "k1" } };
  });
  try {
    const w = createCoauthWriter({ endpoint: url, token: "tok", docSessionId: "doc-1" });
    const r = await w.put([{ kind: "cell.set", sheet: "Sheet1", address: "A1", values: [[7]] }]);
    assert.equal(r.seq, 1);
    assert.equal(w.seq, 1);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].auth, "Bearer tok");
    assert.equal(seen[0].json.ops[0].values[0][0], 7);
    assert.equal(seen[0].json.base, 0);
    assert.ok(!("file" in seen[0].json) && !("content" in seen[0].json));
  } finally { srv.close(); }
});

test("409 returns the remote ops and advances the base", async () => {
  const { srv, url } = await server(async () => ({
    status: 409,
    body: { seq: 2, knowledge: "k2", ops: [{ kind: "cell.set", sheet: "Sheet1", address: "B2", values: [[9]] }] },
  }));
  try {
    const w = createCoauthWriter({ endpoint: url, token: "tok", docSessionId: "doc-2" });
    await assert.rejects(w.put([{ kind: "cell.set", sheet: "Sheet1", address: "A1", values: [[1]] }]), (e) => {
      assert.ok(e instanceof CoauthConflict);
      assert.equal(e.seq, 2);
      assert.equal(e.ops.length, 1);
      return true;
    });
    assert.equal(w.seq, 2);
  } finally { srv.close(); }
});

test("rejects empty or oversized batches before the network", async () => {
  let called = false;
  const { srv, url } = await server(async () => { called = true; return { status: 200, body: { seq: 1 } }; });
  try {
    const w = createCoauthWriter({ endpoint: url, token: "tok", docSessionId: "doc-3" });
    await assert.rejects(w.put([]), /non-empty/);
    await assert.rejects(w.put(Array.from({ length: 101 }, () => ({ kind: "x" }))), /at most/);
    assert.equal(called, false);
  } finally { srv.close(); }
});
