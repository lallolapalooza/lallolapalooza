# Collaboration add-in — live test results

All tests ran locally on the signed-in machine; nothing was pushed. The online tabs were used for
**observation only** (reopened after the edit).

## Test 1 — local edit reflected in Microsoft 365 web

### Excel

1. `gridcraft.exe` (improvement branch) with `GRIDCRAFT_OFFICE_JS=target/office-js`, manifest
   `addins/collab/manifest.excel.xml` (SourceLocation `https://localhost:8443/...`).
2. Opened the OneDrive-synced workbook; pane button **Write test edit** ran
   `sheet.getRange("H1").values = [[stamp]]` inside GridCraft.
3. `app.save` → OneDrive sync → SharePoint copy.

Evidence:

| Check | Result |
|---|---|
| SharePoint direct GET | `200`, `ETag "{26AAEE94-…},2"` |
| Server copy H1 (read back with openpyxl) | `addin-1796156672994` |
| Excel Online tab (reopened) | shows `addin-1796156672994` in H1 |

### Word

1. `wordcraft-cli.exe run --file <synced .docx> --cmd plugins.load=<manifest.word.xml> --cmd office.sync=<insertText> --save <same path>`
   — the same bridge the pane's **Write test edit** uses (`body.insertText`).
2. OneDrive sync uploaded; SharePoint direct GET returned the document.

Evidence:

| Check | Result |
|---|---|
| Marker written | `addin-word-1796156743` |
| Server copy text (python-docx) | `original lineaddin-word-1796156743` |
| Word Online tab (reopened) | shows `original lineaddin-word-1796156743` |

## Test 2 — `ms-excel:` / `ms-word:` opens the local apps

1. Registered a reversible per-user handler that parses the documented grammar
   (`ms-excel:ofe|u|<url>[|f|…]`, `%7C` accepted), resolves the synced file (OneDrive root search,
   SharePoint cookie-authenticated download as fallback) and launches the app.
2. Excel Online → **Editing › Open in Desktop** → GridCraft opened
   `_collab-test.xlsx` (window title evidence; no EXCEL.EXE started).
3. Word Online → **Editing › Open in Desktop** → WordCraft opened
   `_collab-test - WordCraft` after the shim's Unicode-path lookup was fixed.
4. Handlers removed afterwards; `HKCR\ms-excel` and `HKCR\ms-word` are back to
   `protocolhandler.exe "%1"`.

## Test 3 — coauthoring write (no sideload, no file replace)

Captured the live mutation with mitmproxy (temporary `--proxy-server=127.0.0.1:8080`,
`--ignore-certificate-errors`; CA not installed, proxy removed, Chrome restarted normally afterwards).

| Step | Evidence |
|---|---|
| Capture | `POST …/EwaInternalWebService.json/SetRichTextCell?waccluster=PUS9`, full `context` + `setCellParameters` |
| Replay | same URL/headers (session cookies, `x-key`, `x-aadtoken`, `x-accesstoken`, session id/token), body rewritten for row 11 |
| Response | `200`, `EwaResult.Errors: []`, `Decision: 1` |
| Open tab | showed `local-coauth` in A12 while open — no reload |
| Persistence | stored file `ETag …8` unchanged after 20 s; the write lives in the coauth session until the editor saves |

Protocol documented in `addins/collab/docs/coauthoring.md`; builder `buildSetCellRequest` is covered by
tests.

## Test 4 — Word coauthoring capture

| Step | Evidence |
|---|---|
| Capture | `POST /we/OneNote.ashx?perfTag=PutChanges_new_1` with `{Mode:2, srs:[[3,{ObjectId, ClassId, Revision:{Id,FileId}, Properties:[id,value,…]}]]}`; paragraph text appears as property `469769250` |
| Diff pass | successive edits show the body is a revision manifest: `Revision.Id` advances (`…|39` → `…|40`), `BaseId`/`ExpectedLatestId` point at the previous revision, text lives in property `469769250` |
| Replay | advance revision, set base/expected to the previous id, rewrite the text property |
| Response | `200`, `RevisionId: "<guid>|40"`, `RevisionSequenceNumber`, `IsConflict:false` |
| Result | **applied**: open tab showed `…X1X2-R` without reload; stored file (`ETag …4`) contains it |

Schema in `addins/collab/docs/coauthoring-word.md`; `buildWordPutChanges` is template-only and documented as such.

## Caveats

- Tests 1 used **fresh OneDrive documents** (`_collab-test.xlsx`, `_collab-test.docx`) because the
  complex real workbook is held by an active Excel Online coauthoring session: a whole-file save from
  the desktop app is rejected/merged in favour of the server version. A production add-in must write
  through coauthoring (WOPI/Cobalt) instead of replacing the file.
- The earlier real-workbook experiment left `H1 = addin-1796156110582` and `F30 = collab-probe-1201`
  in `Modelos_exponencial_y_potencial-INFOS-637.xlsx`; remove them manually (automated clear did not
  persist against the open online session).
- Test documents `_collab-test.xlsx` / `_collab-test.docx` remain in OneDrive for inspection.
- `wasm-bindgen-cli 0.2.129` was built locally for `cargo xtask office-js`; WordCraft needs the same
  `target/office-js` library before its pane can edit (headless `office.sync` already works).
