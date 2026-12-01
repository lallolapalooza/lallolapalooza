# Cobalt subrequest record: 32-byte layout, wire encoding, body order, op names

Target: `csi.dll` 9,964,336 B, SHA-256 `6ebd4d22af94fbb796d16bcb9875dd6bd0337c7d9ed66ff60e9349f4bcb5a28f`.
Evidence classes: **[OBS code]** = instruction/decompiled line quoted with its address;
**[INF]** = interpretation of observed code; **[UNK]** = not proven, exact lookup given.

Method (reproducible, no uploads):

```
python -c "import csi_tools as t,capstone; md=capstone.Cs(CS_ARCH_X86,CS_MODE_64); \
  [print('%x %s %s'%(i.address,i.mnemonic,i.op_str)) for i in md.disasm(t.read(0x180092510,0x110),0x180092510)]"
analyzeHeadless rea-work/excel/ghproj cobaltproj -process csi.dll -noanalysis \
  -postScript DumpDecomp2.java out.txt 180092510 180092614 1805a4d20 1804f7ab0 1800a2f20
```

## 1. Where the records live (container + writer `this`)

`FUN_180092510` (batch/table writer) is reached as vtable slot **+0x20 of `0x1806FCA70`**
(`0x1806fca90` holds `0x180092510`). That vtable is installed at offset **+8 of a 0x30-byte
container** built by `FUN_1800b1720`:

```
1800b1720  lea ecx,[rdx+0x30]         ; alloc 0x30
1800b1740  mov dword [rax+0x18],edx   ; +0x18 = 0 (dword)
1800b1743  mov byte  [rax+0x1c],1     ; +0x1c = 1
1800b1747  mov qword [rax+0x20],rdx   ; +0x20 = 0   -> record array pointer
1800b174b  mov dword [rax+0x28],edx   ; +0x28 = 0   -> record count
1800b174e  mov dword [rax+0x2c],0x80000000
1800b1755  lea rcx,[rip+0x64b364] / 0x1800b175c mov [rax],rcx     ; 0x1806FCAC0
1800b175f  lea rcx,[rip+0x64b30a] / 0x1800b1766 mov [rax+8],rcx   ; 0x1806FCA70
1800b176a  lea rcx,[rip+0x644c2f] / 0x1800b1771 mov [rax+0x10],rcx ; 0x1806F63A0
```
`FUN_18034e5f0` returns **container+8** as the `ICellStorageRequest*` (`18034e61f lea rcx,[rbx+8]`
/ `18034e623 mov [rdi],rcx`), so the interface's `this+0x18` == container+0x20 (array) and
`this+0x20` == container+0x28 (count) — exactly what the writer reads.

## 2. The 32-byte record (in memory)

Writer `FUN_180092510`, loop over `count` records of stride 0x20:

| off | width | producer instruction (address) | notes |
|---|---|---|---|
| 0x00 | 16 B | `180092590 movups xmm0,[rcx+rdx]` → `180092594 movaps [rbp-9],xmm0` | copied verbatim |
| 0x10 | 4 B | `180092598 mov eax,[rcx+rdx+0x10]` → `18009259c mov [rbp+7],eax` | u32, see §3 |
| 0x14 | 4 B | — never read or written by the writer | padding [OBS absence] |
| 0x18 | 8 B | `18009259f mov rax,[rcx+rdx+0x18]` → `1800925a4 mov [rbp+0x17],rax` | u64 token, see §4 |

Loop entry: `180092586 mov rdx,[rdi+0x18]` (array), `18009258c shl rcx,5` (stride 0x20),
`180092557 cmp dword [rdi+0x20],esi` (count), `1800925a8 mov qword [rbp+0x27],0` (4th member = 0).

Destination is a **0x48-byte transfer object X** (base `rbp-0x19`), not the wire record:

