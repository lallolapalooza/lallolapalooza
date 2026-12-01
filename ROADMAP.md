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
| Office add-in support for GridCraft | Plug-in precedent #4486 (loader/manifest conventions); no add-in PR exists upstream | host that loads any manifest + Office.js-compatible document API in `apps/gridcraft-web`, examples in `addins/examples/` |
| Office add-in support for WordCraft | Plug-in precedent #7021; no add-in PR exists upstream | host that loads any manifest + Office.js-compatible document API in `apps/wordcraft-web`, examples in `addins/examples/` |

The PRs deliver **general add-in support**, not a collaboration feature: any Office add-in manifest
loads, the pane runs sandboxed, and the bridge exposes the document (read/write per manifest
Permissions) through an Office.js-compatible surface. Collaboration is a later, separate use case
built on that surface (see `APPLICATIONS.md`).

Work happens in forks (`lallolapalooza/gridcraft`, `lallolapalooza/wordcraft`) on branch
`feat/office-addin-collab`; branches and PR bodies are prepared but **not pushed** until authorized.

## Prior art (searched 2026-12-01)

No add-in-support PRs/issues exist in `storytold/gridcraft` or `storytold/wordcraft` (queries:
`add-in`, `addin`, `task pane`, `Office.js`, `manifest`, `embed`, `iframe`; org-wide PR/issue search;
code search). Adjacent work:

- Plug-in PRs #4486 (GridCraft) / #7021 (WordCraft), closed drafts — command plug-ins (RFC-0046),
  useful for manifest/loader conventions, not add-in hosting.
- OOXML passthrough already preserves `webextensiontaskpanes`/`wetp:taskpanes` parts
  (`crates/xlsx/src/passthrough.rs`, `crates/docx/tests/it/passthrough.rs`) — documents round-trip
  add-in task panes, but no host runs them.
- RFC-0023 (web runtime: tier store, worker host, runtime) is the web-tab substrate, not an add-in
  model; add-in hosting composes on top of it.

So the two add-in-support PRs are new work; they should cite the plug-in PRs for loader conventions
and RFC-0023 for runtime boundaries.

## Open items

- Close the `[UNK]` items in `IMPLEMENTATION.md` §7 and `cobalt-subrequests.md`.
- Word `OneNote.ashx` POST bodies and RTC hub payloads (capture path documented in `tools/`).
- Add-in host bridge scope for the Rust web front ends (feature flag until proven).

## Gates

1. Local checks pass (`reference/*.py`, scoped `cargo check` for touched crates).
2. Manifest validates against the Office Add-in schema.
3. Add-in ⇄ app round trip demonstrated in a test or dev flow.
4. Push only on explicit authorization.
