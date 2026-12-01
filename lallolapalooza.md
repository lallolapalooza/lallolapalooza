# Office Web/Desktop Collaboration Protocol — Specification (v3)

> Published copy. Tenant-specific identifiers (host, user, file ids, session guids, identity token)
> are replaced with placeholders; protocol structure, addresses and byte layouts are unchanged.



Scope: Microsoft Excel and Word — web clients (WAC) and desktop clients (EXCEL.EXE/WINWORD.EXE).

Status: v3, local only (not uploaded). Subject binaries are read-only; no Office or tenant state was modified.
Subject: how Microsoft Excel collaborates on a workbook opened from a SharePoint/OneDrive link, and how an `ms-excel:` link is handed to desktop Excel.
Evidence base: live browser capture against the user's tenant, shipped WAC JavaScript bundles, installed Office 16.0.20625.20142 binaries, REA 6.7.0 + Ghidra 12.1.4.

Notation: **[OBS]** observed in artifact/capture, **[INF]** inference, **[UNRESOLVED]** not settled by evidence.

---

## 0. Terms

| Term | Meaning |
|---|---|
| WOPI | MS-WOPI file protocol between a host (SharePoint/OneDrive) and an Office front end |
| WOPI host / `wopisrc` | `https://<tenant>-my.sharepoint.com/personal/<user>/_vti_bin/wopi.ashx/files/<fileId>` |
| WAC | Office Web Apps / Excel Online front end, `https://<cluster>-excel.officeapps.live.com` |
| ECS | Edit/coauthoring session hosted by WAC; identified by `SessionId` + `TransientEditSessionToken` |
| Cobalt | Office's coauthoring/sync engine (MS-FSSHTTPB "cell storage" + knowledge/version vectors), `csi.dll` |
| oldoc | Office Live Document object (`IMsoOLDocument`) representing a server-backed file inside Office |
| RTC | Real-time channel used by desktop Office for host notifications (SignalR Core capable) |
| AugLoop | Office "augmentation loop" real-time service (`augloop.office.com`), used for annotations and the SxS desktop handoff |
| RTC / collabrtc | Real-time coauthoring channel; browser Word uses SignalR Core over WebSocket to `*-collabrtc.officeapps.live.com`; desktop Office uses `RTC.DLL` (SignalR Core + websocketpp) |

---

## 1. Architecture (what talks to what)

```mermaid
flowchart LR
  B[Browser: WAC JS] -- "HTTPS JSON-RPC\nEwaInternalWebService.json" --> W[WAC server cluster]
  B -. "AugLoop WS/HTTP (Excel)" .-> A[augloop.office.com]
  BW["Browser: Word Online"] -- "SignalR Core /rtc2/signalr" --> R["collabrtc.officeapps.live.com"]
  BW -- "WOPI batch /we/OneNote.ashx" --> W
  W -- "WOPI server-to-server\nCheckFileInfo/GetFile/PutFile" --> S[SharePoint / OneDrive WOPI host]
  D[Desktop Excel + OSF + csi.dll] -- "WOPI CheckFileInfo + locks" --> S
  D -- "Cobalt batches (MS-FSSHTTPB cell storage)\nHTTPS" --> S
  D -- "editors table / poll" --> S
  DW["Desktop Word + WWLIB + csi.dll"] -- "Cobalt batches / editors table" --> S
  DW -- "RTC WSS (RTC.DLL, SignalR Core)" --> R
  D -- "RTC WSS (RTC.DLL, SignalR Core)" --> R
  D -. "no direct peer channel" .- B
```

Key structural fact **[OBS]**: in both 200-request captures (Excel and Word) the browser made **0** requests to `contoso-my.sharepoint.com`; all content/state RPC went to the WAC cluster (`usc-excel-…` / `usc-word-edit-…`), and Word's real-time channel to `*-collabrtc.officeapps.live.com`. The only browser request that carries the WOPI URL is `rtc2/findsession` (as a query parameter). Desktop Office, by contrast, contains the WOPI/Cobalt client itself (`csi.dll`: `CheckFileInfo`, `GetCoauthTable`, cell-storage batching). Both sides therefore converge on the service; there is no browser↔desktop channel.

---

## 2. Browser (WAC) side

### 2.1 Bootstrap chain **[OBS]**

1. User opens the SharePoint link:
   `https://contoso-my.sharepoint.com/:x:/r/personal/<user>/_layouts/15/Doc.aspx?sourcedoc={00000000-…}&file=….xlsx&action=default&mobileredirect=true&DefaultItemOpen=1`
2. SharePoint resolves the WOPI source and redirects the browser to a WAC front end. The page that actually served the session (observed as `referer` on every RPC) was:

```
https://usc-excel.officeapps.live.com/x/_layouts/xlviewerinternal.aspx
  ?unified=1&ui=en-US&rs=es-ES
  &wopisrc=https%3A%2F%2Fcontoso-my.sharepoint.com%2Fpersonal%2Fuser-a%2F_vti_bin%2Fwopi.ashx%2Ffiles%2F0f1e2d3c4b5a69788796a5b4c3d2e1f0
  &wdenableroaming=1&mscc=1&wdodb=1
  &hid=11111111-1111-1111-1111-111111111111.0&uih=sharepointcom&wdlcid=en-US
  &jsapi=1&jsapiver=v2
  &corrid=<guid>&usid=<guid>
  &newsession=1&sftc=1&hfto=…&uihit=docaspx&muv=1
  &ats=PairwiseBroker&cac=1&sams=1&mtf=1&sfp=1&sdp=1&hch=1&hwfh=1&dchat=1
  &sc={"pmo":"https://contoso-my.sharepoint.com","pmshare":true}
  &wdorigin=BrowserReload&preseededsessionkey=<guid>&preseededwacsessionid=<guid>
  &ctp=LeastProtected&rct=Normal&afdflight=49&wdredirectionreason=Force_SingleStepBoot
  &xlel=1&instantedit=1
```

3. The page issues a pre-boot XHR `…/EwaInternalWebService.json/GetContentBundle` with `X-WacNoAuth:1`, `X-UserType:WOPI`, `X-WacCluster:<cluster>`, `X-UserSessionId:<guid>`, then loads the bundles.
4. Cluster tokens observed: `usc-excel.officeapps.live.com` with `MachineCluster=GJP1`, `waccluster=GJP1`, header `x-waccluster: GJP1`, `x-officeversion: 16.0.20725.42301` **[OBS]**.

Parameter roles are tabulated in `web-findings.md` §1.2 (evidence: `xlviewer.html`, `EwaTS.js`).

### 2.2 RPC transport and envelope **[OBS]**

Single ASP.NET handler:

```
POST|GET https://<cluster>-excel.officeapps.live.com/x/_vti_bin/EwaInternalWebService.json/<Operation>?waccluster=<cluster>
Content-Type: application/json; charset=UTF-8
```

Common `context` object (observed for `GetSessionStatus`; same base for all ops):

```json
{
  "WorkbookMetadataParameter": { "WorkbookMetadataState": { "MetadataVersion": 0, "ServerEventVersion": 0 } },
  "ClientRequestId": "<guid>",
  "SessionId": "15.POD0000000000000.A108.1.U36.<guid>.5.en-US5.es-ES16.<…>.S24.<token>…",
  "TransientEditSessionToken": "<base64>",
  "PermissionFlags": 786431,
  "Configurations": 5767952,
  "CompleteResponseTimeout": 0,
  "IsWindowHidden": false,
  "IsWindowVisible": true,
  "CollaborationParameter": { "CollaborationState": { "UserListVersion": 3, "CollabStateId": 0 } },
  "MachineCluster": "GJP1",
  "AjaxOptions": 0,
  "ReturnSheetProcessedData": false,
  "MakeInstantaneousChange": false,
  "InstantaneousType": 0
}
```

Headers carried on these calls: `x-xl-sessionid`, `x-usersessionid`, `x-usertype: WOPI`, `x-waccluster`, `x-iscoauthsession`, `x-requested-with`, `x-useasyncserviceclient` (only on `GetSessionStatus`/`PollSessionStatus`/`GetRangeContent*`/`SetCalculationOptions`/`SetRichTextCell`), `x-aad-token` (on `GetSessionStatus`), `x-key`. Security-sensitive header list is defined in `EwaTS.js:593` **[OBS]**.

### 2.3 Coauthoring session semantics **[OBS]**