```
X+0x00 = &PTR_FUN_1806f3ff8   (180092563)      X+0x28 = &PTR_FUN_1806f8aa0 (180092579 r14)
X+0x08 = &PTR_FUN_1806f7bb0   (18009256e)      X+0x30 = rec[0x18]          (1800925a4)
X+0x10 = rec[0x00..0x0f]      (180092594)      X+0x38 = &PTR_FUN_1806f8aa0 (18009257d)
X+0x20 = rec[0x10]            (18009259c)      X+0x40 = 0                  (1800925a8)
```
So the 20 bytes `{rec[0..0xF], rec[0x10]}` are **one value** (member class `0x1806F7BB0`, data at
X+0x10, 20 bytes = `0x1800926f0 add rcx,8` then `0x180092754 mov edx,[rcx+0x10]`), rec[0x18] is a
second value (class `0x1806F8AA0`, data at X+0x30 — `18028ef00 mov rdx,[rcx+8]`), and X+0x40 a
third, constant 0.

## 3. Wire encoding, in order

`FUN_180092614` (record-node writer) enumerates X's members, sums their sizes, then emits a node:

```
180092640  memset(local_98,0,0x80)                       ; <=16 member pointers
180092661  call [(*X)+8]                                 ; enumerate -> X+8, X+0x28, X+0x38
180092674..180092689  for each non-null: call [(*p)+0x10] ; size (accumulated in rdi)
180092693  r9 = total size
180092699  lea edx,[r8+4]                                ; node type = 4
18009269d  call 0x180091e18(stream, 4, flag=0, total)    ; header (type 4, flag 0, length)
1800926a4..1800926b8  for each: call [(*p)+8]            ; write member
```
Enumerate is `FUN_1800b1940` and fixes the **body order**:

```
1800b1940  lea rax,[rcx+8];      mov [rdx],rax      ; 1st: the 20-byte value  (B)
1800b1947  lea rax,[rcx+0x28];   mov [rdx+8],rax    ; 2nd: u64 token         (C)
1800b194f  lea rax,[rcx+0x38];   mov [rdx+0x10],rax ; 3rd: u64 = 0           (C)
1800b1957  mov qword [rdx+0x18],0
```
Envelope around the records: `180092550 call 0x18008eb58` writes node **type 0x29, flag 1**
(`18008eb58` → `180091e18(stream,0x29,1,len)`), and after the loop `1800925c3 mov byte [rbp-0x29],0xa5`
+ `1800925db call [stream+0x18]` writes the **0xA5** terminator (empty type-0x29 form).
The 0x29 header payload is **empty**: its buffer enumerator is `0x1800C4680`
(`1800c4680 mov qword ptr [rdx],0`), reached through adapter vtable `0x18070CA30+8`.

### 3a. B = 20-byte value `{GUID 16 B; u32}` (class 0x1806F7BB0)

Writer `0x180090190`; size `0x180092704`; byte emission per branch:

| condition on u32 | emitted bytes (LE) | producer |
|---|---|---|
| u32==0 and GUID==0 | `00` (1 B) | `180090270 mov dword [rbp-0x58],1` / `180090277 mov byte [rbp-0x30],al`; zero test `180090253 sub rax,[0x1806F7508]`, `180090260 sub rax,[0x1806F7510]` (both = 0) |
| ≤ 0x1F | `(u32<<3)\|4`, then 16 GUID bytes at +1 → 17 B | `18028edd4`: `shl edx,3` / `or edx,4` / `mov [rcx],edx` / `movdqu [rcx+1],xmm0` |
| ≤ 0x3FF | `(u32<<6)\|0x20`, GUID at +2 → 18 B | `1800fb1f8`: `shl edx,6` / `or edx,0x20` / `movdqu [rcx+2],xmm0` |
| ≤ 0x1FFFF | `(u32<<7)\|0x40`, GUID at +3 → 19 B | `18028ee68`: `shl edx,7` / `or edx,0x40` / `movdqu [rcx+3],xmm0` |
| else | `80`, GUID at +1, u32 LE at +0x11 → 21 B | `1803d24e8`: `mov byte [rcx],0x80` / `movups [rcx+1],xmm0` / `mov [rcx+0x11],edx` |

Decoder `0x1800a2f20` confirms the inverse (dispatch on the lowest set bit of byte 0):
tag 4 → `FUN_18014fa40`, tag 0x20 → `FUN_18014fc50`, tag 0x40 → `FUN_18014fb14`,
tag 0x80 → `FUN_18033f114(0x22311342,stream,&value,0x14)` i.e. **20 raw bytes** straight into the
20-byte value, byte 0x00 → all-zero value (`1800a2f20` copies `DAT_1806f7508/7510/7518`).
**[INF]** the value is an ExtendedGUID (GUID + u32), compressed by folding the small u32 into the
prefix; the `0x80 + 20 raw` form matches the ExtendedGUID "present" marker used by DataElement.

