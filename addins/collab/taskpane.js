// Task pane controller: joins the relay for one document session, publishes the
// current Office selection, and applies remote ops through the adapter.
// Loads without Office.js (plain browser harness) and reports the limitation
// instead of pretending edits were applied.

import { CollabClient } from "./src/relay-client.js";
import { createAdapter } from "./src/office-adapter.js";

const params = new URLSearchParams(location.search);

const els = {
  host: document.getElementById("host-label"),
  relay: document.getElementById("relay"),
  doc: document.getElementById("doc"),
  name: document.getElementById("name"),
  connect: document.getElementById("connect"),
  disconnect: document.getElementById("disconnect"),
  share: document.getElementById("share"),
  demo: document.getElementById("demo"),
  remote: document.getElementById("remote"),
  peerCount: document.getElementById("peer-count"),
  presence: document.getElementById("presence"),
  status: document.getElementById("status"),
  error: document.getElementById("error"),
};

const state = {
  kind: null,
  client: null,
  adapter: null,
  id: newClientId(),
};

function newClientId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function suggestedName() {
  return `Guest ${Math.random().toString(36).slice(2, 6)}`;
}

function stored(key, fallback) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function persist(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode: defaults are still usable for this page load */
  }
}

function clock() {
  return new Date().toLocaleTimeString();
}

function fail(message) {
  els.error.textContent = message || "";
}

function setStatus(message) {
  els.status.textContent = message;
}

function describeOp(op) {
  if (!op || typeof op !== "object") return "an anonymous op";
  switch (op.kind) {
    case "cell.set":
      return `cell.set ${op.sheet || "active"}!${op.address || "?"}`;
    case "cell.clear":
      return `cell.clear ${op.address || "?"}`;
    case "text.insert":
      return `text.insert (${String(op.text ?? "").length} chars)`;
    default:
      return String(op.kind);
  }
}

function describeOps(ops) {
  const parts = ops.map(describeOp);
  return parts.length === 1 ? parts[0] : `${parts.length} ops (${parts.join(", ")})`;
}

function relative(iso) {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return "";
  const seconds = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (seconds < 5) return "now";
  if (seconds < 60) return `${seconds}s ago`;
  return `${Math.round(seconds / 60)}m ago`;
}

function renderPresence(peers) {
  const list = Array.isArray(peers) ? peers : [];
  els.peerCount.textContent = String(list.length);
  els.presence.replaceChildren();
  if (list.length === 0) {
    const item = document.createElement("li");
    item.className = "empty";
    item.textContent = "Nobody yet — connect another client to this document id.";
    els.presence.append(item);
    return;
  }
  for (const peer of list) {
    const item = document.createElement("li");
    const who = document.createElement("span");
    who.textContent = peer.name || peer.client || "unknown";
    if (peer.client === state.id) {
      item.classList.add("me");
      who.append(" (you)");
    }
    const seen = document.createElement("span");
    seen.className = "seen";
    seen.textContent = relative(peer.lastSeen);
    seen.title = peer.lastSeen || "";
    item.append(who, seen);
    els.presence.append(item);
  }
}

function noteRemote(op) {
  els.remote.textContent = `Applied ${describeOp(op)} from a peer at ${clock()}.`;
}

function makeRun(kind) {
  if (kind === "Excel" && typeof Excel !== "undefined" && typeof Excel.run === "function") return (cb) => Excel.run(cb);
  if (kind === "Word" && typeof Word !== "undefined" && typeof Word.run === "function") return (cb) => Word.run(cb);
  return null;
}

function detectKind(host) {
  if (typeof Excel !== "undefined" && typeof Excel.run === "function") return "Excel";
  if (typeof Word !== "undefined" && typeof Word.run === "function") return "Word";
  if (/excel|workbook/i.test(host)) return "Excel";
  if (/word|document/i.test(host)) return "Word";
  return null;
}

function buildAdapter() {
  if (!state.kind) {
    return {
      kind: "none",
      async getSelection() {
        throw new Error("Office.js is not loaded; open this pane inside Excel or Word to share a selection.");
      },
      async applyRemote(op) {
        if (!state.client) return;
        els.remote.textContent = `Received ${describeOp(op)} at ${clock()}; not applied because Office.js is absent.`;
      },
    };
  }
  const base = createAdapter({ kind: state.kind, run: makeRun(state.kind) });
  return {
    kind: base.kind,
    getSelection: () => base.getSelection(),
    async applyRemote(op) {
      if (!state.client) return;
      await base.applyRemote(op);
      noteRemote(op);
    },
  };
}

function setInputsLocked(locked) {
  for (const input of [els.relay, els.doc, els.name]) input.disabled = locked;
  els.connect.disabled = locked;
  els.disconnect.disabled = !locked;
  els.share.disabled = !locked;
}