- `SessionId` = opaque dot-encoded ECS session descriptor; contains a per-edit-session GUID, user identity token, UI/regional cultures, and server build. `TransientEditSessionToken` is the write token for the ECS, attached to every mutation/status call.
- `X-IsCoauthSession` is **state**, not a capability: `X-IsCoauthSession = String(!SessionStateManager.dqa)` with `get dqa(){ return 2 > this.Zn.length }` — i.e. `true` once the session has **≥2 participants** (`EwaTS.js:76`, `:7159`, `:1873`).
- Membership and presence:
  - `UpdatePresenceUsersV2` body `{clientIdsToAdd, clientIdsToRemove, presenceUpdateInitiatorType, changeTokens}`; vocabulary `EditorJoined|EditorMetadataUpdated|EditorLeft|MultipleReasons`, `PresenceType`, `ClientType:"WEB"`, `GeneratedXluid`, `CollabMode`, `ChangeToken`.
  - profile/avatar side channel `POST /x/_layouts/people.ashx?perfTag=ActivityFeed` **[OBS]**.
- State poll `GetSessionStatus` / `PollSessionStatus`:
  - response `CollaborationResult{ Users[]{UserID,UserName,UserEmail,UserColor,IsBot,IsReadOnly}, CollaborationState.UserListVersion, CountOfHumanCoauthors, CountOfBotCoauthors }`, `MergeCount{Current,Pending,SuspensionStartTimestamp}`, `ServerEvents[]{EventVersion,…}`, `StateId`, `SecondsBeforeNextPoll`, `EditSessionHasMultipleCoauthors`.
  - cadence: **default 60 s**, **floor 2 s**, **forced 5 s** after user-list invalidation, server may override via `SecondsBeforeNextPoll`; poll stops after 5 consecutive failures or on response header `X-EndSession`.
  - `ServerEvents` applied when `EventVersion > WorkbookMetadataState.ServerEventVersion`; cursor advanced.
- Optional in-band hold: `AjaxOptions` bit 2 (`wantServerEvents`) requests server-held events; all captured calls had `AjaxOptions: 0` **[OBS]**.

### 2.4 Push channels

| Channel | Evidence | State in capture |
|---|---|---|
| HTTP JSON-RPC poll (above) | live requests | **active** |
| AugLoop (`augloop.office.com`), transport enum `AugLoop_WebSocket=0 / AugLoop_Http=1`; connection query `cluster=&session=&usid=`; keepalive carries `coauthVersionDocId/Xluid/XrevId` | `EwaTS.otherCommon.js:2947`, `:511`; `EwaTS.augmentationloopmanagerservice.js:42` | chunks loaded; socket-level presence **[UNRESOLVED]** |
| RTC client (`EwaTS.rtcnetcoreclientservice.js`) with `RtcEndpointUrl`, `RtcBootToken`, `RtcTransportProtocol`, `RtcFindSessionClientRequestTimeoutInMS=90000` | `xlviewer.html:182`, `clientManifest.exp.js` | **not loaded**; boot values null `[OBS]` |

Negative evidence (exhaustive over `wac/` + `wac2/` + `xlviewer.html`): `new WebSocket` = 0; `wss:` = 1 (inside unused `jquery.signalr.min.js`); no `signalR.start`/`hubConnection` in app code; `EventSource` hits are the app's own event-bus classes; no `ws(s)://` in HTML. **The shipped WAC app code opens no WebSocket by itself** **[OBS]**.

---

## 3. Desktop handoff: the `ms-excel:` URI

### 3.1 Registration **[OBS]**

```
HKCR\ms-excel
  (Default)      = "Url:Excel Protocol"
  URL Protocol   = ""
  UseOriginalUrlEncoding = 1
  DefaultIcon    = C:\Program Files\Microsoft Office\Root\Office16\EXCEL.EXE
  shell\open\command = "C:\Program Files\Microsoft Office\Root\Office16\protocolhandler.exe" "%1"
```

### 3.2 Grammar **[OBS]** (producer: `wac2/EwaTS.openinexcelservice.js`, `pc` `[35493,36441)`)

```abnf
office-uri = scheme ":" token *( "|" token )
scheme     = "ms-excel:"            ; also ms-word:, ms-powerpoint:, ms-visio:, onenote:, office:
token      = action / descriptor / value

ms-excel-uri = "ms-excel:" verbs [params] "u|" doc-uri [ "|f|" session-id ]
verbs        = "ofe|"               ; edit
             / "ofv|"               ; view  (WAC always emits "ofv|ofc|" for Excel)
params       = [ "or|" session-origin "|" ] [ "ct|" click-time-ms "|" ] [ "cid|" correlation-guid "|" ]
```

Fixed order: scheme, verb(s), `or`, `ct`, `cid`, `u`, doc-uri, `f`.

| Token | Payload | Producer | Notes |
|---|---|---|---|
| `ofe` | — | mode ∈ {WriteOnly(2), ForceCheckout(3), WriteLocalCopy(4), OpenInBrowser(5)} | "open for edit" |
| `ofv` | — | mode ∈ {ReadWrite(0), ReadOnly(1)} | "open for view"; ordinary "Open in Desktop" click uses mode 0 ⇒ `ofv|ofc|` |
| `ofc` | — | companion of `ofv` only | semantics **[INF]** (checkout/open-for-copy) |
| `u` | document URL | `workbookContext.ClientUrl` = WAC viewer URL with `wopisrc` | identity of the file travels inside `wopisrc`; no share-id parameter |
| `or` | `B5F65EF9-A5B1-4887-A968-C779537C8303_<bitmask>` | `OpenInClientUtils.QEg()` | host bits (teams 524288, onedrive 131072, owa 262144, assignments 65536, …) OR file-source bits (exchangeonline 1, exchangeonlineconsumer 2, onedrivewopi 4, sharepointonline 8) |
| `ct` | epoch ms | click record | |
| `cid` | GUID | per click | |
| `f` | user session id | `"|f|"+userSessionId` appended **to the document URL** by `tf` (`LVk`, offset 27278) | lets desktop join the same ECS session; gate `DesktopSxSOmitSessionIdFromClientUrlEnabled` can disable |
| `f` (legacy) | `c<GUID>`/`t<GUID>` from `&wdlor=` | `pc` regex `^[ct][A-Fa-f0-9]{8}(-…){4}[A-Fa-f0-9]{8}$` | Word-era path |

Separator encoding: literal `|` on Windows; `encodeURI` (`|`→`%7C`) only on macOS Chrome (`rb`, offset 34129/idempotent guard).

Example shapes:

```
ms-excel:ofv|ofc|or|B5F65EF9-A5B1-4887-A968-C779537C8303_524296|ct|1732896000000|cid|8f3c…|u|https://usc-excel.officeapps.live.com/x/_layouts/xlviewerinternal.aspx?...&wopisrc=…|f|<sessionId>
ms-excel:ofe|u|https://…/xlviewerinternal.aspx?...&wopisrc=…
```

### 3.3 Two producers

1. **Local builder** (above) in the page.
2. **Server-side SxS handoff** (`wac2/EwaTS.desktophandoffurlservice.js`): WAC sends `{featureName:"SxSOpenInDesktop", scenarioName:OPEN, sourceApp:BIZ_CHAT, destinationApp:EXCEL, destinationComponent:APP_CHAT, destinationPlatforms:["Win32"|"MAC"], destinationDocUrl, context, qspOverrides{or,ct,cid}}` to `https://augloop.office.com` (auth: AugLoop token), default 10 s deadline; accepts `generatedLinks[].platformHandoffUrl` only if the platform matches and the URL starts with `ms-office-ai:|ms-word:|ms-excel:|ms-powerpoint:`. On timeout/failure the local builder is used.

### 3.4 Launch mechanics **[OBS]**

`Xb(uri,…)` dispatches via: legacy `navigator.msLaunchUri` → hidden `iframe#OICFrame` → `window.open(uri,"_self")` (Chromium when permitted) → synthetic click on hidden `a#OICLinkTag` (`target=_top`, or `_blank`). Before launching, WAC probes for the handler: MIME `application/x-sharepoint[-webkit]-protocolhandler`, ActiveX `SharePoint.OpenDocuments.{5,4,3,2}`, `npSharePointPlugin`. Failure codes include `ProtocolHandlerIsNull:10`, `PopupBlocked:5`, `LauncherNeeded:3`.

### 3.5 Consumer side (`protocolhandler.exe`)

**[OBS]** 17,054,968 bytes, SHA-256 `26e200b6…31aacdff`; UTF-16 literals `EXCEL.EXE`, `ms-excel`, `ms-word` sit in a scheme-classification table.

