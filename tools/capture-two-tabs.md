# Reproducing the two-session capture

Requirements: Chrome signed in to the tenant, omp relay extension loaded (`~/.omp/browser-relay/extension`),
and a workbook/document URL with edit permission. All actions are on the operator's own session.

1. Open two background tabs on the same `Doc.aspx` URL (same user = two sessions):
   `browser.open({ app: "relay", name: "doc-a", url })` then `doc-b`.
2. Snapshot per-tab request metadata before the edit:
   `tab.requests({ limit: 5000 })` → keep `id` sets.
3. Edit in A through the page's own UI:
   click the grid (or document body), `F2`, type a marker, `Enter`.
   For Word: click body, `Ctrl+End`, type.
4. Wait 8–15 s, snapshot both tabs again and diff against the id sets:
   - Excel peer shows `GetSessionStatus` → `DoPendingMerge` → `GetRangeContentJson`;
   - Word peer shows repeated `OneNote.ashx?perfTag=GetChanges_new_1`.
5. Pull payloads with `tab.request(id)` (returns request/response metadata plus `body` when retained):
   Word example captured a WOPI batch envelope; Excel mutation request bodies may be evicted by the
   200-request ring, so fetch immediately after the edit.
6. Verify convergence visually: screenshot the peer tab (canvas grids do not expose cell text to
   `text()`), and compare rendered values.
7. Clean up: delete the test value (UI or undo), close the managed tabs with `browser.close({name})`.

Known limits: WAC documents run in an out-of-process frame; page-level CDP does not expose that
frame's WebSocket frames or POST bodies. Use a CDP attach to the OOPIF or a TLS recorder to close
those gaps. Do not publish screenshots of tenant documents.
