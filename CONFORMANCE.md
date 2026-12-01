# Conformance vectors and checks

Run locally:

```
python reference/cobalt_header.py     # node-header codec: marker + 2/4-byte header round trips
python reference/office_uri.py        # ms-excel/ms-word URI parse/build round trip
```

## URI vectors

| Input | Expected parse |
|---|---|
| `ms-excel:ofe|u|https://h/doc` | scheme `ms-excel`, verbs `[ofe]`, `u=https://h/doc` |
| `ms-excel:ofv|ofc|u|https://h/doc` | verbs `[ofv, ofc]` |
| `ms-word:ofe|or|B5F65EF9-A5B1-4887-A968-C779537C8303_8|u|https://h/doc` | `or` param |
| `ms-excel:ofe|u|https://h/doc|f|sid` | `u` = `https://h/doc`, `f` = `sid` |
| `ms-excel:ofe%7Cu%7Chttps://h/doc` | percent-encoded pipes accepted (macOS form) |

## Cobalt header bytes

| Type | Form | Bytes |
|---|---|---|
| 41 (`0x29`) | type-only | `A5` |
| 21 (`0x15`) | type-only | `55` |
| 1 (`0x01`) | type-only | `05` |
| any `t<0x40`, `len<0x7f` | header | 2 bytes LE, packing in `IMPLEMENTATION.md` §6 |
| `len<=0x7ffe` | header | 4 bytes LE |
| larger | header | 4 bytes + varint (unverified) |

Element fixed part sizes: `ExtendedGUID` 20 B, `SerialNumber` 24 B, `u16`, one `[UNK]` slot.

## Word batch envelope

Response observed from `POST /we/OneNote.ashx?perfTag=GetChanges_new_1`:

```json
{"Responses":[[2,{"OperationId":1,"StatusCode":0,"RawCellStorageErrorCode":"",
"ServerPageStatsTrace":"","PartMergeInfo":0,"RootCellId":"null","AvailableFileAccess":1,
"RevisionList":[],"PinRevisionForAugLoopResponse":0,"LastSavedToHostRevisionSequenceNumber":1}]]}
```

Check: `Responses` is an array of `[<int>, {…}]` pairs; field names must match exactly as observed.
First integer's meaning: `[UNK]`.

## Session rules

| Rule | Value |
|---|---|
| Poll default / floor / forced | 60 000 ms / 2 000 ms / 5 000 ms |
| Stop condition | 5 consecutive failures or `X-EndSession` |
| Coauth flag | `x-iscoauthsession` = participants ≥ 2 |
| Cobalt schema | request 14, response 14 |

## Editors table XML (shape)

```xml
<EditorsTable CoauthStatus="…" CurrentId="…" Visible="…" LockId="…">
  <Editor><CacheID/><Timeout/><LoginName/><FriendlyName/><Metadata/><Capabilities/>
  <ColorIndex/><SupportsRename/><JoinCoauthTime/>[<CSPPPAdditionalInfo/>]</Editor>
</EditorsTable>
```

## Interop gate

A client is not "Microsoft 365 compatible" until it round-trips every plane in
`APPLICATIONS.md` (host, browser RPC, Word batch, RTC, Cobalt, handoff) against Microsoft's own
clients as oracle, and the `[UNK]` items in `IMPLEMENTATION.md` §7 are closed.
