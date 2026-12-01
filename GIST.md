# Related gist

The published gist is the **canonical snapshot of the specification** and is kept byte-identical to
`PROTOCOL-SPEC.md` in this repository.

- Gist: https://gist.github.com/lallolapalooza/dd022db03daca2aae474e0a4a192e97b
- Gist file: `lallolapalooza.md`
- Repository copy of the gist content: `lallolapalooza.md` (verbatim, byte-identical)
- Specification copy used by the rest of the repo: `PROTOCOL-SPEC.md` (same bytes)
- SHA-256 (all three): `05ee4d1f3c9a1ce5db4a33ebb3559bbadaaf902f6cbc4f0699396085fd52b6cc`

## How the gist maps to this repository

| Gist content (section) | Repository location | Role |
|---|---|---|
| §1 Architecture | `PROTOCOL-SPEC.md` §1 | who talks to whom (WAC, WOPI host, RTC, desktop) |
| §2 Browser (WAC) side — bootstrap, RPC, presence, push | `PROTOCOL-SPEC.md` §2, §10.2–10.3, §10.9 | Excel Online protocol |
| §3 Desktop handoff (`ms-excel:` / `ms-word:`) | `PROTOCOL-SPEC.md` §3, §9.5, §10.1 | URI grammar, registry, `protocolhandler.exe` |
| §4 Desktop Excel stack (csi/OSF/Cobalt) | `PROTOCOL-SPEC.md` §4, §10.6, §10.8 | WOPI + Cobalt batches, RTC |
| §5 Interoperability | `PROTOCOL-SPEC.md` §5 | why there is no browser↔desktop socket |
| §6 Sequence | `PROTOCOL-SPEC.md` §6 | end-to-end flow |
| §7–8 Evidence index / open questions | `PROTOCOL-SPEC.md` §7–8 | addresses, claims, unknowns |
| §9 Word Online and desktop Word | `PROTOCOL-SPEC.md` §9, §10.5, §10.10 | Word RTC/SignalR, WWLIB→csi→rtc |
| §10 Wire-format annex | `PROTOCOL-SPEC.md` §10 | grammar, request/response schemas, Cobalt byte layout |
| — (not in gist) | `captures/` | live two-session Excel/Word evidence, observed ops, WOPI batch response sample |

## Sync rule

The gist content is committed verbatim as `lallolapalooza.md`; `PROTOCOL-SPEC.md` is the same bytes
under the name the rest of the repo links to. Any change to the specification updates all three
(repo copies + gist) so the hashes stay equal, and `GIST.md` records the new hash.