Pipeline as decompiled (`handler-launch.md` §3, §5bis):

```
protocolhandler.exe "<uri>"
  main 0x14001b004 → CommandLineToArgvW → argv[1]
  ProtocolHandlerMainClean 0x140013244            (imports only Thrd_id, wcsstr, free)
    GetOpenInfoForUrl 0x14010fa64 → openInfo
    ClassifyOpenInfo 0x1407bc88c → cls
      cls->f10 == 0x11 → early return
      cls->f10 == 0x0F → UrlZone path
      else             → GetUrl; if cls->f228==0 && cls->f14==0x0C:
                           target = Convert(cls->f2b8) | cls->f78 | ""
                           validate → OpenUrlMain 0x14000f07c
    OpenUrlMain 0x14000f07c                      (HTML/MHTML check, ProgID resolution;
                                                  performs NO launch and no registry writes)
  activation wrappers 0x14001042c / 0x1400106ac / 0x140010968 / 0x140010bc0
    msohev!FHevActivateApp(appType=1 /*Excel*/, fileInfo{url}, flags 0x820|0x920)
      HKCR\Excel.Sheet → CurVer = Excel.Sheet.12
      HKCR\Excel.Sheet.12\shell\open\command = "…\EXCEL.EXE" "%1"
      %1 → url (rewriter 0x180032df4; wcsstr(L"\"%1\"") matches the quoted placeholder
                 → uVar5 = 4 → whole placeholder replaced)
      CreateProcessW("…\EXCEL.EXE" "<uri>")
```

- The URI is **not parsed here**: it is duplicated verbatim into `FileInfo+0x08` ("Remote File Name") and logged (`PHevCreateFileInfoFromURL` 0x180030770). No `ofe|/ofv|/|` comparison exists in the handler region `0x14000d000–0x140015000`; `|u|` grammar literals are absent.
- The **handler performs no network or identity work** on this path: the call-graph closure of `ProtocolHandlerMainClean` (1,176 functions) reaches only `SHAssocEnumHandlers`, `SHGetDesktopFolder`, `SHGetSpecialFolderPathW`, `ShellExecuteExW`, `StrRetToBufW`; WinHTTP/WinINet/WebServices/URLMON are linked (delay imports) but unreachable from the closure. MSAL strings (`login.microsoftonline.com`, `Initializing authority from URI …`) have **no code xrefs** in `.text`.
- Verb selection from flags (`msohev` 0x180030fa0): `0x100`→`Show`, `0x001`→`Print`, `0x080`→`ViewProtected`, `0x020`→`OpenAsReadOnly`, `0x002`→`new`, `0x010`→`edit`, default `open`.
- Resulting command lines (observed registry): `open` → `EXCEL.EXE "%1"`; `edit` → `EXCEL.EXE /vu "%1"`; `OpenAsReadOnly` → `/h "%1"`; `ViewProtected` → `/vp "%1"`; `new` → `/n "%1"`; `Print` → `/q "%1"`.
- On this build `HKCR\Excel.Sheet.12` has no `ddeexec`, so the DDE path (`FActivateWithDde`, `[Activate("%1")]`) is not used for Excel.

**Grammar ownership [OBS]:** the `|`-token grammar is shipped in `MSO.DLL` (`…\vfs\ProgramFilesCommonX64\Microsoft Shared\Office16\MSO.DLL`), not in `EXCEL.EXE` or `protocolhandler.exe`. UTF-16 literals there: `%s%s|u|%s` (file offset `0x1e7afd0`), `ofe` (`0x1e7afe8`), `ofv` (`0x1e7aff0`), `msteams:`, `ms-officemobile:`, `ms-project:`, `ms-publisher:`, `ms-spd:`, `ms-access:`, `ms-visio:`, `Lync15:`, `ms-powerpoint:`, `ms-excel:` (`0x1e7b180`), `ms-word:`, plus protocol descriptions `Url:Excel Protocol`, `Url:Word Protocol`, … and the scheme table entries (`ms-excel:` pointer at `0x181e7c848`, global at `0x18233da20`). `EXCEL.EXE` itself contains only the bare literal `ms-excel` (no `ofe`, `ofv`, `|u|`, `ofc`). **[UNRESOLVED]** the exact MSO.DLL parser function (table consumer not yet located).

---

## 4. Desktop Excel collaboration stack

### 4.1 Modules **[OBS]**

`EXCEL.EXE` (81,587,520 B, SHA-256 `424a6a44…d118e52`) imports/references `Csi.dll`, `osf.dll`, `mso*.dll`, `WINHTTP.dll`; at runtime it had loaded `mso20/30/40ui/50/98win32client.dll`, `mso.dll`, `OSF.DLL`, `OSFSHARED.DLL`, `OSFUI.DLL`, `osf99.dll`.

`csi.dll` (9,964,336 B) is the Cobalt Sync Infrastructure and exports the `Csi` namespace:
`CreateCellStorageOverHttp`, `CreateServerAccessOverHttp`, `CreateCellStorageRequest`, `CCellStorageRequestProcessor`, `CreateKnowledge`/`DeserializeKnowledge`/`SaveKnowledgeToProperty`, `GetCellStorageMultiRoundTrip`, `MapSubRequestToCellStorageRequest`, `GetCobaltRequestVersion`/`GetCobaltResponseVersion`, `CobaltLockTimeout`, `CobaltLockRefreshRatio`, `CobaltKnowledgeHandler`, `ICheckFileInfo`, `HrCreateEditorsTableXmlManager`.

`OSF.DLL`/`OSFSHARED.DLL` are Office Solution Framework (11/162 exports, `OSFInitialize`,
`OsfDownloadManager`); they carry no Cobalt/WOPI code. `csi.dll` is the correct target and its
Ghidra analysis succeeded (36,542 procedures, 15,632 strings); `EXCEL.EXE` (81 MB) did not —
the failing sequence aborted in REA's pre-script on an unknown analyzer name (`DWARF`), and a
retry without it did not finish inside the budget, so Excel evidence is Capstone/`.pdata` based.

### 4.2 Endpoints and sync protocol **[OBS]**

On open, Excel asks CSI for the coauth-capable document. CSI reads endpoint properties
`WopiSrc`, `WopiAccessToken`, `DocumentAccessTokenTtl`, `OfficeCollaborationServiceEndpointUrl`
(property getter `OcsEndpointLocatorDoPropertyGet`, `csi.dll` `0x180200bb8`), then builds the
sync endpoint in `csi.dll` `0x1804f9720`:

```
if (flags[+0x158] && flags[+0x159] && webUrl(+0x150))
    url = WopiSrc + "/_vti_bin/Cobalt.ashx"                      ; SharePoint Online, Cobalt-capable
else
    url = WopiSrc + "/_vti_bin/cellstorage.svc/CellStorageService" ; fallback, logs the reason
```

with the literal warning `Server is SP w/Cobalt but webUrl is missing. Using CellStorageSvc endpoint.`
(`0x1804f988d`) and the second endpoint literal `ICellStorages/ExecuteCellStorageRequest`.

Each sync round is one HTTP POST to that endpoint carrying:

- `DocSessionId=<id>` (per-open desktop session id), `X-RequestStats`, `X-ResponseStats`,
  `X-MSEdge-Ref`, `X-ClientRing`, `X-SHIM`, `X-ClientErrorCode`, `SPResponseGuid`;
  `Transfer-Encoding: chunked`; the request builder is `csi.dll` `0x180226968`.
- a cell-storage request whose subrequest types come from
  `{BaseDownload, Download, Upload, GetChanges, PutChanges, GetBlobs, PutBlobs,
   Coauthoring, EditorsTable, ExclusiveLock, SchemaLock, IsOnlyClient, WhoAmI,
   GetDocMetaInfo, GetVersions, ServerTime, Rename, Label}`,
  with `CobaltKnowledge`/waterline, `CoauthVersioning`, `ExclusiveLockId`, `SchemaLockId`,
  `ClientFileId`, `Etag`, `ContentChangeUnit`, `Timeout` (as dumped by the
  `WssCellRequestOptions[...]` telemetry string).
- Cobalt schema version negotiation: both `GetCobaltRequestVersion` and `GetCobaltResponseVersion`
  (`csi.dll` `0x180448630`, decompiled) are leaves returning **14**.
- `IsOnlyClient` is a SOAP call (`http://schemas.microsoft.com/sharepoint/soap/`), used to detect
  single-editor sessions.
- DAV-host fallback paths exist in the same module (`D:lockinfo`, `D:propfind`,
  `X-MSDAVEXTLockTimeout`).

