# Add-in host bridge contract (GridCraft / WordCraft)

Task panes and host apps are separate frames. This contract is the minimum a host must implement so
an Office-style task pane can read and edit the document and join a collaboration session. It is
deliberately small and versioned; extend rather than break.

## Transport

`iframe.contentWindow.postMessage(msg, origin)`; every message:

```json
{ "bridge": 1, "id": "<uuid>", "kind": "<request|response|event>",
  "method": "<name>", "params": {}, "result": {}, "error": {"code": "", "message": ""} }
```

Host validates `origin` against the add-in's manifest `AppDomains`/`SourceLocation`; task pane
ignores messages from other origins.

## Methods (request → response)

| Method | Params | Result | Office.js analogue |
|---|---|---|---|
| `hello` | `{protocol:1}` | `{host:"Excel"\|"Word", locale, capabilities:[…]}` | `Office.onReady` |
| `doc.getSelection` | `{}` | `{address?, values?, text?}` | `getSelectedRange` / `getSelection` |
| `doc.setRange` | `{address, values}` | `{ok:true}` | `Range.values = …` |
| `doc.insertText` | `{at?, text}` | `{ok:true}` | `Range.insertText` |
| `doc.applyOps` | `{ops:[{kind, payload}]}` | `{applied:n, seq}` | batch apply for remote ops |
| `collab.join` | `{documentId, sessionId?, token}` | `{sessionId, peerId, seq}` | (app extension) |
| `collab.leave` | `{sessionId}` | `{ok:true}` | — |

## Events (host → pane)

| Event | Payload |
|---|---|
| `doc.changed` | `{seq, ops:[…], origin:"local"\|"remote"\|"undo"}` |
| `collab.presence` | `{users:[{peerId,name,color,selection}], version}` |
| `collab.state` | `{seq, status:"connected"\|"reconnecting"\|"closed", reason?}` |

## Collaboration envelope

Ops exchanged between peers (through the host's relay/adapter) carry:

```json
{ "v": 1, "doc": "<documentId>", "sid": "<sessionId>", "seq": 42,
  "author": "<peerId>", "base": 41, "ops": [ { "kind": "cell.set", "payload": {} } ] }
```

Rules: `seq` strictly increases per author; receivers apply only when `base` matches their last
applied sequence or the host can rebase (host responsibility); idempotent replay by `(author, seq)`;
presence is out-of-band and never blocks document ops.

## Conformance cases

1. `hello` returns the host and capabilities; pane renders host name.
2. `doc.getSelection` on an empty selection returns an empty payload, not an error.
3. A local edit from the pane produces `doc.changed` with `origin:"local"` and a new `seq`.
4. Applying a remote op batch yields `doc.changed` with `origin:"remote"`; a duplicate `(author,seq)`
   is ignored.
5. `collab.join` twice returns the same `sessionId` and a stable `peerId` per pane instance.
6. Origin checks reject messages from a non-manifest origin.

## Status

Contract draft for the in-progress GridCraft/WordCraft add-in workstreams (`ROADMAP.md`); hosts may
implement a subset behind a feature flag, but the message shapes above are the compatibility surface.
