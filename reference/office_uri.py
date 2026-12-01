"""Parser/builder for Office URI schemes (ms-excel:, ms-word:, ...).

Grammar source: PROTOCOL-SPEC.md §3.2 / §10.1 (decompiled producers).
Separators are literal '|' on Windows; macOS Chromium percent-encodes them, so the parser
accepts both and the builder emits literal pipes.
"""

SCHEMES = ("ms-excel", "ms-word", "ms-powerpoint", "ms-visio", "onenote",
           "ms-project", "ms-publisher", "ms-access", "ms-infopath", "office")
VALueless = {"ofe", "ofv", "ofc", "ofs", "nft", "osp", "t"}
DESCRIPTORS = {"u", "f", "s", "or", "ct", "cid", "i", "c", "p"}


class OfficeURIError(ValueError):
    pass


def parse(uri: str) -> dict:
    if "%7C" in uri or "%7c" in uri:
        uri = uri.replace("%7C", "|").replace("%7c", "|")
    scheme, sep, rest = uri.partition(":")
    if not sep or scheme not in SCHEMES:
        raise OfficeURIError(f"unsupported scheme: {scheme!r}")
    tokens = rest.split("|")
    out = {"scheme": scheme, "verbs": [], "params": {}, "u": None, "f": None}
    i = 0
    while i < len(tokens):
        tok = tokens[i]
        if tok == "":
            i += 1
            continue
        if tok in VALueless:
            out["verbs"].append(tok)
            i += 1
        elif tok in DESCRIPTORS:
            if i + 1 >= len(tokens):
                raise OfficeURIError(f"descriptor {tok!r} without value")
            val = tokens[i + 1]
            if tok == "u":
                out["u"] = val
            elif tok == "f":
                out["f"] = val
            else:
                out["params"][tok] = val
            i += 2
        else:
            # value with no descriptor: only allowed as the document URL fallback
            if out["u"] is None:
                out["u"] = tok
                i += 1
            else:
                raise OfficeURIError(f"unexpected token: {tok!r}")
    if out["u"] is None:
        raise OfficeURIError("missing document URL (u|)")
    return out


def build(scheme: str, doc_url: str, verbs=None, origin=None, click_time=None,
          correlation_id=None, session_id=None) -> str:
    if scheme not in SCHEMES:
        raise OfficeURIError(f"unsupported scheme: {scheme!r}")
    verbs = list(verbs or ["ofe"])
    if not verbs:
        raise OfficeURIError("at least one verb required")
    parts = [scheme + ":" + "".join(v + "|" for v in verbs)]
    if origin:
        parts.append(f"or|{origin}|")
    if click_time is not None:
        parts.append(f"ct|{int(click_time)}|")
    if correlation_id:
        parts.append(f"cid|{correlation_id}|")
    url = doc_url + (f"|f|{session_id}" if session_id else "")
    parts.append("u|" + url)
    return "".join(parts)


if __name__ == "__main__":
    u = build("ms-excel", "https://host/x/_layouts/xlviewerinternal.aspx?a=1",
              verbs=["ofv", "ofc"], origin="B5F65EF9-A5B1-4887-A968-C779537C8303_8",
              click_time=1732896000000, correlation_id="7f3c9d1e-0000-4000-8000-000000000001",
              session_id="sid-123")
    print(u)
    print(parse(u))
