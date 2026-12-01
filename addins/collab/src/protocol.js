// Collaboration envelope for the add-in. Version 1 is deliberately small:
// a session keyed by document id, sequenced batches, and a base revision for conflict detection.

export const PROTOCOL_VERSION = 1;
export const MAX_OPS = 100;
export const MAX_BODY_BYTES = 64 * 1024;

export function isOp(op) {
  return op && typeof op === "object" && typeof op.kind === "string" && op.kind.length > 0 && op.kind.length <= 64;
}

export function validateOps(ops) {
  if (!Array.isArray(ops) || ops.length === 0) return "ops must be a non-empty array";
  if (ops.length > MAX_OPS) return `at most ${MAX_OPS} ops per batch`;
  for (const op of ops) if (!isOp(op)) return "each op needs a string kind";
  const size = JSON.stringify(ops).length;
  if (size > MAX_BODY_BYTES) return "ops batch too large";
  return null;
}

export function validateJoin(body) {
  if (!body || typeof body !== "object") return "join body must be an object";
  for (const field of ["doc", "client", "name"]) {
    if (typeof body[field] !== "string" || body[field].trim() === "") return `${field} is required`;
  }
  if (body.doc.length > 256 || body.client.length > 256 || body.name.length > 128) return "join field too long";
  return null;
}
