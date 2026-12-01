#!/usr/bin/env node
// Development relay for the collaboration add-in. In-memory only, no dependencies.
//
// Wire protocol (see README.md):
//   POST /api/join  {v, doc, client, name}        -> {v, doc, seq, peers}
//   POST /api/ops   {v, doc, author, base, ops}   -> {seq} | 409 {error, seq, ops}
//   GET  /api/poll?doc&client&since[&wait]        -> {v, seq, ops, peers}
//
// Every document is an independent session with a monotonic seq. A batch is
// accepted only when its `base` equals the current seq, which is what makes the
// client-side single rebase in relay-client.js meaningful.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { MAX_BODY_BYTES, PROTOCOL_VERSION, validateJoin, validateOps } from "./src/protocol.js";

export const POLL_TIMEOUT_MS = 250;
export const MAX_REQUEST_BYTES = MAX_BODY_BYTES * 4;
export const MAX_SESSIONS = 64;
export const MAX_PEERS = 64;
export const PEER_TTL_MS = 30_000;

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "600",
};

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function send(res, status, body, headers = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...CORS_HEADERS,
    ...headers,
  });
  res.end(payload);
}

function readJson(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_REQUEST_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (tooLarge) return resolve({ status: 413, error: "request body too large" });
      try {
        resolve({ body: JSON.parse(Buffer.concat(chunks).toString("utf8")) });
      } catch {
        resolve({ status: 400, error: "invalid JSON body" });
      }
    });
    req.on("error", () => resolve({ status: 400, error: "request aborted" }));
  });
}

function newSession() {
  return { seq: 0, batches: [], peers: new Map(), waiters: new Set(), touched: Date.now() };
}

function touchPeer(session, client, name) {
  if (!client) return;
  const now = Date.now();
  const existing = session.peers.get(client);
  if (!existing && session.peers.size >= MAX_PEERS) {
    // Drop the least recently seen peer rather than growing without bound.
    let oldest = null;
    for (const [id, peer] of session.peers) if (!oldest || peer.lastSeen < oldest.lastSeen) oldest = { id, ...peer };
    if (oldest) session.peers.delete(oldest.id);
  }
  const next = { client, name: name || existing?.name || client, lastSeen: now };
  session.peers.delete(client); // re-insert so Map order tracks recency
  session.peers.set(client, next);
  session.touched = now;
}

function peersView(session, now = Date.now()) {
  return [...session.peers.values()]
    .filter((peer) => now - peer.lastSeen <= PEER_TTL_MS)
    .sort((a, b) => a.client.localeCompare(b.client))
    .map((peer) => ({ client: peer.client, name: peer.name, lastSeen: new Date(peer.lastSeen).toISOString() }));
}

function opsSince(session, since) {
  const out = [];
  for (const batch of session.batches) if (batch.seq > since) out.push(...batch.ops);
  return out;
}

function notifyWaiters(session) {
  for (const wake of [...session.waiters]) {
    try {
      wake();
    } catch {
      session.waiters.delete(wake);
    }
  }
}

function handleJoin(res, body, store, options) {
  const problem = validateJoin(body);
  if (problem) return send(res, 400, { error: problem });
  if (body.v !== PROTOCOL_VERSION) return send(res, 400, { error: `unsupported protocol version: ${body.v}` });

  let session = store.get(body.doc);
  if (!session) {
    if (store.size >= MAX_SESSIONS) {
      let oldest = null;
      for (const [doc, candidate] of store) if (!oldest || candidate.touched < oldest.session.touched) oldest = { doc, session: candidate };
      if (oldest) store.delete(oldest.doc);
    }
    session = newSession();
    store.set(body.doc, session);
  }
  touchPeer(session, body.client, body.name);
  options.log(`join doc=${body.doc} client=${body.client} name=${body.name} seq=${session.seq}`);
  send(res, 200, { v: PROTOCOL_VERSION, doc: body.doc, seq: session.seq, peers: peersView(session) });
}

function handleOps(res, body, store, options) {
  if (!body || typeof body !== "object") return send(res, 400, { error: "ops body must be an object" });
  if (body.v !== PROTOCOL_VERSION) return send(res, 400, { error: `unsupported protocol version: ${body.v}` });
  if (typeof body.doc !== "string" || body.doc.trim() === "") return send(res, 400, { error: "doc is required" });
  if (typeof body.author !== "string" || body.author.trim() === "") return send(res, 400, { error: "author is required" });
  if (!Number.isInteger(body.base) || body.base < 0) return send(res, 400, { error: "base must be a non-negative integer" });

  const session = store.get(body.doc);
  if (!session) return send(res, 404, { error: "unknown document session; join first" });

  const problem = validateOps(body.ops);
  if (problem) return send(res, 400, { error: problem });

  if (body.base !== session.seq) {
    return send(res, 409, { error: "stale base", seq: session.seq, ops: opsSince(session, body.base) });
  }

  const seq = ++session.seq;
  session.batches.push({ seq, ops: body.ops });
  touchPeer(session, body.author);
  options.log(`ops doc=${body.doc} author=${body.author} seq=${seq} count=${body.ops.length}`);
  notifyWaiters(session);
  send(res, 200, { v: PROTOCOL_VERSION, seq });
}

