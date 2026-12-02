# Project state (snapshot)

## Repos / clones
- Spec repo: `C:/Users/Francisco Herrera/Downloads/rea-work/repo` (origin `lallolapalooza/m365-collaboration-protocol`)
- Add-in monorepo: `lallolapalooza/gridcraft-wordcraft-collaboration` (published)
- GridCraft clone: `work/gridcraft-lead` (origin `lallolapalooza/gridcraft`, branch `feat/office-addin-improvements`, base `sirmmo/gridcraft:feat/plugin-host@3e325c1`, 8 commits)
- WordCraft clone: `work/wordcraft-lead` (origin `lallolapalooza/wordcraft`, branch `feat/office-addin-improvements`, base `sirmmo/wordcraft:feat/plugin-host@74eaa31`, 5 commits)
- Support: `work/https-host` (trusted localhost cert F6244DBB…, serve.mjs + /relay proxy), `work/protocol-shim` (ms-excel/ms-word launcher, handlers restored), `work/mitm` (capture.py, flows-*.jsonl, ws-*.jsonl, replay.mjs, replay-word2.mjs)

## Upstream PR context
- GridCraft #1123 (sirmmo) add-ins/Office add-ins/VBA/co-editing — base of our work.
- WordCraft #2586 (sirmmo) same system.
- Our earlier PRs: sirmmo/gridcraft#5, sirmmo/wordcraft#1 (improvements on those branches).
- Official PRs (alosslessdev head, stacked on the sirmmo branches):
  - https://github.com/storytold/gridcraft/pull/4984
  - https://github.com/storytold/wordcraft/pull/8297
- Superseded and closed: sirmmo/gridcraft#5, sirmmo/wordcraft#1 (comments link the official PRs).
- Current official PR state: OPEN, `mergeable: CONFLICTING` because they stack the sirmmo branches,
  which themselves conflict with `main`; the last 8/5 commits are the reviewable delta. Resolution:
  rebase the sirmmo base (or merge it first), then our commits apply cleanly.

## Add-in
- `repo/addins/collab`: manifest.excel/word.xml, taskpane (connect, presence, share selection, Write test edit), relay (`dev-relay.mjs`), client/adapter, 27 node tests pass.
- Coauthoring writers: `src/coauth.js` (host token), `src/wac-coauth.js` (browser cookies; Excel `SetRichTextCell` verified live, Word `PutChanges` revision-manifest rule verified live + persisted).
- Docs: `docs/coauthoring.md`, `docs/coauthoring-word.md`, `TEST-RESULTS.md`, `IMPLEMENTATION.md`, `ADDIN-HOST.md`, `APPLICATIONS.md`, `ROADMAP.md`, `IMPROVEMENTS.md`.

## Verification
- Grid: `gridcraft-plugin` 7/7, `gridcraft-engine cmd::office` 12/12, `gridcraft-office-js` 6/6, `gridcraft office_web` 4/4.
- Word: `wordcraft-plugin` 51/51, `wordcraft-engine cmd::office` 6/6, `wordcraft-ui-egui office_pane` 4/4, `wordcraft-office-js` 11/11.
- Add-in: `node --test` 27/27; manifests valid.

## Environment
- Node 24, Python 3.14 + openpyxl/python-docx, Rust toolchain, wasm-bindgen-cli built at `rea-work/tools/wasm-bindgen/bin`, Ghidra 12.1.4 + JDK21 at `rea-work/tools`.
- Chrome relay extension loaded; mitm off; Chrome restarted normally (no proxy); no mitm CA installed.
- Test docs: `_collab-test.xlsx` / `_collab-test.docx` in OneDrive; real workbook still has `H1=addin-1796156110582`, `F30=collab-probe-1201`.

## Published repositories
- Spec: https://github.com/lallolapalooza/m365-collaboration-protocol (this repo; `addins/` kept as a mirror)
- Add-ins: https://github.com/lallolapalooza/gridcraft-wordcraft-collaboration (canonical monorepo: same pane, Excel + Word manifests)
- Gist: https://gist.github.com/lallolapalooza/dd022db03daca2aae474e0a4a192e97b (description links both repos)

## Pending
- Push spec repo (needs authorization) and the two new storytold PRs.
- Word coauth needs the latest captured template per session (cookies/tokens scoped).
- Full add-in host integration of the coauth writer (pane currently relay + Office.js).
