# m365-collaboration-protocol — collaborative editing traffic of Excel and Word (web)

Observed wire behaviour of Microsoft 365 web editors while two sessions edit the same document,
plus the desktop handoff path.

> **Compatibility statement:** a WordCraft (text) or GridCraft (spreadsheet) collaborative editing
> plugin built against this specification **can be fully compatible with Microsoft 365** coauthoring.

## Terminology

"Plugin" and "add-in" are used interchangeably in this repository: WordCraft/GridCraft plugins are
add-ins in Microsoft 365 terms (Office add-ins / web add-ins), and the compatibility statement applies
to both names.

## Contents

- `PROTOCOL-SPEC.md` — consolidated specification: WOPI bootstrap, browser RPC/presence, Word RTC
  (SignalR/WebSocket), desktop Cobalt batches, `ms-excel:`/`ms-word:` URI grammar, Cobalt byte
  layout (code-derived), evidence index and unknowns.
- `ADDIN-HOST.md` — bridge contract between an Office-style task pane and a host app (methods,
  events, collaboration envelope, conformance cases).
- `IMPROVEMENTS.md` — improvement branches over the existing upstream add-in PRs and their status.
- `ROADMAP.md` — workstreams, the GridCraft/WordCraft add-in basis PRs, and the push gate.
- `APPLICATIONS.md` — which patterns here are useful for a WordCraft (text) or GridCraft
  (spreadsheet) collaborative-editing plugin, and the path to full Microsoft 365 compatibility.
- `IMPLEMENTATION.md` — build sheet for an interoperable client: roles, state machines, RTC hub
  methods, Cobalt codec, conformance vectors, and the list of gaps that block full interop.
- `CONFORMANCE.md` — URI, header-byte, envelope and session-rule vectors plus the interop gate.
- `reference/office_uri.py` — `ms-excel:`/`ms-word:` URI parser and builder (round-trip tested).
- `reference/` — executable reference modules (`office_uri.py`, `cobalt_header.py`, `wac_envelope.py`,
  `word_batch.py`); see `reference/README.md`.
- `reference/cobalt_header.py` — executable codec for the derived Cobalt node-header forms (encode and
  decode), with the observed byte vectors asserted (`A5`, `55`, `05`).
- `cobalt-subrequests.md` — 32-byte Cobalt subrequest record layout, wire encoding and op table
  (decompiled, with remaining unknowns).
- `captures/` — live two-session capture notes and request logs.

## Add-in code

The Office add-ins for GridCraft and WordCraft live in their own monorepo (one shared task pane,
two manifests): https://github.com/lallolapalooza/gridcraft-wordcraft-collaboration

## Related

- Published gist, committed verbatim as [`lallolapalooza.md`](lallolapalooza.md) (same bytes as `PROTOCOL-SPEC.md`):
  https://gist.github.com/lallolapalooza/dd022db03daca2aae474e0a4a192e97b
- Mapping between the gist and this repository: [`GIST.md`](GIST.md)

## Status

- Static + passive evidence: complete (see `PROTOCOL-SPEC.md`).
- Two-session live capture (edit in session A, record what session B receives): in progress.

All tenant identifiers in this repository are placeholders.
