# Reimplementation guide

This document is the build sheet for an interoperable client. It states what is proven, what is
derived, and what is still unknown; anything `[UNK]` must be resolved by capture before claiming
full interoperability.

## 1. Roles

| Role | Endpoint | Auth | Evidence |
|---|---|---|---|
| Host (WOPI) | `https://<tenant>/personal/<user>/_vti_bin/wopi.ashx/files/<fileId>` | WOPI access token | §9.1 |
| WAC cluster | `https://<cluster>-excel.officeapps.live.com/x/…` | session cookie + `x-aad-token` | §2 |
| Word WAC | `https://<cluster>-word-edit.officeapps.live.com/we/…` | same | §9 |
| RTC hub | `https://<cluster>-collabrtc.officeapps.live.com/rtc2/…` | WOPI access token in query | §9.2 |
| AugLoop | `https://augloop.office.com` | AugLoop token (`AcquireTokenForAugloop.ashx`) | §10.9 |
| Desktop sync | `<WopiSrc>/_vti_bin/Cobalt.ashx` or `…/cellstorage.svc/CellStorageService` | `WopiAccessToken` | §4 |

## 2. Browser Excel — state machine

1. `GET Doc.aspx` → host redirects to `…/x/_layouts/xlviewerinternal.aspx?wopisrc=…&hid=…&uih=…&usid=…`
2. Pre-boot `GetContentBundle` with `X-WacNoAuth:1`, `X-UserType:WOPI`, `X-WacCluster`, `X-UserSessionId`.
3. Edit-session start yields `SessionId` + `TransientEditSessionToken`.
4. Loop: `GetSessionStatus` (default 60 s, floor 2 s, forced 5 s after roster invalidation) with
   `CollaborationState.UserListVersion`, `WorkbookMetadataState.{MetadataVersion,ServerEventVersion}`.
   Apply `ServerEvents` where `EventVersion > ServerEventVersion`; advance cursors; `SecondsBeforeNextPoll`
   overrides the interval; stop after 5 consecutive failures or `X-EndSession`.
5. Presence deltas via `UpdatePresenceUsersV2`; roster from `CollaborationResult.Users`.
6. Write ops (e.g. `SetRichTextCell`) use the same JSON envelope with `MakeInstantaneousChange` /
   `InstantaneousType`; peers converge by poll + `DynamicGridContent.json/GetRangeContentJson`
   (observed: peer fetched the affected range and rendered the new value without reload).
7. `x-iscoauthsession` = `true` iff the session has ≥2 participants (state, not capability).

Required headers: `x-xl-sessionid`, `x-usersessionid`, `x-usertype: WOPI`, `x-waccluster`,
`x-iscoauthsession`, `x-useasyncserviceclient` only on `{GetSessionStatus, PollSessionStatus,
GetRangeContent*, SetCalculationOptions, SetRichTextCell}`, `x-aad-token` on `GetSessionStatus`.

## 3. Browser Word — state machine

1. Same host redirect, cluster `*-word-edit.officeapps.live.com`.
2. Batch/presence/content: `POST /we/OneNote.ashx?perfTag=<op>_<n>&qs=WOPIsrc=<enc>`
   (`GetChanges_new_1`, `EditorsTable_1`, `GetDocumentComponentMetrics_1`).
3. Response envelope (observed, verbatim):
   `{"Responses":[[2, {"OperationId":1,"StatusCode":0,"RawCellStorageErrorCode":"",
   "ServerPageStatsTrace":"","PartMergeInfo":0,"RootCellId":"null","AvailableFileAccess":1,
   "RevisionList":[],"PinRevisionForAugLoopResponse":0,"LastSavedToHostRevisionSequenceNumber":1}]]}`
   First tuple element observed as `2`; its meaning is **[UNK]** (subrequest count or status class).
   Field names are observed; `RevisionList` as change carrier is **[INF]** (empty in a no-change poll).
4. Real-time: `GET /rtc2/findsession?qs=WOPIsrc=…&access_token=<JWT>` then SignalR negotiate at
   `/rtc2/rtchub/negotiate` (client base `/rtc2/`, hub `/rtc2/signalr`).
   Hub methods observed in the client:
   - client→server: `GetCompletePersistentStateWithMetadata`, `SendUpdateNotification`,
     `UpdateClientInfo`, `UpdatePersistentState`
   - server→client: `persistentStateUpdated`, `persistentStateCleared`, `presenceUpdated`,
     `updateNotification`
   `[UNK]` payload schemas of those methods.

## 4. RTC/SignalR encoding

- SignalR Core JSON: handshake `{"protocol":"json","version":1}\n`; messages types 1–7
  (Invocation, StreamItem, Completion, StreamInvocation, CancelInvocation, Ping, Close), fields
  `target`, `arguments`, `invocationId`, `result`, `error`, `sequenceId` for stateful reconnect.
