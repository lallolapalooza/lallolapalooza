# Roadmap and workstreams

Status as of this commit is local-only: nothing here has been pushed since the last authorized push.

## Done

| Workstream | Artifact |
|---|---|
| Protocol specification (Excel/Word web + desktop, WOPI, RTC, Cobalt) | `PROTOCOL-SPEC.md` / `lallolapalooza.md` |
| Two-session live captures | `captures/` |
| Reimplementation build sheet | `IMPLEMENTATION.md` |
| Cobalt subrequest record derivation | `cobalt-subrequests.md` |
| Executable reference codecs/validators | `reference/` |
| Conformance vectors | `CONFORMANCE.md` |
| Plugin/add-in applicability and M365 compatibility path | `APPLICATIONS.md` |

## In progress

| Workstream | Basis | Deliverable |
|---|---|---|
| Office Add-in for GridCraft | PR #3613 (authoritative collab, `copoka/gridcraft:feature/realtime-collaboration`), #3220 (P2P simple-sync, open), plug-in precedent #4486 | `addins/collab/` (manifest + task pane) + host bridge in `apps/gridcraft-web` |
| Office Add-in for WordCraft | PR #7747 (`copoka/wordcraft:feat/collab-adapter`, RFC-0020 adapter + conformance cases), plug-in precedent #7021 | `addins/collab/` (manifest + task pane) + host bridge in `apps/wordcraft-web` |

Both targets implement the Office Add-ins reference (manifest, task pane, Office.js `Excel.run` /
`Word.run` surface) and join the app's collaboration session, so a GridCraft/WordCraft add-in is
fully compatible with the Office add-in model described in `APPLICATIONS.md`.

Work happens in forks (`lallolapalooza/gridcraft`, `lallolapalooza/wordcraft`) on branch
`feat/office-addin-collab`; branches and PR bodies are prepared but **not pushed** until authorized.

## Open items

- Close the `[UNK]` items in `IMPLEMENTATION.md` §7 and `cobalt-subrequests.md`.
- Word `OneNote.ashx` POST bodies and RTC hub payloads (capture path documented in `tools/`).
- Add-in host bridge scope for the Rust web front ends (feature flag until proven).

## Gates

1. Local checks pass (`reference/*.py`, scoped `cargo check` for touched crates).
2. Manifest validates against the Office Add-in schema.
3. Add-in ⇄ app round trip demonstrated in a test or dev flow.
4. Push only on explicit authorization.
