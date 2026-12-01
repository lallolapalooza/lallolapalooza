# Applying this to WordCraft / GridCraft collaborative editing

This repository documents how Microsoft's web and desktop editors actually coordinate on one
document. It is a **behavioural reference**, not a compatibility kit: reusing the patterns below
lets a WordCraft (text) or GridCraft (spreadsheet) plugin get the same class of behaviour without
adopting Microsoft's private wire formats.

## Patterns worth copying

| Pattern from this repo | What it buys a plugin | Where it is documented |
|---|---|---|
| Server-mediated sessions, no peer-to-peer socket | NAT/firewall simplicity, one authoritative merge point | §1, §5 |
| Session descriptor + per-session write token (`SessionId`, `TransientEditSessionToken`) | cheap authorisation of edits, replay resistance | §2.2–2.3 |
| Version cursors per plane (roster, metadata, server events, document revision) | precise "what changed since" without diffing whole documents | §2.3, §4.5 |
| Poll with server-directed interval + floor, plus optional push channel | works behind proxies; degrades gracefully when push is unavailable | §2.3–2.4, §9.2 |
| Presence as a roster/editors table with per-editor capabilities | cursors, read-only guests, bot/agent peers | §2.3, §4.3 |
| Change batches with knowledge/version vectors (Cobalt-style) | idempotent, out-of-order-tolerant sync; resume after disconnect | §10.6, §10.8 |
| Lock subrequests (exclusive/schema) with refresh ratio | safe rename/save/migration operations while coauthoring | §4.5 |
| Deep-link handoff URI (`ms-excel:`-style) carrying document identity + session hint | "open in desktop/app" without re-resolving the document | §3.2, §10.1 |
| Explicit session termination (`X-EndSession`) and failure budgets | deterministic teardown instead of zombie sessions | §2.3 |

## Concrete plugin mapping

**GridCraft (spreadsheet)**
- Model cells as the sync unit; carry a per-cell or per-range serial/revision, not whole-sheet diffs.
- Adopt a "knowledge" vector per replica; send `(have, want)` on reconnect, let the relay answer with
  the missing changes — mirroring `GetChanges`/`PutChanges` + knowledge in §10.6.
- Use an editors table for presence and a separate lightweight push channel for carets/selection;
  keep content and presence on different cadences, as Office does (§4.3 vs §9.2).
- Add an `ofe`/`ofv`-style deep link (`gridcraft:ofe|u|<url>|f|<sid>`) so "open in GridCraft" lands
  in the same session.

**WordCraft (text)**
- Keep a persistent-state channel with explicitly named operations (Office's RTC hub uses
  `UpdatePersistentState`, `UpdateClientInfo`, `SendUpdateNotification`; server events
  `persistentStateUpdated`, `presenceUpdated`) — this repository records the shape, not the payloads.
- Prefer CRDT or OT for text bodies, but wrap it in the same session/version-vector envelope so
  reconnect, presence, and permissions behave like the reference implementation.
- Render remote carets from presence updates, not from the content channel.

## Design cautions

- Do **not** assume Microsoft endpoints or payload schemas are stable; this repo explicitly marks
  inferred and unknown fields, and several are `[UNK]`.
- Do not copy tenant/identity mechanics; adopt your own auth and keep the WOPI-style "host owns the
  file, editor holds a token" split only if you need an external storage host.
- Poll floors and forced intervals in the reference are deliberate anti-thrash measures; keep
  equivalents server-controlled so a misbehaving client cannot stampede the relay.
- Every mutation should be idempotent and attributed (`OperationId`, client id), because retries and
  duplicate merges are normal in the reference captures (`DoPendingMerge`, repeated `GetChanges`).

## What this repo does not provide

- A Microsoft-compatible implementation. Interop requires the unresolved items in
  `IMPLEMENTATION.md` §7 (subrequest payloads, manifests, RTC payloads, Word batch body).
- Any licence to Microsoft code or private protocol constants; only observed behaviour and addresses
  are recorded.