async function connect() {
  if (state.client) return;
  const url = els.relay.value.trim().replace(/\/+$/, "");
  const doc = els.doc.value.trim();
  const name = els.name.value.trim();

  if (!/^https?:\/\/\S+$/.test(url)) return fail("Relay URL must look like http://host:port");
  if (!doc) return fail("Document id is required.");
  if (!name) return fail("Your name is required.");

  fail("");
  els.connect.textContent = "Connecting…";
  els.connect.disabled = true;

  const adapter = buildAdapter();
  const client = new CollabClient({
    url,
    doc,
    client: state.id,
    name,
    adapter,
    onPresence: (peers) => {
      if (state.client === client) renderPresence(peers);
    },
    onError: (error) => {
      if (state.client === client) fail(`relay: ${error.message || error}`);
    },
  });

  try {
    await client.join();
    state.client = client;
    state.adapter = adapter;
    client.start();
    persist("collab.relay", url);
    persist("collab.doc", doc);
    setStatus(`Connected to "${doc}" as ${name}.`);
    setInputsLocked(true);
    renderPresence(client.peers);
  } catch (error) {
    client.stop();
    state.client = null;
    state.adapter = null;
    fail(`connect failed: ${error.message || error}`);
    setStatus("Not connected.");
    els.demo.disabled = !state.kind;
  els.connect.disabled = false;
  } finally {
    els.connect.textContent = "Connect";
  }
}

function disconnect() {
  if (state.client) state.client.stop();
  state.client = null;
  state.adapter = null;
  setInputsLocked(false);
  els.share.disabled = true;
  setStatus("Disconnected.");
  els.remote.textContent = "No remote edits applied yet.";
  renderPresence([]);
}

async function shareSelection() {
  if (!state.client) return fail("Connect before sharing a selection.");
  fail("");
  els.share.disabled = true;
  setStatus("Reading the current selection…");
  try {
    const selection = await state.adapter.getSelection();
    await state.client.publish(selection.ops);
    setStatus(`Shared ${describeOps(selection.ops)} at revision ${state.client.seq}.`);
  } catch (error) {
    setStatus("Share failed.");
    fail(`share failed: ${error.message || error}`);
  } finally {
    els.share.disabled = !state.client;
  }
}

async function writeTestEdit() {
  if (!state.kind) return fail("This surface has no Excel or Word document to edit.");
  fail("");
  els.demo.disabled = true;
  setStatus("Writing a marker through Office.js\u2026");
  try {
    const run = makeRun(state.kind);
    const stamp = `addin-${Date.now()}`;
    await run(async (ctx) => {
      if (state.kind === "Excel") {
        const sheet = ctx.workbook.worksheets.getActiveWorksheet();
        sheet.getRange("H1").values = [[stamp]];
      } else {
        ctx.document.body.insertText(stamp, "End");
      }
      await ctx.sync();
    });
    setStatus(`Wrote ${stamp} to the document. Save, then check the online copy.`);
  } catch (error) {
    setStatus("Write failed.");
    fail(`write failed: ${error.message || error}`);
  } finally {
    els.demo.disabled = !state.kind;
  }
}

async function detectOffice() {
  if (typeof Office === "undefined" || typeof Office.onReady !== "function") {
    return "dev harness (Office.js unavailable)";
  }
  try {
    const info = await Promise.race([
      Office.onReady(),
      new Promise((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);
    const host = info?.host ?? (typeof Office.context !== "undefined" ? "Office" : "unknown");
    return String(host);
  } catch (error) {
    return `dev harness (${error.message || error})`;
  }
}

function defaultRelay() {
  // A pane served over https cannot fetch http://127.0.0.1 (mixed content);
  // prefer the same-origin proxy that the dev host exposes at /relay.
  return location.protocol === "https:" ? `${location.origin}/relay` : "http://127.0.0.1:8787";
}

async function init() {
  els.relay.value = params.get("relay") || stored("collab.relay", defaultRelay());
  els.doc.value = params.get("doc") || stored("collab.doc", "demo");
  els.name.value = params.get("name") || suggestedName();
  renderPresence([]);

  const host = await detectOffice();
  state.kind = detectKind(host);
  els.host.textContent = state.kind
    ? `host: ${host} (${state.kind})`
    : `host: ${host} — collaboration works, document edits need Excel or Word`;

  els.connect.addEventListener("click", connect);
  els.disconnect.addEventListener("click", disconnect);
  els.share.addEventListener("click", shareSelection);
  els.demo.addEventListener("click", writeTestEdit);
  for (const input of [els.relay, els.doc, els.name]) {
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") connect();
    });
  }
  window.addEventListener("beforeunload", () => state.client?.stop());

  els.demo.disabled = !state.kind;
  els.connect.disabled = false;
  setStatus("Not connected.");
}

init().catch((error) => fail(`startup failed: ${error.message || error}`));