### 4.3 Presence: WOPI `EditorsTable` **[OBS]**

Presence is an **XML editors table** pulled as a WOPI subrequest; Ghidra pseudocode of the
serialiser (`csi.dll` `0x18061a6f0`, quoted in `desktop-findings.md` §4.4) emits
`<EditorsTable>` with `<Editor>` records in the order `CacheID, Timeout, LoginName, FriendlyName,
Metadata, Capabilities, ColorIndex, SupportsRename, JoinCoauthTime`, plus a conditional
`<CSPPPAdditionalInfo>` element and `CoauthStatus`/`WopiApiCalled` telemetry. Polling knobs: `WopiCheckFileInfoInterval`,
`UseReducedPollingForEditorsTable`, `UseConsolidatedEditorsTable`, `RequestFrequency`.

### 4.4 Real-time notifications (RTC) **[OBS]/[INF]**

`csi.dll` links `Rtc.dll` and creates a realtime channel; `EnableSignalRCore` is a **property/flag**
written into the session (25 functions reference it) rather than a transport binding, and RTC is
not started when the server does not answer `PropertyGet`
(`Not starting RTC connection because server does not support PropertyGet request.`). Host
notifications are subscribed/extended through `HostNotificationStateBroadcastSubscribeOrExtendAsync`.
**[UNRESOLVED]** the hub URL/transport actually used (RTC endpoint comes from server state).

### 4.5 Coauth state, locks and version vector

- Locks: WOPI `ExclusiveLock` / `SchemaLock` subrequests; refresh governed by
  `CobaltLockTimeout`, `MinCobaltLockTimeout`, `MaxCobaltLockTimeout`,
  `SetCobaltLockTimeout`, `CobaltLockRefreshRatio`; log line
  `Exclusivelock request finished with this result, Lock Status, Coauth status`.
- WOPI coauth table: `Skipping GetCoauthTable, using data from wopi coauth state`
  (`csi.dll` `0x180619660`), `Wopi file moved or deleted, setting coauth status and lock type to none`.
- Version vector: `coauthVersionXrevId` + `coauthVersionXluid` + `coauthVersionDocId` +
  `capabilities` (serialised by `EXCEL.EXE` `0x14198e3a0`); the same triple is AugLoop session
  metadata and keepalive content on the WAC side.
- `HasCoAuth` is a record in a 10-entry `{char*, len}` property-name table at `EXCEL.EXE`
  `0x143b72740` (no code xref found; consumer unresolved).

### 4.6 Content sync vs. real-time channel **[OBS]**

Two separate transports:

- **Content sync / presence** — HTTP only. Byte scans of `EXCEL.EXE`, `csi.dll`,
  `MSO.FRAMEPROTOCOLWIN32.DLL` show `wss://` = 0, `ws://` = 0; `WebSocket` appears only as .NET
  assembly names, a telemetry enum, and a Copilot error string. Excel's WinHTTP cluster
  (`0x1420c45c0–0x1420c5870`) has no `WinHttpWebSocket*` imports. `MSO.FRAMEPROTOCOLWIN32.DLL` is
  Bond request/response over HTTP/TCP/named pipes.
- **RTC (real-time presence/edits)** — `RTC.DLL` (4,123,456 B) is a SignalR Core client over
  **WebSocket**: `websocketpp`, `CppRestWebSocketClient::start/send/receive`, `UpgradeToWebSocket`,
  `WebSocketCompleteUpgrade`, `WebSocketCloseStatus`, `NEGOTIATE FAILED WITH STATUS CODE`,
  `EnableSignalRCore`, `WebSocketTransportEnabled`, `SignalRCore_WebException`. It imports
  `WINHTTP.dll`, `WS2_32.dll`, `Secur32.dll` (TLS), and `csi.dll` imports `rtc.dll`; `WWLIB.DLL`
  imports `csi.dll`. So the desktop real-time channel **is** WSS-based, but it lives in
  `rtc.dll`, not in the Cobalt code.

---

## 5. Interoperability: how the two sessions meet

