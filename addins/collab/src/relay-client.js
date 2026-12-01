import { PROTOCOL_VERSION } from "./protocol.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class CollabClient {
  constructor({ url, doc, client, name, adapter, fetchImpl = fetch, pollMs = 250, onPresence, onError }) {
    this.url = url.replace(/\/$/, "");
    this.doc = doc;
    this.client = client;
    this.name = name;
    this.adapter = adapter;
    // Chrome's fetch is a Window method: invoking the stored reference with any
    // other receiver throws "Illegal invocation". Bind once so both the default
    // global fetch and a caller-supplied implementation see globalThis.
    this.fetchImpl = fetchImpl.bind(globalThis);
    this.pollMs = pollMs;
    this.onPresence = onPresence || (() => {});
    this.onError = onError || (() => {});
    this.seq = 0;
    this.peers = [];
    this.running = false;
    this.timer = null;
  }

  async post(path, body) {
    const res = await this.fetchImpl(`${this.url}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, json: await res.json().catch(() => ({})) };
  }

  async join() {
    const { status, json } = await this.post("/api/join", { v: PROTOCOL_VERSION, doc: this.doc, client: this.client, name: this.name });
    if (status !== 200) throw new Error(`join failed: ${json.error || status}`);
    this.seq = json.seq;
    this.peers = json.peers || [];
    this.onPresence(this.peers);
    return this;
  }

  async publish(ops) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const { status, json } = await this.post("/api/ops", {
        v: PROTOCOL_VERSION,
        doc: this.doc,
        author: this.client,
        base: this.seq,
        ops,
      });
      if (status === 200) {
        this.seq = json.seq;
        return this.seq;
      }
      if (status === 409 && attempt === 0) {
        await this.apply(json.ops || []);
        this.seq = json.seq;
        continue; // rebase once
      }
      throw new Error(`publish failed: ${json.error || status}`);
    }
  }

  async apply(ops) {
    for (const op of ops) await this.adapter.applyRemote(op);
  }

  async pollOnce() {
    const res = await this.fetchImpl(
      `${this.url}/api/poll?doc=${encodeURIComponent(this.doc)}&client=${encodeURIComponent(this.client)}&since=${this.seq}`,
    );
    if (res.status !== 200) return;
    const json = await res.json();
    if (json.seq > this.seq) {
      await this.apply(json.ops || []);
      this.seq = json.seq;
    }
    if (json.peers) {
      this.peers = json.peers;
      this.onPresence(this.peers);
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    const loop = async () => {
      while (this.running) {
        try {
          await this.pollOnce();
        } catch (e) {
          this.onError(e);
        }
        if (!this.running) break;
        await sleep(this.pollMs);
      }
    };
    this.timer = loop();
  }

  stop() {
    this.running = false;
  }
}
