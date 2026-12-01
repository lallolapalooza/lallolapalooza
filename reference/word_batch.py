"""Shape validation for the Word Online WOPI batch response envelope.

Observed from POST /we/OneNote.ashx?perfTag=GetChanges_new_1 (captures/word-two-session.json).
Only structure is validated; the meaning of the leading integer is unknown.
"""

STATUS_FIELDS = {
    "OperationId": int,
    "StatusCode": int,
    "RawCellStorageErrorCode": str,
    "ServerPageStatsTrace": str,
    "PartMergeInfo": int,
    "RootCellId": str,
    "AvailableFileAccess": int,
    "RevisionList": list,
    "PinRevisionForAugLoopResponse": int,
    "LastSavedToHostRevisionSequenceNumber": int,
}

SAMPLE = {"Responses": [[2, {
    "OperationId": 1, "StatusCode": 0, "RawCellStorageErrorCode": "",
    "ServerPageStatsTrace": "", "PartMergeInfo": 0, "RootCellId": "null",
    "AvailableFileAccess": 1, "RevisionList": [], "PinRevisionForAugLoopResponse": 0,
    "LastSavedToHostRevisionSequenceNumber": 1}]]}


def validate(envelope) -> list:
    errs = []
    if not isinstance(envelope, dict) or "Responses" not in envelope:
        return ["missing Responses"]
    rows = envelope["Responses"]
    if not isinstance(rows, list):
        return ["Responses must be a list"]
    for i, row in enumerate(rows):
        if not (isinstance(row, list) and len(row) == 2):
            errs.append(f"Responses[{i}] must be [int, object]")
            continue
        head, body = row
        if not isinstance(head, int):
            errs.append(f"Responses[{i}][0] must be int")
        if not isinstance(body, dict):
            errs.append(f"Responses[{i}][1] must be object")
            continue
        for k, t in STATUS_FIELDS.items():
            if k not in body:
                errs.append(f"Responses[{i}].{k} missing")
            elif not isinstance(body[k], t):
                errs.append(f"Responses[{i}].{k} expected {t.__name__}")
    return errs


def self_test() -> None:
    assert validate(SAMPLE) == []
    bad = {"Responses": [[2, {"OperationId": 1}]]}
    assert len(validate(bad)) >= 8
    print("ok")


if __name__ == "__main__":
    self_test()
