# GridCraft Collab — Office task-pane add-in

A dependency-free Office add-in for Excel and Word. The pane can **write the open document**
(apply a cell range or insert text), and collaboration is one consumer of that capability:
a selection is published as ops to a relay, and peers apply what they receive.

Everything here runs on Node's standard library. No build step, no installs.

```
addins/collab/
├── manifest.excel.xml      # Workbook host, ReadWriteDocument
├── manifest.word.xml       # Document host, ReadWriteDocument
├── taskpane.html/css/js    # task pane UI
├── dev-relay.mjs           # in-memory HTTP relay (+ optional static serving)
├── src/
│   ├── protocol.js         # envelope rules: validateJoin / validateOps
│   ├── relay-client.js     # CollabClient: join, publish, poll, single 409 rebase
│   └── office-adapter.js   # ops ↔ Excel/Word batches
└── test/                   # node --test suites
```

## Running it

Relay and pane on one origin (easiest for the browser harness):

```bash
node addins/collab/dev-relay.mjs --port 8787 --static addins/collab
# open http://127.0.0.1:8787/?doc=demo  in two tabs
```

Or run them separately:

```bash
node addins/collab/dev-relay.mjs --port 8787
python -m http.server 8443 --directory addins/collab   # pane at http://localhost:8443/taskpane.html
```

The pane accepts `?relay=`, `?doc=`, and `?name=`; otherwise it reads the relay and document
id from `localStorage` and generates a per-tab guest name. Relay URL defaults to
`http://127.0.0.1:8787`.

Without Office.js the pane still loads, connects, publishes presence, and reports incoming
ops; it explicitly says they were **not applied** because there is no document host. Inside
Excel/Word it detects the host, loads `Excel.run`/`Word.run`, and writes through the adapter.

### Sideloading

The manifests point at `https://localhost:8443/addins/collab/taskpane.html`, so sideloading
needs that URL served over HTTPS with a certificate Office trusts. The relay is plain HTTP
and the pane's relay field is separate, so the same static certificate covers the pane while
the relay stays on `http://127.0.0.1:8787` (CORS is open for development).

## Protocol (v1)

All bodies are JSON. A *document* is a session; `seq` is monotonic per document and counts
accepted batches, not ops.

| Call | Body / query | Success | Failure |
| --- | --- | --- | --- |
| `POST /api/join` | `{v, doc, client, name}` | `200 {v, doc, seq, peers}` | `400` |
| `POST /api/ops` | `{v, doc, author, base, ops}` | `200 {v, seq}` | `400`, `404`, `409` |
| `GET /api/poll` | `?doc&client&since[&wait]` | `200 {v, seq, ops, peers}` | `400`, `404` |

- `peers` is `[{client, name, lastSeen}]` sorted by client; `lastSeen` is ISO-8601.
- A batch is accepted only if `base === seq`. Otherwise the relay answers
  `409 {error, seq, ops}` where `ops` is every op the caller missed. `CollabClient.publish`
  applies those ops, adopts the returned `seq`, and retries **once**.
- `poll` returns ops with batch `seq > since`. With nothing to send it long-polls up to
  250 ms (`wait` can only lower that) and wakes early on publish.
- Ops are `{kind, ...}`; the adapter implements `cell.set`, `cell.clear`, and `text.insert`.

## Coauthoring mode

Two write paths exist, and they are deliberately different:

- **Embedded** (pane inside Excel/Word Online): edits go through Office.js (`Excel.run`/`Word.run`),
  so the host coauthors them natively — no file replacement.
- **Host** (pane inside GridCraft/WordCraft): the host exposes a coauthoring endpoint and a token
  (WOPI/Cobalt or Graph). `src/coauth.js` sends incremental, revision-checked batches
  (`base`/`knowledge`/`ops`, bearer token, `x-doc-session-id`) and never uploads a document.
  A `409` returns the remote ops and the new base; the caller applies them and retries once.

A captured browser-session mutation (`SetRichTextCell`) and its field schema are documented in
`docs/coauthoring.md`; `src/wac-coauth.js` replays it with the signed-in browser's cookies/headers.

The host endpoint is intentionally not implemented here: it must hold the credential and speak the
service's coauthoring protocol. Whole-file saves (the earlier test path) conflict with an open
online session; this writer is the fix.

## Limits

Development relay, in-memory only:

- 100 ops per batch and 64 KiB of serialized ops per batch (`protocol.js`).
- 256 KiB request bodies; larger requests get `413`.
- 64 document sessions, 64 peers per session, peers older than 30 s fall out of presence.
- No auth, no persistence, no TLS: whoever knows a document id can read and write it. Bind
  to localhost (default) and never expose it beyond a trusted network.
- Ops are not transformed. Concurrent writers rebase once, then fail loudly; last writer
  wins on a cell range.

## Tests

```bash
node --test addins/collab/test/*.test.mjs
```

Covers protocol validation, two-client convergence, stale-base rebase, presence, long-poll
wakeup, relay rejections, CORS, and op → Office batch mapping against fake Excel/Word
contexts.

Manifests are checked with the repo's pre-flight validator (no CLI, call `validate`):

```bash
python -c "
import sys; sys.path.insert(0, 'reference')
import manifest_check
for p in ('addins/collab/manifest.excel.xml', 'addins/collab/manifest.word.xml'):
    errs = manifest_check.validate(p)
    print(p, 'OK' if not errs else errs)
    raise SystemExit(1) if errs else None
"
```
