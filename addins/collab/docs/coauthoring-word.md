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

## Replay status

Replaying the *same* request with the text substituted and the original session headers was accepted
(`200`, `StatusCode 0`) but the edit did not surface in the open tab or the stored file. The payload
depends on the object graph and revision knowledge (`Revision.Id` sequence, `ObjectId`, property-set
membership), so a blind text substitution is insufficient: reimplement by patching the correct
object/property set and using the current revision, or by letting the client produce the request.

The accepted-but-ignored response is recorded in `TEST-RESULTS.md`.
