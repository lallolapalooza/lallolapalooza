# Reference implementations

Small, dependency-free modules that turn the repository's evidence into executable checks A plugin
can build on. They are intentionally minimal: they demonstrate the encodings and shapes, not a full
client.

| Module | Purpose | Spec |
|---|---|---|
| `office_uri.py` | parse/build `ms-excel:`/`ms-word:` URIs (verbs, `or`/`ct`/`cid`, `u`, `f`; accepts `%7C`) | §3.2, §10.1 |
| `cobalt_header.py` | encode/decode Cobalt node markers and 2/4-byte headers; asserts `A5`/`55`/`05` | §10.8, `cobalt-wire.md` |
| `wac_envelope.py` | structural validation of the Excel JSON-RPC request/response envelope and header rules | §10.2–10.3 |
| `word_batch.py` | structural validation of the Word `OneNote.ashx` batch response envelope | §3, §9, `CONFORMANCE.md` |

Run all:

```
for f in reference/*.py; do python "$f"; done
```

Long-length Cobalt headers use a varint writer that was not exercised in decompilation and raise
`NotImplementedError` instead of guessing.
