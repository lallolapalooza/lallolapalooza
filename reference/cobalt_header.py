"""Cobalt (MS-FSSHTTPB) compact node header codec, derived from decompiled csi.dll.

Only the forms below are backed by decompiled pseudocode; long-length form is included but its
varint writer was not exercised. See ../IMPLEMENTATION.md §6 and ../cobalt-wire.md.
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
    d = ((t * 2 | flag) << 2) | 0xFFFE0002
    raise NotImplementedError("long-length form uses an unverified varint writer")


def self_test() -> None:
    assert type_only(41) == b"\xA5"
    assert type_only(21) == b"\x55"
    assert type_only(1) == b"\x05"
    assert len(header(1, 0, 1)) == 2
    assert len(header(1, 0x7F, 0)) == 4


if __name__ == "__main__":
    self_test()
    print("ok")