1. The `ms-excel:` URI carries the **document identity** (inside `u`'s `wopisrc`) and optionally the WAC **user session id** (`|f|`). The `|f|` value is correlation/telemetry for the launch; it is **not** the desktop's sync session key — desktop creates its own `DocSessionId` for the Cobalt endpoint.
2. Desktop opens the same WOPI file id (`0f1e2d3c4b5a69788796a5b4c3d2e1f0`) that WAC's server side holds, so both attach to the same server-side document state and coauthoring lock domain (`ExclusiveLock`/`SchemaLock`, `GetCoauthTable` vs WOPI coauth state).
3. Convergence is by **version vectors**, not by a shared session stream: WAC tracks `MetadataVersion`/`ServerEventVersion`/`StateId`/`MergeCount`; desktop tracks Cobalt knowledge (`ICellKnowledge`, serial numbers, waterline) plus `coauthVersionDocId/Xluid/XrevId`.
4. Presence/editors converge server-side: WAC `UpdatePresenceUsersV2` + `CollaborationResult.Users`; desktop WOPI `EditorsTable` XML + RTC notifications.
5. Consequence: the "collaboration protocol" is **two client protocols against one service**, not peer-to-peer: WOPI/Cobalt HTTP subrequests (desktop) and WAC JSON-RPC polling (browser), with AugLoop as an optional real-time annotation/handoff layer.

---

## 6. Spec-ready sequence (browser + desktop)

```mermaid
sequenceDiagram
  participant U as User
  participant SP as SharePoint (WOPI host)
  participant WAC as WAC cluster
  participant X as Desktop Excel (OSF+csi)
  U->>SP: GET Doc.aspx (link)
  SP-->>U: 302 to xlviewerinternal.aspx?wopisrc=…
  U->>WAC: GET viewer page + GetContentBundle
  WAC->>SP: WOPI CheckFileInfo/GetFile (server-side)
  U->>WAC: GetSessionStatus / UpdatePresenceUsersV2 (poll)
  U->>WAC: ms-excel: handoff (local build or AugLoop SxS)
  WAC-->>X: protocolhandler.exe "ms-excel:…|u|<doc>|f|<sid>"
  X->>SP: WOPI CheckFileInfo + lock
  X->>SP: Cobalt cell-storage batches (knowledge vectors)
  SP-->>WAC: document state / coauth
  WAC-->>U: CollaborationResult (users, versions, events)
  SP-->>X: editors table / RTC notifications
```

---

## 7. Evidence index

| Claim | Evidence |
|---|---|
| WAC URL, cluster, `waccluster=GJP1` | live capture (`requests-all.json`), referer of RPCs |
| 0 browser→SharePoint requests | live capture host tally |
| JSON-RPC endpoint/ops | captured URLs + `EwaTS.js:389` |
| Envelope fields | captured `context` + `EwaTS.js:569` |
| `X-IsCoauthSession` = ≥2 users | `EwaTS.js:76`, `:7159`, `:1873` |
| Poll 60 s / 2 s / 5 s / server override | `EwaTS.js:1864`, `:1930`, `:1878` |
| `UpdatePresenceUsersV2` schema | `EwaTS.otherCommon.js:1686` |
| No WebSocket in app | exhaustive `rg` counts (`web-findings.md` §3.1) |
| AugLoop transport/keepalive | `EwaTS.otherCommon.js:2947`, `:511`; `EwaTS.augmentationloopmanagerservice.js:42` |
| `ms-excel:` grammar | `EwaTS.openinexcelservice.js` `pc` `[35493,36441)`, `ne` `[38412,38822)` |
| `or` bitmask | `EwaTS.js` `OpenInClientUtils.QEg()` |
| `|f|<sid>` | `openinexcelservice.js` `LVk` offset 27278, `tf` 39282 |
| SxS handoff service | `EwaTS.desktophandoffurlservice.js` |
| Registry mapping | `HKCR\ms-excel` query |
| Excel→csi/osf dependency | Excel string table, loaded-module list |
| Cobalt/WOPI/RTC semantics | `csi.dll` symbol + literal table |
| `protocolhandler.exe` pipeline, argv, no network | `handler-launch.md` (0x140013244, 0x14000f07c, 0x180030fa0, 0x180032df4) |
| `EXCEL.EXE` gets only the raw URI | `handler-launch.md` §5.4 (`PHevCreateFileInfoFromURL` 0x180030770) |
| Grammar literals live in `MSO.DLL` | `scripts/mso_uri.py` scan: `%s%s|u|%s` @0x1e7afd0, `ofe` @0x1e7afe8, `ofv` @0x1e7aff0, `ms-excel:` @0x1e7b180 |
| Cobalt endpoints + selection | `csi.dll` `0x1804f9720`; literals `/_vti_bin/Cobalt.ashx` (0x1807b77a8), `/_vti_bin/cellstorage.svc/CellStorageService` (0x180745180) |
| `WopiSrc`/token source | `csi.dll` `0x180200bb8` (`OcsEndpointLocatorDoPropertyGet`, `WopiSrc`, `WopiAccessToken`) |
| Subrequest vocabulary + `DocSessionId` | `csi.dll` `0x180226968`; `RequestType_*`/`SubRequestType_*` enum |
| Editors table XML | `csi.dll` `0x18061a6f0` |
| Cobalt request version = 14 | `csi.dll` `0x180448630` (`mov eax,0xe; ret`) |
| No WebSocket in desktop stack | `desktop-findings.md` §4.6 byte scans |
| `XlFileProtocolManager` disassembly | `excel-disasm.md` §4.1–4.3 (0x142c2c8e0, 0x141888ac0, 0x1416c1610) |
| Word web cluster/handlers | live capture `word-requests.json` (`usc-word-edit`, `/we/OneNote.ashx`) |
| Word RTC service + negotiate | `GET /rtc2/findsession`, `POST /rtc2/rtchub/negotiate` (captured) |
| Word RTC hub path + client | `wordjs/wordeditords.collab.js` (`/rtc2/`+`signalr`,`findsession`); `wordeditords.rtc.js` (SignalR, WebSocket transport, `onopen`) |
| Desktop Word uses CSI/Frame | `WWLIB.DLL` import table (`csi.dll`, `mso.frameprotocolwin32.dll`) |
| Desktop RTC is WSS SignalR | `RTC.DLL` strings `websocketpp`, `CppRestWebSocketClient`, `UpgradeToWebSocket`, `EnableSignalRCore`; imports `WINHTTP/WS2_32/Secur32` |

## 8. Open questions

1. Which MSO.DLL function consumes the `%s%s|u|%s` / `ofe` / `ofv` / scheme table (parser not yet located; the data is confirmed present).
2. The branch code is decompiled (`cls->f10 == 0x0C` proceeds, `0x0F` = UrlZone, `0x11` = early return); which classification `GetOpenInfoForUrl` produces for an opaque `ms-excel:` URI is still unproven (the classifier is a statically linked vtable in `0x14010f978`).
3. RTC hub URL and transport selection inside `Rtc.dll` (`EnableSignalRCore` is only a session property).
4. Whether AugLoop's socket was actually connected for this tenant/session (chunks loaded; no socket-level capture).
5. Semantics of `ofc`, `ofs`, `nft`, `t` as consumed by desktop (only `ofe`/`ofv` are load-bearing for Excel).
6. Desktop `CheckFileInfo` URL/token path: properties read from `OcsEndpointLocator`; how Office stamps them onto the file before CSI runs.
7. Word RTC WebSocket frame stream (transport proven by client code + negotiate; frames not captured because the socket lives in a worker/child context).
8. Word Online's client-side `ms-word:` builder was not in the loaded chunks; whether the handoff always goes through the server-side SxS service.
9. Which exact `MSO.DLL` routine consumes the scheme/verb table (data confirmed; consumer not located by aligned xref scan — likely indirect table access).

---

## 9. Word Online and desktop Word

### 9.1 Word Online bootstrap **[OBS]**

Target: `https://contoso-my.sharepoint.com/:w:/r/personal/<user>/_layouts/15/Doc.aspx?sourcedoc={00000000-0000-0000-0000-000000000002}&file=sample.docx&action=default&mobileredirect=true`

Live capture (200 requests, relay to the signed-in Chrome) shows:

- WAC cluster: `https://usc-word-edit.officeapps.live.com` (`/we/...`), telemetry `waccluster=PUS1`,
  build `20261119.6`.
- WOPI source: `https://contoso-my.sharepoint.com/personal/user-a/_vti_bin/wopi.ashx/files/1a2b3c4d5e6f708192a3b4c5d6e7f809`.
- Front-end scripts are **`wordeditords.*`** (`wordeditords.collab.js` 208 KB, `wordeditords.rtc.js`
  101 KB, `wordeditords.box4.dll2/3/4.js`, `wordeditords.saveacopyactor.js`, …) served from
  `res.public.onecdn.static.microsoft/officeonline/hashed/<hash>/`.
- WAC-side RPC handlers under `/we/`: `RoamingServiceHandler.ashx`, `PolicyHandler.ashx`,
  `people.ashx`, `renamehandler.ashx`, `translation.ashx`, `AddinServiceHandler.ashx`,
  `O365ShellServiceProxy.ashx`, `afhs/Favorites.ashx`, and the WOPI batch proxy
  **`/we/OneNote.ashx`** with `perfTag=GetChanges_new_1`, `perfTag=EditorsTable_1`,
  `perfTag=GetDocumentComponentMetrics_1` (POST, 200).
- `people.ashx` and `translation.ashx` carry the `WOPIsrc` query value, i.e. the WOPI source is
  re-emitted to each handler exactly as in Excel.

### 9.2 Word Online collaboration = WOPI batch + RTC SignalR **[OBS]**

- Content/batch ops arrive as WOPI subrequests proxied through `OneNote.ashx`; the perf tags
  `GetChanges`, `EditorsTable` match the desktop Cobalt subrequest vocabulary (§4.2).
- Real-time channel is explicit in the bundles (`wordeditords.collab.js`):

```js
y = (serverProvidedBase || "/rtc2/");          // RTC base
const hubUrl = y + "signalr";                   // SignalR Core hub
const findSession = y + "findsession";          // session discovery
```

- Observed requests:
  - `GET https://usc-collabrtc.officeapps.live.com/rtc2/findsession?qs=WOPIsrc=<enc>&access_token=<JWT>` (200; OPTIONS 204 on retry)
  - `POST https://pus2-collabhubrtc.officeapps.live.com/rtc2/rtchub/negotiate?qs=WOPIsrc=<enc>&access_token=<JWT>` (200)
- The JWT is a SharePoint WOPI access token (`nameid`/`cachkey`/`sharingid` claims visible in the
  query), i.e. RTC is authorised with the same WOPI identity.
- The client library `wordeditords.rtc.js` is a **SignalR Core JavaScript client**: it reads
  `availableTransports`, prefers transport `1` = WebSocket (`if(!Ea.Kd.WebSocket) throw …`,
  `new naj(...)`, `aa.onopen`, "WebSocket connected to …", "WebSocket failed to connect"),
  and falls back to EventSource / LongPolling. It negotiates (`/negotiate`, `negotiateVersion`,
  `connectionToken`) exactly as observed.
- Presence: `EditorsTableNotifier` and `Box4.Presence.PresenceController`; the bundle even warns
  `"User names in EditorsTable and RTC don't match"` — presence is merged from the WOPI editors
  table and the RTC roster.

**Contrast with Excel Online [OBS]:** Excel's loaded bundles contain no `new WebSocket` and its
collaboration runs on `EwaInternalWebService.json` polling. Word's loaded bundles ship a full
SignalR/WebSocket client and open an RTC session. So "Office web collaboration" is not one
transport: Excel = HTTP JSON-RPC poll; Word = WOPI batch + RTC WebSocket (SignalR Core).

**[UNRESOLVED]** the actual WebSocket frame stream was not captured: the socket is created in a
worker/child context that the relay's page-level CDP did not expose (negotiate is observed, frames
are not). The transport is nevertheless fixed by the client code and by the negotiate exchange.

### 9.3 Desktop Word **[OBS]**

- `WINWORD.EXE` is a 1,557,304-byte launcher stub; the engine is `WWLIB.DLL` (61,429,048 B).
- `WWLIB.DLL` imports **`csi.dll`** and **`mso.frameprotocolwin32.dll`** — the same Cobalt/Frame
  stack as Excel.
- Collaboration strings in `WWLIB.DLL`: `DocSessionId`, `Csi::CsiErrorCode`,
  `_HandleCsiErrorInBroadcastUpdateAsync` (+ `RtcException` variant), `COAIolDoc::UnregisterRtcHandlers`,
  `Word_RtcPresence`, `Rtc SharedCP From CP Start/End`, `Rtc Caret Op`, `RtcAuthor`,
  `UpdateRtcAuthorInformation`, `CoauthMerge`, `FDisableDeepSleepForCoauthv3`,
  `EnableTxbxContentMonolithCoAuth`, `EnableCoauthUndo`, `Coauth status waking from deep sleep`.