- Transport selection: `availableTransports` list; prefer `WebSockets`, then SSE, then long polling.
- Desktop: `RTC.DLL` is a SignalR Core client (`websocketpp`, `CppRestWebSocketClient`) over TLS.

## 5. Desktop Office — handoff and sync

1. `ms-excel:`/`ms-word:` URI → `protocolhandler.exe "<uri>"` → `HKCR\Excel.Sheet.12\shell\open\command`
   → `CreateProcessW("…\EXCEL.EXE" "<uri>")`; the handler performs **no** network/identity work.
2. Office framework (`MSO.DLL`) owns the URI grammar (`%s%s|u|%s`, `ofe`, `ofv`, `ms-excel:`, `ms-word:`).
3. CSI reads `WopiSrc`, `WopiAccessToken`, `DocumentAccessTokenTtl`, `OfficeCollaborationServiceEndpointUrl`
   from the document's endpoint properties (`OcsEndpointLocatorDoPropertyGet`).
4. Endpoint choice: `WopiSrc + "/_vti_bin/Cobalt.ashx"` when Cobalt-capable and webUrl present;
   otherwise `WopiSrc + "/_vti_bin/cellstorage.svc/CellStorageService"`.
5. Each round: POST with `DocSessionId`, `X-RequestStats`, `Transfer-Encoding: chunked`; subrequests
   from `{BaseDownload, Download, Upload, GetChanges, PutChanges, GetBlobs, PutBlobs, Coauthoring,
   EditorsTable, ExclusiveLock, SchemaLock, IsOnlyClient, WhoAmI, GetDocMetaInfo, GetVersions,
   ServerTime, Rename, Label}`; include knowledge/waterline, `CoauthVersioning`, lock ids,
   `ClientFileId`, `Etag`, `ContentChangeUnit`, `Timeout`.
6. Schema version is **14** for request and response.
7. Presence: WOPI `EditorsTable` XML; locks: `ExclusiveLock`/`SchemaLock` refreshed per
   `CobaltLockTimeout` × `CobaltLockRefreshRatio`.
8. RTC presence/author/caret events travel over `RTC.DLL` (SignalR/WebSocket), same hub family.

## 6. Cobalt body codec (derived)

Type-only marker: `type < 0x40` → `(type<<2)|1` (1 byte); else `(type<<2)|3` (2 bytes LE).
Observed: `0xA5` = type 41 empty, `0x55` = type 21 empty, `0x05` = type 1 empty.
Header+payload: 2-byte form for `type<0x40 && len<0x7f`; 4-byte form for `len<=0x7ffe`;
long form otherwise. Exact bit packing as decompiled:

```
2-byte:  v = (type & 0x3f) | (len << 6);  word = ((v * 2 | flag) << 2)
4-byte:  dword = (((len << 0xe | (type & 0x3fff)) * 2 | flag) << 2) | 2
long:    dword = (type * 2 | flag) << 2 | 0xfffe0002 ; then length via varint writer
```

Element fixed part: `ExtendedGUID` 20 B (`0x00` null, `0x80` + 0x14 raw), `SerialNumber` 24 B
(`0x00` null, `0x80` + 0x18 raw), `u16`, one `[UNK]` descriptor.
`reference/cobalt_header.py` implements the marker/header forms and asserts the observed bytes.

## 7. What blocks full interop (must capture before claiming compatibility)

- Subrequest record: 32-byte layout, wire order `B(20-byte GUID+u32) → token u64 → 0`, node type 4,
  `0xA5` terminator, and kind→op table are now derived in `cobalt-subrequests.md`; remaining
  `[UNK]`: per-kind body bytes, key-u32 meaning, kinds 0–3 key composition, `rt*` serialisers.
- Manifest/scaffold wire records (no reachable serialiser found; refs in `cobalt-subrequests.md`).
- `rt*` subrequest bytes.
- Word batch request body (`OneNote.ashx` POST) and operation ids beyond `GetChanges`.
- RTC hub payload schemas and the WebSocket frame stream.
- AugLoop message serialisation beyond the keepalive fields.

## 8. Conformance vectors (observed)

| Vector | Value |
|---|---|
| URI edit | `ms-excel:ofe|u|<docUrl>` |
| URI view | `ms-excel:ofv|ofc|u|<docUrl>` |
| URI origin | `or|B5F65EF9-A5B1-4887-A968-C779537C8303_<mask>|` |
| Empty batch node | `A5` |
| Empty package node | `55` |
| Empty element node | `05` |
| Word batch response | see §3.3 |
| Poll floor/default | 2 000 ms / 60 000 ms |
| Cobalt schema | 14 |

## 9. Non-goals

No attempt to bypass auth, DRM, or tenant policy; all captures used the operator's own signed-in
session. Identifiers are placeholders.
