# Office Add-in template (collaborative editing)

This is the smallest task-pane package that a GridCraft/WordCraft add-in can start from.

- `manifest.excel.xml` / `manifest.word.xml` — task-pane manifests (Workbook / Document).
- `taskpane.html|js|css` — Office.js host detection, session connect stub, presence rendering,
  selection publishing for Excel (`getSelectedRange`) and Word (`getSelection`).
- Validate: `python ../../reference/manifest_check.py` accepts both manifests (checked in CI-style
  runs; pass the file path to `validate`).

## Wiring to a collaboration contract

Replace the `connect` stub with the host application's contract:

- GridCraft: authoritative server + presence from PR #3613 (or P2P simple-sync from #3220).
- WordCraft: RFC-0020 adapter seam from PR #7747; the relay carries presence and document ops.

Message shape guidance lives in `../../IMPLEMENTATION.md` §2–§4 and `../../PROTOCOL-SPEC.md`:
carry a session id, a monotonic version/sequence, author id, and operation payload; apply remote
ops through `Excel.run`/`Word.run` and never through DOM shortcuts.

## Limits

The template does not implement a transport or conflict resolution; it exists to prove the manifest,
host detection, and selection round trip, and to give the app-specific add-ins a common base.
