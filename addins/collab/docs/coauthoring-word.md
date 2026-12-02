# Word coauthoring payload (captured)

Captured from a live Word Online edit (mitm), no sideload, no file replacement.

```
POST https://usc-word-edit.officeapps.live.com/we/OneNote.ashx?perfTag=PutChanges_new_1
content-type: application/json
cookie / x-key / x-aadtoken / x-accesstoken / x-usersessionid / x-usertype / x-waccluster
x-iscoauthsession / x-xhr
```

```json
{
  "Mode": 2,
  "srs": [[3, {
    "OperationId": 1,
    "DependentOn": 0,
    "LocalCobaltSessionId": "<guid>",
    "LocalCobaltMachineId": "BL6PEPF0003E013",
    "LocalCobaltClusterId": "PUS13",
    "LocalCobaltSessionHasBackup": true,
    "WaciiEnabledRequests": 19955840,
    "LineageId": "<guid>",
    "Revision": { "Id": "<revision-guid>|<sequence>", "FileId": "WOPIsrc=...&access_token=<jwt>" },
    "ObjectId": "<object-guid>|<n>",
    "ClassId": 393230,
    "Properties": [ 335559695, "537890509", 335559959, "544695190",
                    469769250, "<paragraph text>", 335551866, "<timestamp>" ]
  }]]
}
```

- `srs` is a list of `[kind, operation]` pairs; `kind: 3` observed for a text edit.
- The visible paragraph text appears as a **property value** in `Properties` (property id `469769250`).
- The response is `{"Responses":[[3,{OperationId, StatusCode, IsConflict, MergedChanges:{RevisionList,...}}]]}`;
  `StatusCode: 0`, `IsConflict: false` means the request was accepted for merge.

## Replay rules (verified live)

The payload is a **full revision manifest**, not a patch of the stored text. To write:

1. Take the most recent captured `PutChanges` body for the document.
2. `BaseId` and `ExpectedLatestId` (on both the operation and `Revision`) := the current `Revision.Id`.
3. `Revision.Id` := `<same lineage guid>|<seq + 1>`.
4. Rewrite the paragraph text property (id `469769250`) in the object that carries it.
5. POST with the original URL, session headers and cookies.

Response confirms the stamp: `RevisionId: "<guid>|<seq+1>"`, `RevisionSequenceNumber`, `IsConflict: false`.

Verified end-to-end: replay appended `-R`; the **open Word Online tab showed the new text without reload**, and the stored document (`ETag …4`) contained it. Implemented as `buildWordPutChanges(template, { fromText, toText })`.

A replay that only substitutes text **without** advancing the revision is accepted
(`StatusCode 0`) but silently ignored — that was the first failure mode.
