"""Minimal SignalR Core JSON protocol frames (standard, not captured frames).

Covers handshake and invocation/completion/ping/close framing so a client can be tested without a
server. Payload schemas of Office RTC hub methods are NOT defined here (see IMPLEMENTATION.md §7).
"""

import json

HANDSHAKE = {"protocol": "json", "version": 1}

INVOCATION, STREAM_ITEM, COMPLETION, STREAM_INVOCATION, CANCEL_INVOCATION, PING, CLOSE = range(1, 8)


def handshake() -> bytes:
    return (json.dumps(HANDSHAKE, separators=(",", ":")) + "\x1e").encode()


def invocation(target: str, arguments=None, invocation_id=None) -> bytes:
    msg = {"type": INVOCATION, "target": target, "arguments": arguments or []}
    if invocation_id is not None:
        msg["invocationId"] = invocation_id
    return (json.dumps(msg, separators=(",", ":")) + "\x1e").encode()


def completion(invocation_id: str, result=None, error=None) -> bytes:
    msg = {"type": COMPLETION, "invocationId": invocation_id}
    if error is not None:
        msg["error"] = error
    else:
        msg["result"] = result
    return (json.dumps(msg, separators=(",", ":")) + "\x1e").encode()


def ping() -> bytes:
    return b'{"type":6}\x1e'


def parse(data: bytes) -> list:
    out = []
    for chunk in data.split(b"\x1e"):
        if not chunk.strip():
            continue
        out.append(json.loads(chunk))
    return out


def self_test() -> None:
    assert parse(handshake()) == [HANDSHAKE]
    msgs = parse(invocation("UpdateClientInfo", [{"id": 1}], "1") + completion("1", {"ok": True}) + ping())
    assert [m["type"] for m in msgs] == [1, 3, 6]
    assert msgs[0]["target"] == "UpdateClientInfo" and msgs[1]["result"] == {"ok": True}
    print("ok")


if __name__ == "__main__":
    self_test()
