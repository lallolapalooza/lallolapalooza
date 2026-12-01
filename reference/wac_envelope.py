"""Shape validation for the WAC JSON-RPC envelope (Excel Online).

Fields and types come from the captured GetSessionStatus context and the decompiled builder
(PROTOCOL-SPEC.md §10.2–10.3). Validation is structural only: it checks presence and JSON types,
not server-side semantics.
"""

REQUEST_FIELDS = {
    "ClientRequestId": str,
    "SessionId": str,
    "TransientEditSessionToken": str,
    "PermissionFlags": int,
    "Configurations": int,
    "CompleteResponseTimeout": int,
    "IsWindowHidden": bool,
    "IsWindowVisible": bool,
    "MachineCluster": str,
    "AjaxOptions": int,
    "ReturnSheetProcessedData": bool,
    "MakeInstantaneousChange": bool,
    "InstantaneousType": int,
}

OPTIONAL_FIELDS = {
    "HasAnyNonOcsCoauthor": bool,
    "MergeCount": dict,
    "ClientRevisions": dict,
    "CollaborationParameter": dict,
    "WorkbookMetadataParameter": dict,
}

RESPONSE_FIELDS = {
    "StateId": (str, int),
    "SecondsBeforeNextPoll": int,
    "CollaborationResult": dict,
    "MergeCount": dict,
    "ServerEvents": list,
    "EditSessionHasMultipleCoauthors": bool,
}

HEADERS_ALWAYS = {"content-type", "x-xl-sessionid", "x-usersessionid", "x-usertype",
                  "x-waccluster", "x-iscoauthsession"}
HEADERS_ASYNC_OPS = {"GetSessionStatus", "PollSessionStatus", "GetRangeContentJson",
                     "GetRangeContent", "SetCalculationOptions", "SetRichTextCell"}


def validate_request(obj: dict, strict: bool = False) -> list:
    errs = []
    for k, t in REQUEST_FIELDS.items():
        if k not in obj:
            errs.append(f"missing {k}")
        elif not isinstance(obj[k], t):
            errs.append(f"{k}: expected {t.__name__}, got {type(obj[k]).__name__}")
    for k, t in OPTIONAL_FIELDS.items():
        if k in obj and not isinstance(obj[k], t):
            errs.append(f"{k}: expected {t.__name__}, got {type(obj[k]).__name__}")
    if strict:
        extra = set(obj) - set(REQUEST_FIELDS) - set(OPTIONAL_FIELDS)
        errs += [f"unexpected field {k}" for k in sorted(extra)]
    return errs


def validate_response(obj: dict) -> list:
    errs = []
    for k, t in RESPONSE_FIELDS.items():
        if k in obj and not isinstance(obj[k], t):
            errs.append(f"{k}: expected {t}, got {type(obj[k]).__name__}")
    return errs


def requires_async_header(op: str) -> bool:
    return op in HEADERS_ASYNC_OPS


SAMPLE_REQUEST = {
    "WorkbookMetadataParameter": {"WorkbookMetadataState": {"MetadataVersion": 0, "ServerEventVersion": 0}},
    "ClientRequestId": "00000000-0000-4000-8000-000000000000",
    "InstantaneousType": 0,
    "MakeInstantaneousChange": False,
    "SessionId": "15.POD0000000000000.A108.1.U36.00000000-0000-4000-8000-000000000000.5.en-US5.es-ES...",
    "TransientEditSessionToken": "REDACTED==",
    "PermissionFlags": 786431,
    "Configurations": 5767952,
    "CompleteResponseTimeout": 0,
    "IsWindowHidden": False,
    "IsWindowVisible": True,
    "CollaborationParameter": {"CollaborationState": {"UserListVersion": 3, "CollabStateId": 0}},
    "MachineCluster": "GJP1",
    "AjaxOptions": 0,
    "ReturnSheetProcessedData": False,
    "HasAnyNonOcsCoauthor": False,
    "MergeCount": {"Current": 1, "Pending": 1, "SuspensionStartTimestamp": None},
    "ClientRevisions": {"Min": 0, "Max": 0, "MaxFromBlockCache": 0},
}


def self_test() -> None:
    assert validate_request(SAMPLE_REQUEST) == []
    bad = dict(SAMPLE_REQUEST)
    bad["PermissionFlags"] = "786431"
    assert validate_request(bad)
    assert validate_response({"StateId": 42, "SecondsBeforeNextPoll": 60,
                              "CollaborationResult": {}, "MergeCount": {},
                              "ServerEvents": [], "EditSessionHasMultipleCoauthors": True}) == []
    assert requires_async_header("GetSessionStatus") and not requires_async_header("ReadRoamingList")
    print("ok")


if __name__ == "__main__":
    self_test()