- `csi.dll` imports `rtc.dll`; `RTC.DLL` is the SignalR Core/websocketpp WSS client (§4.6).
- Therefore desktop Word runs the identical two-plane model: **Cobalt over HTTP** for document
  content/presence/locks (`csi.dll`), **RTC over WSS** for real-time author/caret/selection events
  (`rtc.dll`, driven by `WWLIB.DLL`).

### 9.4 Excel vs Word comparison

| Plane | Excel Online (browser) | Word Online (browser) | Desktop Excel | Desktop Word |
|---|---|---|---|---|
| Host front end | `usc-excel.officeapps.live.com/x/` | `usc-word-edit.officeapps.live.com/we/` | — | — |
| WOPI source | `/_vti_bin/wopi.ashx/files/<id>` (server-side) | same (also in `findsession` query) | same (CSI property) | same (CSI property) |
| Content/state RPC | `EwaInternalWebService.json/{GetSessionStatus,UpdatePresenceUsersV2,…}` | `/we/OneNote.ashx?perfTag={GetChanges,EditorsTable,…}` | `Cobalt.ashx` / `cellstorage.svc` subrequests | same (via `csi.dll`) |
| Presence | `CollaborationResult.Users` | `<EditorsTable>` + RTC roster | WOPI `<EditorsTable>` XML | same + `Word_RtcPresence` |
| Real-time push | AugLoop (feature-gated; no WS in loaded app code) | SignalR Core `/rtc2/signalr` over WebSocket | `RTC.DLL` SignalR Core WSS | `RTC.DLL` SignalR Core WSS |
| Version vector | `MetadataVersion`/`ServerEventVersion`/`StateId` | WOPI/coauth state | Cobalt knowledge + `coauthVersion*` triple | same |
| Desktop handoff | `ms-excel:ofe|u|…` | `ms-word:` (grammar in `MSO.DLL`) | — | — |

### 9.5 Word handoff **[OBS]/[UNRESOLVED]**

- `MSO.DLL` ships the same grammar table for Word: `ms-word:` at file offset `0x1e7b198`
  (adjacent to `ms-excel:` `0x1e7b180`), plus `Url:Word Protocol`; `protocolhandler.exe` contains
  `ms-word` and handles it with the same pipeline as `ms-excel` (§3.5), i.e. Word receives the raw
  `ms-word:` URI as its only argument.
- **[UNRESOLVED]** the Word Online page's local builder for `ms-word:` was not present in the
  loaded `wordeditords.*` chunks (no `ms-word:`/`ofe|u|` literals found); the handoff is expected to
  come from the server-side `SxSOpenInDesktop` service (§3.3) or from a chunk not loaded during the
  capture.

---

## 10. Wire-format annex

This annex is the "what is sent, what comes back, in what shape" reference. Everything is labelled
by evidence class; nothing here is invented to fill a gap.

### 10.1 `ms-excel:` / `ms-word:` URI (grammar) **[OBS]**

```abnf
office-uri = scheme ":" token *( "|" token )
scheme     = "ms-excel:" / "ms-word:" / "ms-powerpoint:" / "ms-visio:"
           / "onenote:" / "ms-project:" / "ms-publisher:" / "ms-access:"
           / "ms-infopath:" / "office:"
token      = action / descriptor / value
action     = "ofe" / "ofv" / "ofc" / "ofs" / "nft" / "osp" / "t"   ; valueless flags
descriptor = "u" / "f" / "s" / "or" / "ct" / "cid" / "i" / "c" / "p"
value      = 1*( %x00-7B / %x7D-10FFFF )        ; any char except "|"

word-or-excel = scheme ":" verbs [ "or|" origin "|" ] [ "ct|" ms "|" ]
                [ "cid|" guid "|" ] "u|" doc-uri [ "|f|" session-id ]
verbs         = "ofe|" | "ofv|ofc|" | "ofv|ofs|t|" | "ofe|ofs|t|" | "nft|ofc|"
origin        = "B5F65EF9-A5B1-4887-A968-C779537C8303_" 1*DIGIT
```

| Token | Direction | Type | Value / semantics | Evidence |
|---|---|---|---|---|
| `ofe` | WAC→desktop | flag | open for edit (mode 2/3/4/5) | `pc` `[35493,36441)` |
| `ofv` | WAC→desktop | flag | open for view (mode 0/1); always paired with `ofc` | same |
| `ofc` | WAC→desktop | flag | valueless companion of `ofv`; consumer semantics unproven | same |
| `u` | WAC→desktop | URL | WAC viewer URL; file identity rides in its `wopisrc` query | `pc`, live capture |
| `or` | WAC→desktop | string | fixed GUID `_` host/source bitmask | `OpenInClientUtils.QEg()` |
| `ct` | WAC→desktop | int64 | click time, epoch ms | `Sc.epochClickTime` |
| `cid` | WAC→desktop | GUID | per-click correlation id | `Gvd()` |
| `f` | WAC→desktop | string | `userSessionId`, appended to the document URL by `tf` | `LVk` offset 27278 |

Escaping: literal pipe on Windows; `encodeURI` (`|`→`%7C`) only on macOS Chromium.

### 10.2 WAC JSON-RPC (Excel Online) — request **[OBS]**

```
POST|GET https://<cluster>-excel.officeapps.live.com/x/_vti_bin/EwaInternalWebService.json/<Op>?waccluster=<token>
Content-Type: application/json; charset=UTF-8
```

| Field (path) | Type | Observed / meaning | Evidence |
|---|---|---|---|
| `ClientRequestId` | GUID | per request | captured `context` |
| `SessionId` | string | opaque dot-encoded ECS descriptor (GUID, identity token, cultures, build) | captured `context` |
| `TransientEditSessionToken` | base64 string | write token for the ECS | captured `context` |
| `PermissionFlags` | int | `786431` observed | captured `context` |
| `Configurations` | int | `5767952` observed | captured `context` |
| `CompleteResponseTimeout` | int | `0` observed | captured `context` |
| `IsWindowHidden` / `IsWindowVisible` | bool | visibility state | `EwaTS.js:569` |
| `CollaborationParameter.CollaborationState.UserListVersion` | int | echoes last roster version | captured `context` |
| `CollaborationParameter.CollaborationState.CollabStateId` | int | `0` observed | captured `context` |
| `MachineCluster` | string | e.g. `GJP1` | captured `context` |
| `AjaxOptions` | int bitmask | bit 0 = object model, bit 1 = want server events | `EwaTS.js:569` |
| `ReturnSheetProcessedData` | bool | op-specific | `EwaTS.js:569` |
| `MakeInstantaneousChange` / `InstantaneousType` | bool/int | writer flags for mutation ops | `EwaTS.js:569` |
| `WorkbookMetadataParameter.WorkbookMetadataState.MetadataVersion` | int | metadata cursor | captured `context` |
| `WorkbookMetadataParameter.WorkbookMetadataState.ServerEventVersion` | int | server-event cursor | captured `context` |
| `ClientRevisions.Min` / `.Max` / `.MaxFromBlockCache` | int | client revision window | captured `context` |
| `MergeCount.Current` / `.Pending` / `.SuspensionStartTimestamp` | int/int/null | merge backlog | captured `context` |
| `HasAnyNonOcsCoauthor` | bool | `false` observed (producer not in captured bundles) | captured `context` |

Headers (request): `content-type`, `x-xl-sessionid`, `x-usersessionid`, `x-usertype: WOPI`,
`x-waccluster`, `x-iscoauthsession`, `x-requested-with`, `x-useasyncserviceclient` (only on
`GetSessionStatus`/`PollSessionStatus`/`GetRangeContent*`/`SetCalculationOptions`/`SetRichTextCell`),
`x-aad-token` (on `GetSessionStatus`), `x-key`, `x-correlationid`.
Response headers: `X-EndSession` (terminate), `X-OfficeVersion`, `X-Office-TokenExpired`.

### 10.3 WAC JSON-RPC — response **[OBS from code + captured request shape]**

