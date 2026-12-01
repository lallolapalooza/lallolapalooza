# Improvement branches over the existing add-in PRs

The add-in system already exists upstream as open PRs. Our work is therefore an **improvement
layer**, not a parallel implementation.

| App | Base PR / branch | Improvement branch | Status |
|---|---|---|---|
| GridCraft | `storytold/gridcraft#1123`, `sirmmo/gridcraft:feat/plugin-host` @ `3e325c1` | `lallolapalooza/gridcraft:feat/office-addin-improvements` | 8 commits, local, verified |
| WordCraft | `storytold/wordcraft#2586`, `sirmmo/wordcraft:feat/plugin-host` @ `74eaa31` | `lallolapalooza/wordcraft:feat/office-addin-improvements` | 5 commits, local, verified |

## GridCraft improvements (8 commits, +1137/−59 over base)

| Gap closed | Effect |
|---|---|
| Strict manifest validation | GUID-shaped `<Id>`, dotted `<Version>`, required `<Hosts>`, known `<Permissions>` (no silent downgrade to Restricted), https `<SourceLocation>`/`<AppDomain>`, known `VersionOverrides` type, resolvable command `resid`s, `ExecuteFunction` requires https `FunctionFile` + `FunctionName` |
| Permissions before mutation | `load`/`set`/`call` gated before path resolution: a `ReadDocument` add-in gets `AccessDenied`, adds no undo step, and the workbook is neither read nor changed first |
| Pane confinement | Navigation stays on the manifest page's https origin (`:443` normalised) or `about:blank`; other links open in the browser, so no other site inherits the injected Office.js and permissions |
| Office.js breadth | `workbook.names` (getItem/add/items/formula/scope/visible/comment/delete), `worksheet.tables` (getItem/getItemAt/items, name, ranges, columns), `RangeFormat.horizontalAlignment`/`verticalAlignment`/`wrapText` |
| Sync semantics | Reply whose `results` count differs from action count fails with `GeneralException` naming both counts instead of half-filling |
| Docs | `docs/officejs.md` covers validation, new objects, origin confinement and sync semantics |

Verification (run by us): `cargo test -p gridcraft-plugin --lib office` 7/7,
`cargo test -p gridcraft-engine --lib cmd::office` 12/12,
`cargo test -p gridcraft-office-js --lib` 6/6,
`cargo test -p gridcraft --bin gridcraft office_web` 4/4.

## WordCraft improvements (5 commits, +376/−51 over base)

| Gap closed | Effect |
|---|---|
| Strict manifest validation | GUID `<Id>`, required/known `<Permissions>` (no silent `Restricted`), required `<Hosts>`, refused `DOCTYPE`/unknown entities/undecodable text, present-but-invalid `<SourceLocation>` refused, https-only `<AppDomain>`s, 1 MiB parser bound |
| Per-action permissions | `select()` needs read; `Restricted` reads only selected text + settings; `document.save()` now requires document access; refusals precede mutation and roll back the sync |
| Pane trust | IPC accepted only from the pane's own `<SourceLocation>` origin over https (`may_send`, unit-tested), not any `<AppDomain>` it navigated to; >8 MiB messages dropped before parsing |
| Sync timeout | `context.sync()` rejects with `Timeout` after 30 s (RichApi.Error) instead of hanging when the host never replies; shared callback + `clearTimeout` |
| Docs | `docs/officejs.md`, `docs/plugins.md` updated with validation, permission table, origin rule, timeout |

Verification (run by us): `wordcraft-plugin` 51/51, `wordcraft-engine cmd::office` 6/6,
`wordcraft-ui-egui office_pane` 4/4, `wordcraft-office-js` 11/11.

## PR targets (when authorized)

- GridCraft: base `sirmmo/gridcraft:feat/plugin-host`, head
  `lallolapalooza/gridcraft:feat/office-addin-improvements`, body in the clone's `PR.md`.
- WordCraft: base `sirmmo/wordcraft:feat/plugin-host`, head `lallolapalooza/wordcraft:feat/office-addin-improvements`.

Nothing has been pushed. `PR.md` in each clone is the ready-to-post body.