### 3b. C = u64 (class 0x1806F8AA0)

Writer `0x18004eb30`, size `0x180092824`, decoder `0x180139680`:

```
<=0x7F: (v<<1)|1 (1B)          <=0xFFFFFFF:  (v<<4)|8   (4B)
<=0x3FFF: (v<<2)|2 (2B)        <=0x7FFFFFFFF:(v<<5)|0x10 (5B)
<=0x1FFFFF:(v<<3)|4 (3B)       <=0x3FFFFFFFFFF:(v<<6)|0x20 (6B)
                               <=0x1FFFFFFFFFFFF:(v<<7)|0x40 (7B)
else: 0x80 then v as 8-byte LE (9B)
```
Third member is the constant 0 → single byte `0x00`.

## 4. What the fields mean

* rec[0x18] — **token** [OBS + INF]: initialised to 0 on insert (`180104a9c mov qword [rax+0x18],0`);
  merged by **max** when two containers merge (`18010498a cmp [rax+0x18],r8` / `180104990 mov [rax+0x18],r8`,
  with `1801049ab cmp r8,[rdi+rax+0x18]` + `cmovbe`), and set by max on parse
  (`1800b1790 cmp rbx,[rax+0x18]` / `1800b17a7 mov [rax+0x18],rbx`); used as a search key
  (`18034eb20`: `cmp ebx,[rdx+0x28]`, `shl rdi,5`, `mov rax,[rdi+rax+0x18]`, `cmp [rcx+0x18],rax`);
  rolled back by `0x1805a1ac0` (`lea rcx,[rbx-1]` / `mov [rax+0x18],rcx`). The per-kind add call's
  **return value** is this token: stored into a `CMap<CSubRequest*,u64>` at
  `1805a2be5 mov rbx,rax` … `1805a2bf5 mov [rax],rbx`, and the XML writer prints that map value as
  `<Token>` (`1804f7ab0`: `FUN_1800b5e30(&local_5f8,uVar2,10,0)` then `FUN_18052ffa8(&local_670,L"Token",…)`,
  string `L"Token"` = `0x1806E41BC`).
* rec[0x10] — u32 part of the key; **compared first** by the key comparator
  `1800a7a00 mov eax,[rdx+0x10]` / `cmp [rcx+0x10],eax` / `jne false`, then `[rcx]-[rdx]` and
  `[rcx+8]-[rdx+8]`. So the key is `{u64, u64, u32}` with the u32 as discriminator. **[UNK]** exact
  meaning (partition? kind?) — see §7.
* rec[0x00..0x0F] — 16-byte identity half of the key. For kinds 4…7 it is the GUID the XML prints
  via `StringFromGUID2((GUID*)(obj+0x20),…)` (`1804a32d4`-based branches, `0x1804f7ab0`), and the same
  `obj+0x20` pointer is what `MapSubRequestToCellStorageRequest` passes as the key (§5).
* `Priority` is **not** in the record: it is `byte [CSubRequest+8]` (XML `1804f7ab0`
  `*(undefined1*)(lVar1+8)` → `L"Priority"` = `0x180799F68`) and is passed as the last argument
  (`r8b`/`r9b`/`dl`) of each per-kind add call (§5). Where it is stored: **[UNK]**.

## 5. Kind → add-method slot (dispatch in `Csi::MapSubRequestToCellStorageRequest` 0x1805a4d20)

`iVar5` = virtual `[subrequest+8]` (kind 0…7). Kind names are the XML element names in
`Csi::CellStorageXML::WriteRequestResponse` (0x1804f7ab0). Slots are on the **request object**
(`r12` = `param_2`); this is *not* the container of §1 — proven by argument shape: kind 0 passes only
`dl`=priority, whereas container slot +0x20 (`0x180092510`) requires a stream in `rdx`.