function handlePoll(req, res, url, store) {
  const doc = url.searchParams.get("doc");
  if (!doc) return send(res, 400, { error: "doc is required" });
  const session = store.get(doc);
  if (!session) return send(res, 404, { error: "unknown document session" });

  const rawSince = url.searchParams.get("since") ?? "0";
  const since = Number(rawSince);
  if (!Number.isInteger(since) || since < 0) return send(res, 400, { error: "since must be a non-negative integer" });

  const client = url.searchParams.get("client") || "";
  touchPeer(session, client);

  const rawWait = url.searchParams.get("wait");
  const parsedWait = rawWait === null ? POLL_TIMEOUT_MS : Number(rawWait);
  const waitMs = Number.isFinite(parsedWait) ? Math.max(0, Math.min(parsedWait, POLL_TIMEOUT_MS)) : POLL_TIMEOUT_MS;

  const reply = () =>
    send(res, 200, { v: PROTOCOL_VERSION, seq: session.seq, ops: opsSince(session, since), peers: peersView(session) });

  if (opsSince(session, since).length > 0 || waitMs === 0) return reply();

  let finished = false;
  let timer = null;
  const cleanup = () => {
    finished = true;
    clearTimeout(timer);
    session.waiters.delete(wake);
  };
  const finish = () => {
    if (finished) return;
    cleanup();
    if (!res.writableEnded && !res.destroyed) reply();
  };
  const wake = () => {
    if (finished) return;
    if (opsSince(session, since).length > 0) finish();
  };

  session.waiters.add(wake);
  timer = setTimeout(finish, waitMs);
  res.on("close", () => {
    if (finished) return;
    cleanup();
  });
}

async function serveStatic(req, res, url, root) {
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { error: "method not allowed" });
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return send(res, 400, { error: "bad path" });
  }
  if (pathname === "/") pathname = "/taskpane.html";
  const relativePath = pathname.replace(/^[/\\]+/, "");
  const target = resolve(root, relativePath);
  const rootWithSep = root.endsWith(sep) ? root : root + sep;
  if (target !== root && !target.startsWith(rootWithSep)) return send(res, 403, { error: "path escapes static root" });
  try {
    const bytes = await readFile(target);
    res.writeHead(200, {
      "content-type": MIME[extname(target).toLowerCase()] || "application/octet-stream",
      "cache-control": "no-store",
      ...CORS_HEADERS,
    });
    res.end(req.method === "HEAD" ? undefined : bytes);
  } catch {
    send(res, 404, { error: "not found" });
  }
}

/**
 * Start a relay.
 * @returns {Promise<{server: import("node:http").Server, url: string, close: () => Promise<void>, sessions: Map<string, unknown>}>}
 */
export async function createRelayServer({ port = 0, host = "127.0.0.1", staticDir = null, log = () => {} } = {}) {
  const store = new Map();
  const options = { log };
  const staticRoot = staticDir ? resolve(staticDir) : null;

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://relay.local");
    try {
      if (req.method === "OPTIONS") {
        res.writeHead(204, CORS_HEADERS);
        return res.end();
      }

      if (url.pathname === "/api/join" && req.method === "POST") {
        const read = await readJson(req);
        if (read.error) return send(res, read.status, { error: read.error });
        return handleJoin(res, read.body, store, options);
      }
      if (url.pathname === "/api/ops" && req.method === "POST") {
        const read = await readJson(req);
        if (read.error) return send(res, read.status, { error: read.error });
        return handleOps(res, read.body, store, options);
      }
      if (url.pathname === "/api/poll" && req.method === "GET") return handlePoll(req, res, url, store);

      if (staticRoot && req.method !== "POST") return serveStatic(req, res, url, staticRoot);

      send(res, 404, { error: "not found" });
    } catch (error) {
      if (!res.headersSent) send(res, 500, { error: String(error?.message || error) });
      else res.destroy();
    }
  });

  server.on("clientError", (_error, socket) => {
    if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.removeListener("error", reject);
      resolve();
    });
  });

  const address = server.address();
  const boundPort = typeof address === "object" && address ? address.port : port;
  const displayHost = host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host;
  const url = `http://${displayHost}:${boundPort}`;

  const close = () =>
    new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections?.();
    });

  return { server, url, close, sessions: store };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const args = process.argv.slice(2);
  const flag = (name, fallback) => {
    const index = args.indexOf(`--${name}`);
    return index === -1 ? fallback : args[index + 1];
  };
  const port = Number(flag("port", process.env.PORT || 8787));
  const host = flag("host", "127.0.0.1");
  const staticDir = flag("static", null);

  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`invalid --port: ${flag("port", "")}`);
    process.exit(2);
  }

  const relay = await createRelayServer({
    port,
    host,
    staticDir,
    log: (line) => console.log(`[relay] ${line}`),
  });
  console.log(`collab relay listening on ${relay.url}`);
  if (staticDir) console.log(`serving task pane from ${staticDir}`);
  else console.log(`task pane + relay in one origin: re-run with --static "${process.cwd()}"`);

  const shutdown = async () => {
    console.log("shutting down");
    await relay.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
