# Applying this to WordCraft / GridCraft collaborative editing

**Statement: a collaborative editing plugin (add-in) built on this specification can be fully
compatible with Microsoft 365.**

This repository documents how Microsoft's web and desktop editors actually coordinate on one
document. "Plugin" and "add-in" refer to the same thing here; Microsoft 365 calls this class of
extension an *Office add-in* (web add-in). It is a **behavioural reference**, not a compatibility kit: reusing the patterns below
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

## Full Microsoft 365 compatibility is achievable

A WordCraft/GridCraft plugin **can be fully compatible with Microsoft 365** coauthoring, because the
protocol is service-mediated and layered, and every layer is documented here at the level a client
must speak it:

| Compatibility plane | What the plugin implements | Repo coverage | Remaining work |
|---|---|---|---|
| File host (WOPI) | `CheckFileInfo`, `GetFile`, `PutFile`, locks; `WopiSrc`/`WopiAccessToken` | §4.2–4.5, §10.6 | host-side token issuance policy |
| Browser session RPC | WAC JSON envelope, `GetSessionStatus`, `UpdatePresenceUsersV2`, write ops, cursors, `X-EndSession` | §2, §10.2–10.3 | per-op request schemas beyond observed set |
| Word batch plane | `/we/OneNote.ashx?perfTag=…` + `Responses` envelope | §3, §9, captures | request bodies (OOPIF capture) |
| Real-time plane | SignalR Core over WebSocket; hub methods and events | §9.2, §10.5, §10.10, captures | payload schemas per hub method |
| Content sync (desktop) | Cobalt batches, subrequest vocabulary, knowledge vectors, schema 14 | §4, §10.6, §10.8, `cobalt-wire.md` | 32-byte record fields, manifest records |
| Handoff | `ms-excel:`/`ms-word:` grammar, `protocolhandler.exe`, `MSO.DLL` grammar ownership | §3, §9.5, §10.1 | Word client-side builder |
| Add-in surface | host loads any manifest; Office.js-compatible read/write over the document per permissions | `ADDIN-HOST.md`, `addins/template/` | full API breadth (tables, charts, styles) |

Path to demonstrated compatibility:

1. Close the `[UNK]` items in `IMPLEMENTATION.md` §7 (subrequest record fields, manifest/scaffold
   records, `rt*` bytes, RTC payload schemas, Word POST body).
2. Build the client against a tenant with a scratch file and validate each plane independently:
   host round-trip, browser session join, Cobalt round, RTC presence.
3. Run the two-session procedure in `captures/` against Microsoft's own clients as the oracle: an
   edit from the plugin must appear in Excel/Word Online and vice versa, with presence and locks.
4. Only then claim compatibility; the conformance vectors in `IMPLEMENTATION.md` §8 are the minimum
   gate.

What this repo does not provide yet: those unresolved wire details, a tested implementation, or any
licence to Microsoft code. It records observed behaviour and addresses only; compatibility is an
engineering target this document set makes reachable, not a claim already demonstrated.
