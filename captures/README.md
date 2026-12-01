# Two-session live captures

Environment: user's signed-in Chrome, driven through the omp relay. Two background tabs per editor
on the same SharePoint `Doc.aspx` URL (same user, two sessions). Request metadata captured per tab
with the harness; no network interception or TLS mitm was used.

## Excel (`excel-two-session.json`)

- Tab A: selected F30, pressed F2, typed `collab-probe-1201`, Enter.
- A sent `SetRichTextCell`, `DoPendingMerge`, `UpdatePresenceUsersV2`; B (peer) fetched
  `GetSessionStatus`, `DoPendingMerge`, `GetRangeContentJson`, `GetFloatingObjectsV2`,
  `UpdatePresenceUsersV2`.
- B's grid showed the new value without reload. Clusters differed (A `PUS3`, B `GUK4`), so
  propagation is through the service, not a peer socket.
- Caveat: the test value was left in F30 after automated clear attempts failed.

## Word (`word-two-session.json`)

- Both sessions poll `POST /we/OneNote.ashx?perfTag=GetChanges_new_1`.
- Captured response body (identical shape both sessions) is a WOPI batch envelope:
  `{"Responses":[[2,{OperationId,StatusCode,RawCellStorageErrorCode,ServerPageStatsTrace,
  PartMergeInfo,RootCellId,AvailableFileAccess,RevisionList,PinRevisionForAugLoopResponse,
  LastSavedToHostRevisionSequenceNumber}]]}`.
- Peer session rendered the other session's caret (presence), consistent with the RTC/SignalR plane
  documented in `../PROTOCOL-SPEC.md`.
- Hub methods read from the client bundle: client→server `GetCompletePersistentStateWithMetadata`,
  `SendUpdateNotification`, `UpdateClientInfo`, `UpdatePersistentState`; server→client
  `persistentStateUpdated`, `persistentStateCleared`, `presenceUpdated`, `updateNotification`.

## Limits

- WebSocket frame contents for `rtc2/signalr` were not captured (socket lives in a worker/child
  context the relay CDP does not expose); negotiate requests were observed earlier.
- Excel mutation request body was not retained (request evicted before body fetch); the Word batch
  response body above is the concrete payload sample.