| kind | op name (XML) | slot | instruction (address) | key argument | extra args | token returned |
|---|---|---|---|---|---|---|
| 0 | `QueryExpectedAccess` | +0x20 | `1805a5131 mov rax,[rax+0x20]` | none | `dl=[sub+8]` | yes |
| 1 | `QueryChanges` | +0x30 | `1805a5063 mov r14,[rax+0x30]` | `[obj+0x20]` (GUID*) | `[obj+0x28]`, `[obj+0x30]`, bytes `+0x31,+0x32,+0x33,+0x5c`, priority | yes (`1805a50f8`) |
| 2 | `QueryKnowledge` | +0x80 | `1805a5042 mov rax,[rax+0x80]` | none | `dl=[sub+8]` | yes |
| 3 | `QueryDataElements` | +0x88 | `1805a4fb1 mov rdi,[rax+0x88]` | stream built by `0x1800a91ac(...,0x2225e6a1,…)`; `rdx=[rsp+0xc0]` | `r8=count/0x14`, `r9b=[obj+0x20]`, bytes `+0x21,+0x22`, priority | yes (`1805a5007`) |
| 4 | `QueryRawStorageDump` | +0x90 | `1805a4f33 mov rax,[rax+0x90]` | `obj+0x20` | `r8b=priority` | yes |
| 5 | `QueryDiagnosticStorageInfo` | +0x98 | `1805a4f0d mov rax,[rax+0x98]` | `obj+0x20` | `r8=[obj+0x30]`, `r9b=priority` | yes |
| 6 | `PutChanges` | +0xa0 | `1805a4e20 mov rsi,[rax+0xa0]` | `obj+0x20` | `r8=obj+0x34`, bytes `+0x4c,+0x50,+0x51,+0x52`, `r9b=[obj+0x48]`, priority | yes (`1805a4ef3`) |
| 7 | `PutRawStorageDump` | +0xa8 | `1805a4ded mov rax,[rax+0xa8]` | `obj+0x20` | `r8=[obj+0x30]`, `r9b=priority` | yes (`1805a4e03`) |

`obj` = the typed payload returned by the per-kind accessor (`0x180120fdc` kind 0, `0x18008eb14` kind 1,
`0x1804f21b8`/`0x18051b07c` kind 5, `0x1804fe95c` kind 3, `0x1804a32d4` kind 4, `0x1800de104` kind 6,
`0x1805a2028` kind 7).
The XML child order (proven, per branch of 0x1804f7ab0) is:
`<Kind><Token><Priority>` then kind 0: `ExpectedOnRead, ExpectedOnWrite, ExpectedOnReviewWrite`
(from `obj+0x20/+0x28/+0x30`; else nested blob `0x1804f8948`), kind 1:
`IncludeStorageManifest(+0x32), IncludeCellChanges(+0x33), IncludeFilteredOutInKnowledge(+0x5c),
ScopeTo(+0x34), [obj+0x20 blob], 0x1804f684c` and response `StorageIndexID(+0x5f), [0x78 blob],
IsPartialResult(+0x80), PassedAntiVirusAsClean(+0x82)`, kind 3:
`[obj+0x28], QueryRootedAndExistOnly(+0x20), Deep(+0x21), StopDeepWhenFilteredOut(+0x22), [0x30 blob]`,
kind 4/7: `GuidDumpFormat(GUID at +0x20)`, kind 5: `GuidDiagnosticInfo(GUID at +0x20)`, kind 6:
`StorageIndexID(+0x20), StorageIndexIDExpected(+0x34), ImplyExpectedIfNoMapping(+0x48), [0x58 blob]`;
after all subrequests `OutboundDataElements` (request) / `InboundDataElements` (response).
Name strings: `0x180799F28 IncludeStorageManifest`, `0x18079A298 IncludeCellChanges`,
`0x18079A2C0 IncludeFilteredOutInKnowledge`, `0x18079A268 ScopeTo`, `0x18079A108 StorageIndexID`/
`StorageIndexIDExpected`, `0x18079A170 GuidDumpFormat`, `0x18079A1B8 QueryRootedAndExistOnly`,
`0x180799E88 Deep`, `0x18079A218 IsPartialResult`, `0x18079A238 PassedAntiVirusAsClean`,
`0x180799FC0 RequestAndResponse`, `0x180799344 QueryRawStorageDump`, `0x180799374 QueryDiagnosticStorageInfo`,
`0x1807993B4 PutChanges`, `0x18079948C PutRawStorageDump`.