| Field | Type | Meaning |
|---|---|---|
| `StateId` | int/string | opaque state cursor |
| `SecondsBeforeNextPoll` | int | server-directed poll interval |
| `CollaborationResult.CollaborationState.UserListVersion` | int | roster version cursor |
| `CollaborationResult.Users[]` | array of `{User:{UserID,UserName,UserEmail,UserColor,IsBot,IsReadOnly}}` | roster |
| `CollaborationResult.CountOfHumanCoauthors` / `CountOfBotCoauthors` | int | counts |
| `MergeCount{Current,Pending}` | int | merge backlog (applied when `SessionId` matches) |
| `ServerEvents[]` | array of `{EventVersion, …}` | applied when `EventVersion > ServerEventVersion` |
| `EditSessionHasMultipleCoauthors` | bool | multi-editor flag |
| `WorkbookMetadataState` | `{MetadataVersion, ServerEventVersion}` | cursors |

Presence request (`UpdatePresenceUsersV2`):

```json
{ "clientIdsToAdd": [...], "clientIdsToRemove": [...],
  "presenceUpdateInitiatorType": <int>, "changeTokens": [...] }
```

Presence vocabulary: `PresenceType`, `ClientType:"WEB"`, `GeneratedXluid`, `CollabMode`,
`ChangeToken`, `EventReason ∈ {EditorJoined, EditorMetadataUpdated, EditorLeft, MultipleReasons}`,
`Source`, `Editors`, `ClientId`/`Id`, `CommandTimeInMs`, `PreviewModeAC` (`EwaTS.js:74-75`).

Cadence: `GetSessionStatus`/`PollSessionStatus` default **60 s**, floor **2 s**, forced **5 s** after
roster invalidation, override via `SecondsBeforeNextPoll`; stop after 5 consecutive failures or on
`X-EndSession`.

### 10.4 Word Online WOPI batch **[OBS URL / UNRESOLVED body]**

```
POST https://usc-word-edit.officeapps.live.com/we/OneNote.ashx?perfTag=<op>_<n>&qs=WOPIsrc=<enc>
```

Observed `perfTag` values: `GetChanges_new_1`, `EditorsTable_1`, `GetDocumentComponentMetrics_1`.
The body is not in the capture (no request bodies retained); operation names match the Cobalt
subrequest vocabulary (§10.6). `people.ashx`/`translation.ashx`/`PolicyHandler.ashx` carry `WOPIsrc`
as a query value.

### 10.5 RTC (real-time) — browser Word and desktop Office

Browser Word **[OBS]**:

```
GET  https://<cluster>-collabrtc.officeapps.live.com/rtc2/findsession?qs=WOPIsrc=<enc>&access_token=<WOPI JWT>
POST https://<cluster>-collabhubrtc.officeapps.live.com/rtc2/rtchub/negotiate?qs=WOPIsrc=<enc>&access_token=<WOPI JWT>
```

SignalR client: base `/rtc2/`, hub `/rtc2/signalr`, SignalR Core negotiate
(`negotiateVersion`, `connectionToken`), transport preference WebSocket, fallbacks
EventSource/LongPolling. **[UNRESOLVED]** the WebSocket URL returned by negotiate and the hub
method payloads (frames not captured; the socket lives in a worker/child context).

Desktop Office **[OBS code]**: `RTC.DLL` = SignalR Core client over WebSocket (`websocketpp`,
`CppRestWebSocketClient`, `UpgradeToWebSocket`, `NEGOTIATE FAILED WITH STATUS CODE`), TLS via
`Secur32`, HTTP upgrade via `WINHTTP`/`WS2_32`. Frame schema is SignalR Core JSON (not captured).

### 10.6 Desktop Cobalt HTTP batch (Excel and Word) **[OBS]**

```
POST <WopiSrc>/_vti_bin/Cobalt.ashx                                  ; SharePoint Online, Cobalt-capable
POST <WopiSrc>/_vti_bin/cellstorage.svc/CellStorageService           ; fallback
  DocSessionId: <id>
  X-RequestStats / X-ResponseStats / X-MSEdge-Ref / X-ClientRing / X-SHIM / X-ClientErrorCode / SPResponseGuid
  Transfer-Encoding: chunked
```

| Element | Values / meaning |
|---|---|
| Subrequest type | `BaseDownload, Download, Upload, GetChanges, PutChanges, GetBlobs, PutBlobs, Coauthoring, EditorsTable, ExclusiveLock, SchemaLock, IsOnlyClient, WhoAmI, GetDocMetaInfo, GetVersions, ServerTime, Rename, Label` |
| Cell request options | `Etag, ContentChangeUnit, ClientFileId, SchemaLockId, ExclusiveLockId, Timeout, LastModifiedTime, GetFileProps, CoauthVersioning, ExpectNoFileExists` |
| Version | Cobalt request/response schema **14** (`0x180448630`) |
| Knowledge | `ICellKnowledge`, serial numbers + `CobaltKnowledge`/waterline exchanged every round |
| Detect single editor | `IsOnlyClient` — SOAP envelope to `http://schemas.microsoft.com/sharepoint/soap/` |
| Locks | refresh via `CobaltLockTimeout`, `CobaltLockRefreshRatio`; `ExclusiveLock`/`SchemaLock` subrequests |

Editors table (presence), XML **[OBS element order]**:

```xml
<EditorsTable CoauthStatus="…" CurrentId="…" Visible="…" LockId="…">
  <Editor>
    <CacheID/><Timeout/><LoginName/><FriendlyName/><Metadata/><Capabilities/>
    <ColorIndex/><SupportsRename/><JoinCoauthTime/>[<CSPPPAdditionalInfo/>]
  </Editor>
</EditorsTable>
```

### 10.7 Coverage matrix — what this spec does and does not define

| Area | Grammar | Field schema | Example values | Status |
|---|---|---|---|---|
| `ms-excel:` / `ms-word:` URI | ABNF + token table | yes | yes | complete |
| WAC JSON-RPC envelope | HTTP/JSON | request fields typed; response fields listed | captured `context` | good, not exhaustive per op |
| Presence RPC | JSON | request fields + vocabulary | no body captured | good |
| Word WOPI batch | URL + perfTags | op names only | no | body unresolved |
| RTC browser | URL + SignalR client | negotiate path only | no frames | partially unresolved |
| RTC desktop | SignalR Core/WSS | transport proven; frame schema not captured | no | transport-only |
| Cobalt batch | endpoint + subrequest enum + option names | option names; binary cell encoding **not** defined | no | envelope-level only |
| EditorsTable | XML element order | element names + attrs | no | shape-level |
| Cobalt binary (MS-FSSHTTPB) | — | not derived | — | out of scope: see MS-FSSHTTPB |
| AugLoop annotations | URL/transport | no | no | out of scope |

### 10.8 Cobalt cell-storage payload structure (MS-FSSHTTPB) **[OBS symbols / INF layout]**

The HTTP envelope is fully specified above; the **body** is an MS-FSSHTTPB cell-storage batch.
`csi.dll` proves the structure through its serialiser surface (exports/strings), but the byte layout
is not re-derived here — that is MS-FSSHTTPB's job.

| Layer | Object(s) in `csi.dll` | Meaning **[OBS]** |
|---|---|---|
| Batch | `CellStorageRequest`, `CCellStorageRequestProcessor`, `CellStorageXML::WriteRequestResponse` | one POST carries one request batch |
| Subrequest | `ICellStorageRequest` / `ICellStorageResponse`, `MapSubRequestToCellStorageRequest`, `MapCellStorageResponseToSubRequest` | typed subrequests (§10.6 enum) inside the batch |
| Binary proxy | `CreateCellBinaryRequestProxy`, `ICellStorageBinary`, `CDataElementPackage` | binary cell payload wrapper |
| Manifest | `CCellManifestScaffold`, `CreateRevisionManifestScaffold`, `CreateObjectGroupScaffold`, `ICellManifest`, `RevisionManifest`, `ObjectGroup` | per-revision manifest tree: manifest → revision manifests → object groups → cells |
| Cell identity | `ExtendedGUID` (MsoCF), `SerialNumber` (CsiCell), `AddSerialNumber`, `EnsureCellKnowledge`, `FGetCellKnowledge` | each cell/object keyed by GUID + serial number |
| Knowledge | `IKnowledge`, `ICellKnowledge`, `CreateKnowledge`, `DeserializeKnowledge`, `SaveKnowledgeToProperty`, `AddSerialNumber`, `CobaltKnowledgeHandler`, `CobaltHostKnowledgeSize` | version vector exchanged every round ("Learned knowledge AFTER query SERVER changes") |
| Versioning | `GetCobaltRequestVersion` / `GetCobaltResponseVersion` = **14** | schema version stamped on the batch |

Flow implied by the object names and log strings **[OBS log strings / INF order]**:

