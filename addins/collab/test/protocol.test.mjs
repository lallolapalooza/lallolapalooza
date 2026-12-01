import test from "node:test";
import assert from "node:assert/strict";
import { MAX_OPS, validateJoin, validateOps } from "../src/protocol.js";

test("validateOps accepts a small, well-formed batch", () => {
  assert.equal(validateOps([{ kind: "cell.set", address: "A1", values: [[1]] }]), null);
});

test("validateOps rejects empty, non-array, and malformed batches", () => {
  assert.match(validateOps([]), /non-empty/);
  assert.match(validateOps(null), /non-empty/);
  assert.match(validateOps({ kind: "cell.set" }), /non-empty/);
  assert.match(validateOps([{ kind: "" }]), /string kind/);
  assert.match(validateOps([{ kind: 7 }]), /string kind/);
  assert.match(validateOps([null]), /string kind/);
});

test("validateOps enforces the op count bound", () => {
  const atLimit = Array.from({ length: MAX_OPS }, () => ({ kind: "cell.clear", address: "A1" }));
  assert.equal(validateOps(atLimit), null);
  const overLimit = [...atLimit, { kind: "cell.clear", address: "A1" }];
  assert.match(validateOps(overLimit), new RegExp(`at most ${MAX_OPS}`));
});

test("validateOps enforces the serialized size bound", () => {
  const big = [{ kind: "text.insert", text: "x".repeat(64 * 1024) }];
  assert.match(validateOps(big), /too large/);
});

test("validateJoin requires doc, client, and name", () => {
  assert.equal(validateJoin({ doc: "d", client: "c", name: "Ana" }), null);
  assert.match(validateJoin(null), /object/);
  assert.match(validateJoin({}), /doc is required/);
  assert.match(validateJoin({ doc: "d" }), /client is required/);
  assert.match(validateJoin({ doc: "d", client: "c" }), /name is required/);
  assert.match(validateJoin({ doc: "d", client: "c", name: "   " }), /name is required/);
});

test("validateJoin bounds field lengths", () => {
  assert.match(validateJoin({ doc: "d".repeat(257), client: "c", name: "n" }), /too long/);
  assert.match(validateJoin({ doc: "d", client: "c".repeat(257), name: "n" }), /too long/);
  assert.match(validateJoin({ doc: "d", client: "c", name: "n".repeat(129) }), /too long/);
});