## 6. `rt*` subrequests (runtime batch vocabulary)

Name getters (`lea rcx,L"…"; jmp 0x180144518`):

| address | returns string at |
|---|---|
| `0x1805a1dc0` | `rtGetBlobSubRequest` (`0x180799218`) |
| `0x1805a1de0` | `rtVerifyBlobExistSubRequest` (`0x180799240`) |
| `0x1805a1df0` | `rtVerifyKeyExistSubRequest` (`0x180799278`) |
| `0x1800dd500` | `rtGetBlobByKeySubRequest` (`0x1806F9DE0`) |
| `0x1800dd510` | `rtDeleteBlobSubRequest` (`0x1806F9E18`) |
| `0x1800dd520` | `rtUpdateIndexSubRequest` (`0x1806F9E48`) |
| (string only) `0x18077EC90` | `rtDeleteIndexEntrySubRequest` |

Builder/ctor `0x1805a1e00` (0x50 bytes): `+0x08 byte = 0` (priority), `+0x10,+0x18` = 0,
`+0x20 dword = 0`, vtable `0x180726C40`, **`+0x28..+0x3B` ← 20-byte ExtendedGUID from `[rsi]`**
(`1805a1e57 movups xmm0,[rsi]` / `1805a1e5a movups [rbx+0x28],xmm0` / `1805a1e5e mov eax,[rsi+0x10]` /
`1805a1e61 mov [rbx+0x38],eax`), `+0x40` = refcounted arg, `+0x48` = 0.
Runtime batch element names (used by the response-matching code, not by the binary node codec):
`L"SubRequest" 0x180746778`, `L"SubRequestData" 0x180748C08` / `0x1806E4E00`,
`L"SubRequestToken" 0x1806E41A8` (and ascii `0x1806F1DD0`), `L"SubRequestType" 0x1806F9288`.
Their consumers: `FUN_1801fb1dc` (logs `SubRequestToken not found`, `0x18079EF88`),
`FUN_1800d012c` (logs `SubRequest not get a response`, `0x18079EF68`).
No per-kind `rt*` serialiser method was located (only name getters + ctor) — **[UNK]**.

## 7. Unknowns (explicit)

1. **Per-kind body location.** A type-4 node carries exactly `B(20 B key) + C(token) + C(0)`; the
   type-0x29 batch header carries 0 buffers (`0x1800C4680`). Knowledge, data-element packages and
   per-kind parameters (`ScopeTo`, `StorageIndexID`, `GuidDumpFormat`, …) are therefore **not** in this
   node. Where they are serialised is **[UNK]**; next lookups: callers of `0x1805a2b30` (batch driver,
   only `0x1805a2cf0`), `0x180499e10` (slot +0xE8 "execute"), `0x1804dad54`, and
   `Csi::SerializeDataElementPackage` `0x180069c60`.
2. **Meaning of the key u32 (`rec[0x10]`)** — proven only that it is the first comparison key and is
   encoded with the 4-form codec above. Candidates: partition id / kind. **[UNK]**.
3. **Kind 0…3 key composition** (which payload offsets form their 20-byte key) — only kinds 4…7 are
   proven (`obj+0x20` GUID + `obj+0x30`/`obj+0x34`). **[UNK]**.
4. **Third member `C(0)`** (`X+0x40`, always 0 in this writer, `1800925a8`) — reserved/optional field.
   **[UNK]**.
5. **`rec[0x14]`** — never copied by the writer (gap between the 20-byte value and the u64). **[UNK]**.
6. **`0x1806FCA70` vtable role** — installed at container+8; its slots are forwarding thunks
   (`0x1805a1a90 sub rcx,8; jmp 0x1800fd6f0`, `0x1800c3b80 sub rcx,8; jmp 0x180089bf0 …`). Which
   interface each thunk targets is **[UNK]**.
7. **rt\* add/merge methods** and their record keys — **[UNK]** (see §6).
8. **Priority storage** in the binary form — passed to every add call, absent from the 32-byte record.
   **[UNK]**.
