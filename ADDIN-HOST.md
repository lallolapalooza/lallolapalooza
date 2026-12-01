# Add-in host bridge contract (GridCraft / WordCraft)

Task panes are untrusted frames. This contract is the minimum a host implements so an Office-style
add-in can **read and write the document** subject to its manifest `Permissions`. It is generic: no
method here is specific to any one add-in, and the collaboration use case is a later layer built on
this surface.

## Transport

`iframe.contentWindow.postMessage(msg, origin)`; every message:

```json
{ "bridge": 1, "id": "<uuid>", "kind": "<request|response|event>",
  "method": "<name>", "params": {}, "result": {}, "error": {"code": "", "message": ""} }
```

Host validates the message source (frame identity + per-frame token; `event.origin` is `"null"` for a
sandboxed opaque-origin pane) and the manifest's `AppDomains`. Task pane ignores all other senders.

## Document API (ReadDocument = read methods, ReadWriteDocument = read + write)

### Common

| Method | Params | Result | Office.js analogue |
|---|---|---|---|
| `hello` | `{protocol:1}` | `{host:"Excel"\|"Word", locale, permissions, methods:[…]}` | `Office.onReady` |
| `doc.getSelection` | `{}` | `{address?, values?, text?}` | `getSelectedRange` / `getSelection` |
| `doc.onChanged` | `{enabled:true}` | `{ok:true}` (events follow) | `onChanged` |

### Excel (host `Workbook`)

| Method | Params | Result |
|---|---|---|
| `workbook.getActiveWorksheet` | `{}` | `{name}` |
| `workbook.getWorksheets` | `{}` | `{worksheets:[{name, index}]}` |
| `range.get` | `{sheet?, address}` | `{address, values, formulas?, numberFormats?, text?}` |
| `range.set` | `{sheet?, address, values?\|formulas?\|numberFormats?}` | `{ok:true}` |
| `range.insert` | `{sheet?, address, shift:"down"\|"right"}` | `{ok:true}` |
| `range.delete` | `{sheet?, address, shift:"up"\|"left"}` | `{ok:true}` |
| `range.clear` | `{sheet?, address, applyTo:"contents"\|"formats"\|"all"}` | `{ok:true}` |
| `names.list` | `{}` | `{names:[{name, refersTo}]}` |
| `tables.list` | `{}` | `{tables:[{name, sheet, address}]}` (if the model exposes tables) |

### Word (host `Document`)

| Method | Params | Result |
|---|---|---|
| `body.getText` | `{}` | `{text}` |
| `body.getParagraphs` | `{start?, count?}` | `{paragraphs:[{index, text, style?}]}` |
| `range.get` | `{start, end}` | `{text, bold?, italic?, style?}` |
| `range.set` | `{start, end, text?, bold?, italic?, style?}` | `{ok:true}` |
| `range.insert` | `{at, text, location:"before"\|"after"\|"replace"}` | `{ok:true}` |
| `range.delete` | `{start, end}` | `{ok:true}` |
| `search` | `{query, matchCase?}` | `{matches:[{start,end,text}]}` |
| `styles.list` | `{}` | `{styles:[…]}` (if the model exposes styles) |

## Events (host → pane)

| Event | Payload |
|---|---|
| `doc.changed` | `{revision, origin:"local"\|"remote"\|"undo", hints:{sheet?, address?, paragraph?}}` |
| `doc.selectionChanged` | `{address?, text?}` |
| `host.state` | `{status:"ready"\|"busy"\|"denied", reason?}` |

## Permissions

- `ReadDocument`: `doc.*`, `range.get`, `body.*`, `search`, list methods; every write returns
  `{"error":{"code":"permission_denied"}}` **before** touching the document.
- `ReadWriteDocument`: all methods above.
- Consent is per manifest `Id` and re-asked when `Permissions` change.
- `hello.methods` advertises only what the granted scope allows.

## Conformance cases

1. `hello` returns host, permissions and the permitted method list.
2. ReadDocument: `range.set` / `range.insert` / `body`-write return `permission_denied` and the
   document revision is unchanged.
3. ReadWriteDocument: `range.set` then `range.get` round-trips values and formulas; an edit is one
   undo step and raises `doc.changed` with `origin:"local"`.
4. `doc.getSelection` on an empty selection returns an empty payload, not an error.
5. `range.insert`/`range.delete` shift neighbouring content according to the parameter.
6. Events reach only the frame that registered, with the pane's token.
7. A manifest with an unknown `Permissions` value or an HTTP `SourceLocation` is rejected before the
   pane is created.

## Out of scope here

Collaboration (sessions, presence, operation exchange) is a separate layer and is not part of this
bridge or of the add-in-support PRs. A future collaborative add-in would be one consumer of this
document API.
