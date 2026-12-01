# Browser-companion coauthoring (captured protocol)

Captured with mitmproxy from the signed-in Excel Online session; no sideloading, no file replacement.
The writer replays the session's own mutation call with its cookies and headers.

## Request

```
POST https://<cluster>-excel.officeapps.live.com/x/_vti_bin/EwaInternalWebService.json/SetRichTextCell?waccluster=<c>
content-type: application/json; charset=UTF-8
cookie: <browser session cookies>
x-xl-sessionid / x-usersessionid / x-usertype / x-waccluster / x-key / x-aadtoken / x-accesstoken
x-iscoauthsession: <bool>   x-useasyncserviceclient: true   x-requested-with: XMLHttpRequest
```

```json
{
  "context": {
    "WorkbookMetadataParameter": {"WorkbookMetadataState": {"MetadataVersion": 0, "ServerEventVersion": 0}},
    "ClientRequestId": "<guid>",
    "InstantaneousType": 1,
    "MakeInstantaneousChange": true,
    "SessionId": "<edit-session descriptor>",
    "TransientEditSessionToken": "<token>",
    "PermissionFlags": 786431,
    "Configurations": 5767952,
    "CompleteResponseTimeout": 0,
    "IsWindowHidden": false,
    "IsWindowVisible": true,
    "CollaborationParameter": {"CollaborationState": {"UserListVersion": n, "CollabStateId": 0}},
    "MachineCluster": "<cluster>",
    "AjaxOptions": 0,
    "ActiveItemId": "<cell>",
    "ViewportStateChange": null,
    "HasAnyNonOcsCoauthor": false,
    "MergeCount": {"Current": 1, "Pending": 1, "SuspensionStartTimestamp": null},
    "ClientRevisions": {"Min": 0, "Max": 0, "MaxFromBlockCache": 0},
    "PaneType": 0,
    "CellHtml": null,
    "CellIfmt": null,
    "OriginalIfmt": null
  },
  "setCellParameters": {
    "EwaControlId": "m_excelWebRenderer_ewaCtl_m_ewa",
    "CurrentObject": "Sheet1",
    "IsNamedItem": false,
    "Revision": 0,
    "ActiveCell": {"SheetName": "Sheet1", "NamedObjectName": "", "FirstRow": 5, "FirstColumn": 0},
    "FormattedText": {"Text": "-cell\n", "TextRuns": null, "Fonts": null},
    "Row": 5, "Column": 0, "RowCount": 1, "ColumnCount": 30,
    "SetCellRanges": {"SheetName": "Sheet1", "NamedObjectName": "",
                      "Ranges": [{"FirstRow": 5, "FirstColumn": 0, "LastRow": 5, "LastColumn": 0}]},
    "ComboKey": 0, "AllowedSetCellModes": 127, "RenderingOptions": 0,
    "RichValueParameter": null, "ColorScheme": null,
    "AutoAdjustColumnsOn": false, "PythonReturnTypeReference": false
  }
}
```

Rows/columns are **0-based**. `FormattedText.Text` carries the entered text (captured value included a
trailing `\n`). The response is an `EwaResult` with `Errors: []` and `Result.Decision: 1` when applied.

## Behaviour

- Applied live: an open Excel Online tab showed the new value without reloading.
- `InstantaneousType: 1` + `MakeInstantaneousChange: true` make it an immediate coauth change.
- Persistence into the stored file is the host's periodic save, not this call: in the capture the
  document `ETag` did not change within 20 s, so treat the write as session state until the editor saves.

## Using it

`src/wac-coauth.js`:

- `createWacWriter({ template, cookies })` — replay any captured WAC request with the session cookies.
- `buildSetCellRequest(template, { sheet, row, column, text })` — rewrite the captured
  `SetRichTextCell` for another cell; the envelope (session id/token/flags) is preserved.

Capture a template once per user session (cookies and `x-key`/`x-aad-token` are session-scoped); the
template in this document is sanitised and not directly replayable.
