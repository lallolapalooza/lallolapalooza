import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createRelayServer, POLL_TIMEOUT_MS } from "../dev-relay.mjs";
import { CollabClient } from "../src/relay-client.js";

function recorder() {
  const ops = [];
  return {
    ops,
    adapter: {
      async applyRemote(op) {
        ops.push(op);
      },
    },
  };
}

async function relayFor(t) {
  const relay = await createRelayServer();
  t.after(async () => {
    await relay.close();
  });
  return relay;
}

function client(relay, doc, id, name, adapter) {
  return new CollabClient({ url: relay.url, doc, client: id, name, adapter });
}

test("two clients converge: A publishes a cell.set, B applies it", async (t) => {
  const relay = await relayFor(t);
  const a = recorder();
  const b = recorder();
  const ca = client(relay, "book-1", "a", "Ana", a.adapter);
  const cb = client(relay, "book-1", "b", "Ben", b.adapter);

  await ca.join();
  await cb.join();
  assert.equal(ca.seq, 0);

  const op = { kind: "cell.set", sheet: "Sheet1", address: "A1", values: [["hello"]] };
  await ca.publish([op]);
  assert.equal(ca.seq, 1);

  await cb.pollOnce();
  assert.equal(cb.seq, 1);
  assert.deepEqual(b.ops, [op]);

  await cb.pollOnce();
  assert.equal(b.ops.length, 1, "an unchanged document must not replay ops");
});

test("stale base returns 409, client applies missing ops and retries once", async (t) => {
  const relay = await relayFor(t);
  const a = recorder();
  const b = recorder();
  const ca = client(relay, "book-2", "a", "Ana", a.adapter);
  const cb = client(relay, "book-2", "b", "Ben", b.adapter);
  await ca.join();
  await cb.join();

  const fromB = { kind: "cell.set", address: "B2", values: [[42]] };
  const fromA = { kind: "cell.set", address: "A1", values: [["late"]] };

  await cb.publish([fromB]);
  assert.deepEqual(a.ops, [], "publish does not echo to its author");

  await ca.publish([fromA]);
  assert.equal(ca.seq, 2, "cas attempted base 0, got 409, rebased to 1, retried");
  assert.deepEqual(a.ops, [fromB], "the rebase applied the op it had missed");

  await cb.pollOnce();
  assert.equal(cb.seq, 2);
  assert.deepEqual(b.ops, [fromA]);
});

test("presence lists both peers with lastSeen timestamps", async (t) => {
  const relay = await relayFor(t);
  const ca = client(relay, "book-3", "a", "Ana", recorder().adapter);
  const cb = client(relay, "book-3", "b", "Ben", recorder().adapter);

  await ca.join();
  await cb.join();

  assert.deepEqual(
    cb.peers.map((peer) => peer.name).sort(),
    ["Ana", "Ben"],
    "join response already includes both peers",
  );

  await ca.pollOnce();
  assert.deepEqual(ca.peers.map((peer) => peer.name).sort(), ["Ana", "Ben"]);
  assert.deepEqual(ca.peers.map((peer) => peer.client).sort(), ["a", "b"]);
  for (const peer of ca.peers) {
    assert.equal(typeof peer.lastSeen, "string");
    assert.ok(Number.isFinite(Date.parse(peer.lastSeen)));
  }
});

test("long poll wakes as soon as a peer publishes", async (t) => {
  const relay = await relayFor(t);
  const a = recorder();
  const ca = client(relay, "book-4", "a", "Ana", a.adapter);
  const cb = client(relay, "book-4", "b", "Ben", recorder().adapter);
  await ca.join();
  await cb.join();

  const started = Date.now();
  const pending = ca.pollOnce();
  await new Promise((resolve) => setTimeout(resolve, 30));
  await cb.publish([{ kind: "text.insert", text: "hi" }]);
  await pending;
  const elapsed = Date.now() - started;

  assert.equal(ca.seq, 1);
  assert.deepEqual(a.ops, [{ kind: "text.insert", text: "hi" }]);
  assert.ok(elapsed < POLL_TIMEOUT_MS, `expected wake under ${POLL_TIMEOUT_MS}ms, took ${elapsed}ms`);
});

