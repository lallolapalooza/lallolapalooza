import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createWacWriter } from "../src/wac-coauth.js";

function server(handler) {
  return new Promise((resolve) => {
    const srv = http.createServer(async (req, res) => {
      let body = "";
      for await (const c of req) body += c;
      const out = await handler(req, body);
      res.writeHead(out.status, { "content-type": "application/json" });
      res.end(JSON.stringify(out.body ?? {}));
    });
    srv.listen(0, "127.0.0.1", () => resolve({ srv, url: `http://127.0.0.1:${srv.address().port}/x/_vti_bin/EwaInternalWebService.json/SetCell?waccluster=T` }));
  });
}

test("forwards cookies and session headers, substitutes the edit", async () => {
  const seen = [];
  const { srv, url } = await server(async (req, body) => {
    seen.push({ cookie: req.headers.cookie, key: req.headers["x-key"], body });
    return { status: 200, body: { ok: true } };
  });
  try {
    const w = createWacWriter({
      template: { url, headers: { "content-type": "application/json", "x-key": "k1", "x-xl-sessionid": "s1" },
        body: (e) => JSON.stringify({ cell: e.address, value: e.value }) },
      cookies: "FedAuth=abc; rtFa=def",
    });
    const r = await w.apply({ address: "A9", value: "hello" });
    assert.equal(r.status, 200);
    assert.equal(seen[0].cookie, "FedAuth=abc; rtFa=def");
    assert.equal(seen[0].key, "k1");
    assert.deepEqual(JSON.parse(seen[0].body), { cell: "A9", value: "hello" });
  } finally { srv.close(); }
});

test("requires a template body function and cookies", () => {
  assert.throws(() => createWacWriter({ template: { url: "http://x" }, cookies: "c" }), /template.body/);
  assert.throws(() => createWacWriter({ template: { url: "http://x", body(){} } }), /cookie/);
});

test("surfaces a server refusal without retrying blindly", async () => {
  const { srv, url } = await server(async () => ({ status: 401, body: { error: "expired" } }));
  try {
    const w = createWacWriter({ template: { url, body: () => "{}" }, cookies: "c=1" });
    await assert.rejects(w.apply({}), (e) => e.status === 401 && /expired/.test(e.body));
  } finally { srv.close(); }
});

test("buildSetCellRequest rewrites the cell while preserving the captured envelope", async () => {
  const { buildSetCellRequest } = await import("../src/wac-coauth.js");
  const template = {
    url: "https://x/EwaInternalWebService.json/SetRichTextCell?waccluster=T",
    headers: { "content-type": "application/json" },
    body: {
      context: { ClientRequestId: "old", SessionId: "s", TransientEditSessionToken: "t", MakeInstantaneousChange: false },
      setCellParameters: { CurrentObject: "Sheet1", Row: 5, Column: 0, RowCount: 1, ColumnCount: 30,
        ActiveCell: { SheetName: "Sheet1", NamedObjectName: "", FirstRow: 5, FirstColumn: 0 },
        SetCellRanges: { SheetName: "Sheet1", NamedObjectName: "", Ranges: [{}] },
        FormattedText: { Text: "old\n", TextRuns: null, Fonts: null }, Revision: 0 },
    },
  };
  const out = buildSetCellRequest(template, { sheet: "Sheet1", row: 11, column: 0, text: "local\n" });
  assert.equal(out.body.context.SessionId, "s");
  assert.equal(out.body.context.InstantaneousType, 1);
  const p = out.body.setCellParameters;
  assert.deepEqual([p.Row, p.Column, p.RowCount, p.ColumnCount], [11, 0, 1, 1]);
  assert.equal(p.FormattedText.Text, "local\n");
  assert.deepEqual(p.SetCellRanges.Ranges, [{ FirstRow: 11, FirstColumn: 0, LastRow: 11, LastColumn: 0 }]);
  assert.equal(template.body.setCellParameters.Row, 5); // original untouched
});

test("buildWordPutChanges advances the revision and rewrites the text property", async () => {
  const { buildWordPutChanges } = await import("../src/wac-coauth.js");
  const template = {
    url: "https://x/we/OneNote.ashx?perfTag=PutChanges_new_1",
    headers: {},
    body: JSON.stringify({ Mode: 2, srs: [[3, {
      OperationId: 1, ExpectedLatestId: "g|39",
      Revision: { Id: "g|39", BaseId: "g|33", ExpectedLatestId: "g|33",
        ObjectGroups: [{ Objects: [{ Properties: [335559695, "x", 469769250, "old text"] }] }] },
    }]] }),
  };
  const out = buildWordPutChanges(template, { fromText: "old text", toText: "new text" });
  const body = JSON.parse(out.body);
  const op = body.srs[0][1];
  assert.equal(out.revision, "g|40");
  assert.equal(op.Revision.Id, "g|40");
  assert.equal(op.Revision.BaseId, "g|39");
  assert.equal(op.ExpectedLatestId, "g|39");
  assert.equal(op.Revision.ObjectGroups[0].Objects[0].Properties[3], "new text");
  assert.throws(() => buildWordPutChanges(template, { fromText: "absent", toText: "x" }), /not present/);
});