```
client → server : RequestBatch(
                    subrequests[ Download | GetChanges | Coauthoring | EditorsTable | Upload | PutChanges | … ],
                    client Knowledge,
                    data-element package for writes,
                    CoauthVersioning + lock ids + ClientFileId + Etag + ContentChangeUnit )
server → client : ResponseBatch(
                    per-subrequest status,
                    new/updated cells + blobs,
                    merged Knowledge (serial numbers advanced),
                    CoauthStatus / lock status,
                    EditorsTable XML as its own subrequest response )
```

Realtime blobs use the `rtPutBlob` / `rtGetBlobByKeySubRequest` / `rtGetChangesSinceSequenceNumberSubRequest`
family — a sequence-numbered side channel inside the same batch vocabulary.

#### Derived encoding (from decompiled `csi.dll`; full detail in `cobalt-wire.md`) **[OBS code]**

The wire grammar is a **compact node header codec**, not fixed magic bytes:

```
type-only marker   : type < 0x40 ? ((type << 2) | 1)              [1 byte]
                                   : ((type << 2) | 3)              [2 bytes LE]
header + payload   : type < 0x40 && len < 0x7f : ((type & 0x3f) | (len << 6)) << 2 | flag
                     len <= 0x7ffe            : ((len << 0xe | (type & 0x3fff)) * 2 | flag) << 2 | 2
                     else                     : 4-byte header + varint length
```

Consequences **[OBS]**: byte `0xA5` = type 41 (`0x29`) with no payload, `0x55` = type 21 (`0x15`),
`0x05` = type 1 — i.e. the batch/package/element "terminators" are just the empty form of their own
node type (brace-delimited trees), not opcodes.

```
RequestBatch   <T=0x29 flag=1 len> header buffers (≤16)          [OBS]
               per subrequest: <T=0x04 flag=0 len> 32-byte record [OBS shape]
                               [subrequest body buffers]         [UNK]
               <0xA5> empty T=0x29                               [OBS]
DataElementPkg <T=0x15 flag=1 len> header buffers                [OBS]
               DataElement*  …  <0x55> empty T=0x15              [OBS]
DataElement    <T=0x01 flag=1 len>                              [OBS]
                 ExtendedGUID 20 B (0x00 null | 0x80 + 0x14 raw) [OBS marker/size]
                 SerialNumber 24 B (0x00 null | 0x80 + 0x18 raw) [OBS marker/size]
                 u16 (cell-size-like, masked 0xffff)             [OBS width]
                 [1 descriptor slot unresolved]                  [UNK]
               type-specific payload, dispatch on 1..6/10        [OBS]
               <0x05> empty T=0x01                              [OBS]
Knowledge      container T=0x10 → child T=0x44 → 16-byte key + payload
               IKnowledge ctor writes u32 0xc, u32 7, u32 0xffffffff, u32 0  [OBS]
```

Wire-level subrequest kinds (distinct from the API enum names in §10.6) **[OBS]**:
`0 QueryExpectedAccess, 1 QueryChanges, 2 QueryKnowledge, 3 QueryDataElements,
4 QueryRawStorageDump, 5 QueryDiagnosticStorageInfo, 6 PutChanges, 7 PutRawStorageDump`.

Still unknown **[UNK]**: payload of the ≤16 batch-header buffers; which 32-byte subrequest dword is
type/priority/token; on-wire slot of the element type discriminator; the 4th element descriptor;
manifest/scaffold wire records (no reachable serialiser); whether the `0x2225e6xx`/`0x223113xx`
values are on-wire property ids; `rt*` subrequest bytes.

### 10.9 AugLoop annotations (Excel real-time side channel) **[OBS literals]**

AugLoop messages are annotation envelopes, not workbook deltas. Observed vocabulary
(`wac2/EwaTS.augmentationloopmanagerservice.js`, `wac/EwaTS.otherCommon.js`):

| Item | Value / shape |
|---|---|
| Transport enum | `AugLoop_WebSocket=0`, `AugLoop_Http=1` |
| Endpoint | `AugLoopCloudALServiceUrl`, prod `https://augloop.office.com`, `augloop-int.officeppe.com/v2`, `augloop-test`, `augloop-dogfood`, `test.augloop.office365.microsoft.com`, `msit.augloop.svc.cloud.microsoft` |
| Connection query | `cluster=<MachineCluster>&session=<hashed SessionId>&usid=<UserSessionId>` |
| Core annotations | `AugLoop_Core_Annotation`, `_BinaryClassificationAnnotation`, `_Blob`, `_ClaimsChallengeAnnotation`, `_ExecutionCorrelatedAnnotation`, `_StreamAnnotation`, `_TaskAnnotation`, `_TaskCancelAnnotation`, `_TaskGetResultAnnotation`, `_TaskInformationAnnotation`, `_TaskResourceAnnotation`, `_TaskResult` |
| Excel session annotation | `AugLoop_Excel_Session_Protocol_ObserverStatusAnnotation { annotationType, isSeedingRequired }` |
| Excel keepalive | `{ activeWorksheetId, coauthVersionXrevId, coauthVersionXluid, coauthVersionDocId }` (debounce 200 ms, cap 1 s, active ≤300 s after last successful stateful request) |
| REST fallback | `RestActionUrl` + `_api/augloopMetadata?wdRestQuery=metadataVersion=<n>&activeWorksheetId=<id>&workbookCoauthVersion=<prev>` |

### 10.10 SignalR Core (RTC) handshake and frames **[OBS client code / UNRESOLVED captured frames]**

Browser Word client (`wordeditords.rtc.js`) implements SignalR Core JSON protocol. Rows marked
**[INF]** are the protocol standard reconstructed from the client's parser (no frames captured);
the negotiate exchange itself is **[OBS]** on the wire.

| Stage | Wire form |
|---|---|
| Negotiate | `POST <base>/negotiate?negotiateVersion=<n>&…` → `{ connectionId, connectionToken, availableTransports:[{transport, transferFormats}], useStatefulReconnect }` |
| Transport pick | `availableTransports` order; transport `1` = `WebSockets` (requires `WebSocket`), `2` = `ServerSentEvents` (requires `EventSource`), else long polling |
| WebSocket URL **[INF]** | `wss://<host><base>?id=<connectionToken>`, with the access token from negotiate/handshake |
| Handshake **[INF]** | text frame `{"protocol":"json","version":1}\n` |
| Message types | `1` Invocation `{type,target,arguments,invocationId?}`, `2` StreamItem, `3` Completion `{invocationId,result|error}`, `4` StreamInvocation, `5` CancelInvocation, `6` Ping, `7` Close, `8`/`9` stateful-reconnect sequence |
| Errors | `SignalRCore_WebException`, `NEGOTIATE FAILED WITH STATUS CODE`, `"Close message received from server"` |

Desktop Office uses the same protocol family through `RTC.DLL` (C++ websocketpp client).

**[UNRESOLVED]** captured frames, hub method names, and RTC payload schemas — the socket is created
in a worker/child context the relay CDP did not expose. Capture recipe: attach a CDP session to the
out-of-process frame/worker (`Target.setAutoAttach`), or record TLS with mitmproxy/Fiddler and
decode the WebSocket upgrade + frames.

### 10.11 Word WOPI batch body — capture status **[UNRESOLVED]**

Observed request line only:

```
POST /we/OneNote.ashx?perfTag=<op>_<n>&qs=WOPIsrc=<enc>
```

Body and response are **not** in the capture: Puppeteer's page-level `request.postData()` /
`response.text()` and CDP `Network.getRequestPostData` / `getResponseBody` returned nothing because
the WAC document executes in an out-of-process frame. To close this: attach CDP to the OOPIF target
and repeat, or record the TLS session. Operation names (`GetChanges`, `EditorsTable`,
`GetDocumentComponentMetrics`) match the Cobalt subrequest vocabulary in §10.6, so the body is
expected to be the Word flavour of the same batch format.

### 10.12 Coverage matrix update

| Area | Grammar | Field schema | Example values | Status |
|---|---|---|---|---|
| Cobalt batch envelope | HTTP + subrequest enum | option fields | yes | good |
| Cobalt binary body | code-derived header codec + node types (§10.8) | ExtGUID 20 B, SerialNumber 24 B, subrequest kinds 0–7, knowledge containers | header bytes `0xA5/0x55/0x05` | code-derived; subrequest payloads + manifests still [UNK] |
| AugLoop annotations | names + keepalive fields | partial | keepalive JSON | good |
| SignalR handshake/frames | protocol (§10.10) | message types | no capture | protocol-level |
| Word WOPI batch | URL + perfTags | op names | no body | unresolved, recipe given |