test("relay rejects bad joins, oversized batches, and unknown sessions", async (t) => {
  const relay = await relayFor(t);
  const post = (path, body) =>
    fetch(`${relay.url}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });

  const badJoin = await post("/api/join", { v: 1, doc: "book-5" });
  assert.equal(badJoin.status, 400);
  assert.match((await badJoin.json()).error, /client is required/);

  const badVersion = await post("/api/join", { v: 99, doc: "book-5", client: "a", name: "Ana" });
  assert.equal(badVersion.status, 400);
  assert.match((await badVersion.json()).error, /protocol version/);

  const joined = await post("/api/join", { v: 1, doc: "book-5", client: "a", name: "Ana" });
  assert.equal(joined.status, 200);

  const tooMany = Array.from({ length: 101 }, (_, index) => ({ kind: "cell.set", address: `A${index}`, values: [[index]] }));
  const overCount = await post("/api/ops", { v: 1, doc: "book-5", author: "a", base: 0, ops: tooMany });
  assert.equal(overCount.status, 400);
  assert.match((await overCount.json()).error, /at most 100/);

  const oversized = await post("/api/ops", {
    v: 1,
    doc: "book-5",
    author: "a",
    base: 0,
    ops: [{ kind: "text.insert", text: "x".repeat(100_000) }],
  });
  assert.equal(oversized.status, 400);
  assert.match((await oversized.json()).error, /too large/);

  const garbage = await post("/api/ops", "{not json");
  assert.equal(garbage.status, 400);
  assert.match((await garbage.json()).error, /invalid JSON/);

  const unknownPoll = await fetch(`${relay.url}/api/poll?doc=missing&client=a&since=0&wait=0`);
  assert.equal(unknownPoll.status, 404);

  const staleButValid = await post("/api/ops", {
    v: 1,
    doc: "book-5",
    author: "a",
    base: 7,
    ops: [{ kind: "cell.clear", address: "A1" }],
  });
  assert.equal(staleButValid.status, 409);
  const conflict = await staleButValid.json();
  assert.equal(conflict.seq, 0);
  assert.deepEqual(conflict.ops, []);
});

test("CORS preflight is answered for the task pane origin", async (t) => {
  const relay = await relayFor(t);
  const response = await fetch(`${relay.url}/api/ops`, {
    method: "OPTIONS",
    headers: { origin: "https://localhost:8443", "access-control-request-method": "POST" },
  });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.match(response.headers.get("access-control-allow-methods") || "", /POST/);
});

test("stored fetch is invoked with a Window/global receiver (Chrome Illegal invocation)", async (t) => {
  const originalFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = function chromeLikeFetch(url) {
    if (this !== globalThis) {
      throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
    }
    const target = String(url);
    seen.push(target);
    return Promise.resolve({
      status: 200,
      json: async () =>
        target.includes("/api/join") ? { v: 1, seq: 0, peers: [] } : { v: 1, seq: 0, ops: [], peers: [] },
    });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const client = new CollabClient({
    url: "http://relay.invalid",
    doc: "book-chrome",
    client: "c",
    name: "Chrome",
    adapter: { applyRemote: async () => {} },
  });

  await client.join();
  await client.pollOnce();

  assert.equal(seen.length, 2, "join and poll both used the stored fetch");
  assert.match(seen[0], /\/api\/join$/);
  assert.match(seen[1], /\/api\/poll\?/);
});

test("static mode serves the pane from its root and refuses traversal", async (t) => {
  const relay = await createRelayServer({ staticDir: fileURLToPath(new URL("..", import.meta.url)) });
  t.after(async () => {
    await relay.close();
  });

  const pane = await fetch(`${relay.url}/`);
  assert.equal(pane.status, 200);
  assert.match(pane.headers.get("content-type") || "", /text\/html/);
  assert.match(await pane.text(), /GridCraft Collab/);

  const script = await fetch(`${relay.url}/taskpane.js`);
  assert.equal(script.status, 200);
  assert.match(script.headers.get("content-type") || "", /javascript/);

  const escape = await fetch(`${relay.url}/..%2F..%2Fpackage.json`);
  assert.equal(escape.status, 403);
});
