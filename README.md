# lallolapalooza — collaborative editing traffic of Excel and Word (web)

Observed wire behaviour of Microsoft 365 web editors while two sessions edit the same document,
plus the desktop handoff path.

## Contents

- `PROTOCOL-SPEC.md` — consolidated specification: WOPI bootstrap, browser RPC/presence, Word RTC
  (SignalR/WebSocket), desktop Cobalt batches, `ms-excel:`/`ms-word:` URI grammar, Cobalt byte
  layout (code-derived), evidence index and unknowns.
- `captures/` — live two-session capture notes and request logs (added as captures complete).

## Status

- Static + passive evidence: complete (see `PROTOCOL-SPEC.md`).
- Two-session live capture (edit in session A, record what session B receives): in progress.

All tenant identifiers in this repository are placeholders.
