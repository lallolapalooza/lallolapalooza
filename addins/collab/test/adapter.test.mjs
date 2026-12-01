import test from "node:test";
import assert from "node:assert/strict";
import { createAdapter } from "../src/office-adapter.js";

function makeRange(calls, sheet, address) {
  return {
    address,
    loaded: null,
    _values: undefined,
    load(fields) {
      this.loaded = fields;
      return this;
    },
    clear(mode) {
      calls.push({ type: "clear", sheet, address, mode });
    },
    get values() {
      return this._values;
    },
    set values(next) {
      this._values = next;
      calls.push({ type: "set", sheet, address, values: next });
    },
  };
}

function makeWorksheet(calls, name) {
  let loaded = false;
  return {
    load(fields) {
      loaded = true;
      calls.push({ type: "load", target: "worksheet", sheet: name, fields });
      return this;
    },
    getRange: (address) => makeRange(calls, name, address),
    get name() {
      if (!loaded) throw new Error(`PropertyNotLoaded: worksheet ${name}.name`);
      return name;
    },
  };
}

function excelContext(calls) {
  const selected = makeRange(calls, "Sheet1", "Sheet1!A1:B1");
  selected._values = [["a", 1]];
  return {
    sync: async () => calls.push({ type: "sync" }),
    workbook: {
      worksheets: {
        getActiveWorksheet: () => makeWorksheet(calls, "Sheet1"),
        getItem: (name) => makeWorksheet(calls, name),
      },
      getSelectedRange: () => selected,
    },
  };
}

function wordContext(calls) {
  const selection = {
    text: "hello world",
    loaded: null,
    load(fields) {
      this.loaded = fields;
      return this;
    },
    insertText(text, where) {
      calls.push({ type: "insert", text, where });
    },
  };
  return {
    sync: async () => calls.push({ type: "sync" }),
    document: { getSelection: () => selection },
  };
}

const runWith = (context) => (callback) => callback(context);

test("Excel adapter turns the active selection into a cell.set op", async () => {
  const calls = [];
  const adapter = createAdapter({ kind: "Excel", run: runWith(excelContext(calls)) });

  const { ops, selection } = await adapter.getSelection();

  assert.deepEqual(ops, [
    { kind: "cell.set", sheet: "Sheet1", address: "Sheet1!A1:B1", values: [["a", 1]] },
  ]);
  assert.deepEqual(selection, { address: "Sheet1!A1:B1", values: [["a", 1]] });
  assert.ok(calls.some((call) => call.type === "sync"));
});

test("Excel adapter applies cell.set to the named sheet and cell.clear to the active one", async () => {
  const calls = [];
  const adapter = createAdapter({ kind: "Excel", run: runWith(excelContext(calls)) });

  await adapter.applyRemote({ kind: "cell.set", sheet: "Sheet2", address: "C3", values: [[7]] });
  await adapter.applyRemote({ kind: "cell.clear", address: "D4" });

  assert.deepEqual(
    calls.filter((call) => call.type !== "sync"),
    [
      { type: "set", sheet: "Sheet2", address: "C3", values: [[7]] },
      { type: "clear", sheet: "Sheet1", address: "D4", mode: "Contents" },
    ],
  );
});

test("Word adapter turns the selection into text.insert and inserts remote text", async () => {
  const calls = [];
  const adapter = createAdapter({ kind: "Word", run: runWith(wordContext(calls)) });

  const { ops, selection } = await adapter.getSelection();
  assert.deepEqual(ops, [{ kind: "text.insert", text: "hello world" }]);
  assert.deepEqual(selection, { text: "hello world" });

  await adapter.applyRemote({ kind: "text.insert", text: " from peer" });
  assert.deepEqual(
    calls.filter((call) => call.type === "insert"),
    [{ type: "insert", text: " from peer", where: "End" }],
  );
});

test("empty remote text is a no-op and unknown kinds are rejected", async () => {
  const calls = [];
  const adapter = createAdapter({ kind: "Word", run: runWith(wordContext(calls)) });

  await adapter.applyRemote({ kind: "text.insert", text: "" });
  assert.deepEqual(calls.filter((call) => call.type === "insert"), []);

  await assert.rejects(() => adapter.applyRemote({ kind: "bogus" }), /unsupported op kind/);
  await assert.rejects(() => adapter.applyRemote(null), /invalid op/);
});
