"""Cobalt (MS-FSSHTTPB) compact node header codec, derived from decompiled csi.dll.

Backed by decompiled pseudocode for the three marker/header forms below; the long-length form's
varint writer was not exercised, so it raises. See ../cobalt-wire.md and ../IMPLEMENTATION.md §6.
"""


def type_only(t: int) -> bytes:
    if t < 0x40:
        return bytes([(t << 2) | 1])
    return (((t << 2) | 3) & 0xFFFF).to_bytes(2, "little")


def header(t: int, length: int, flag: int = 0) -> bytes:
    if t < 0x40 and length < 0x7F:
        v = (t & 0x3F) | (length << 6)
        return (((v * 2 | flag) << 2) & 0xFFFF).to_bytes(2, "little")
    if length <= 0x7FFE:
        d = (((length << 0xE | (t & 0x3FFF)) * 2 | flag) << 2) | 2
        return (d & 0xFFFFFFFF).to_bytes(4, "little")
    raise NotImplementedError("long-length form uses an unverified varint writer")


def decode_type_only(data: bytes) -> tuple:
    """Return (type, consumed) for a type-only marker."""
    b = data[0]
    if b & 3 == 1:
        return (b >> 2, 1)
    if b & 3 == 3:
        w = data[0] | (data[1] << 8)
        return (w >> 2, 2)
    raise ValueError("not a type-only marker")


def decode_header(data: bytes) -> tuple:
    """Return (type, length, flag, consumed) for the 2/4-byte header forms."""
    w = data[0] | (data[1] << 8)
    cls = w & 3
    if cls == 0:
        v = w >> 2
        flag = v & 1
        v >>= 1
        return (v & 0x3F, v >> 6, flag, 2)
    if cls == 2:
        d = w | (data[2] << 16) | (data[3] << 24)
        d >>= 2
        flag = d & 1
        d >>= 1
        return (d & 0x3FFF, d >> 0xE, flag, 4)
    raise ValueError("not a 2/4-byte header")


def self_test() -> None:
    assert type_only(41) == b"\xA5"
    assert type_only(21) == b"\x55"
    assert type_only(1) == b"\x05"
    assert decode_type_only(b"\xA5") == (41, 1)
    assert decode_type_only(b"\x55") == (21, 1)
    assert decode_type_only(b"\x05") == (1, 1)
    for t, ln, fl in ((1, 0, 1), (1, 5, 0), (0x3F, 0x7E, 1), (0x3F, 0x7F, 0), (0x100, 0x200, 1)):
        enc = header(t, ln, fl)
        assert decode_header(enc) == (t, ln, fl, len(enc)), (t, ln, fl, enc.hex(), decode_header(enc))
    print("ok")


if __name__ == "__main__":
    self_test()
