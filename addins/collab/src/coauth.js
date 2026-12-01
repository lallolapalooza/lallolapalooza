// Coauthoring writer: incremental, revision-checked batches instead of whole-file replacement.
//
// The host app owns the WOPI/Cobalt (or Graph) credential and exposes a small endpoint that
// applies one batch to the live coauthoring session; this module speaks that endpoint and never
// uploads a document. In embedded mode (the pane inside Excel/Word Online) Office.js already
// coauthors; this writer is for the local host (GridCraft/WordCraft) case.
import { validateOps, PROTOCOL_VERSION } from "./protocol.js";

export class CoauthConflict extends Error {
  constructor(seq, knowledge, ops) {
    super("coauth conflict");
    this.seq = seq;
    this.knowledge = knowledge;
    this.ops = ops;
  }
}

export function createCoauthWriter({ endpoint, token, docSessionId, fetchImpl = fetch }) {
  if (!endpoint) throw new Error("coauth endpoint required");
  if (!token) throw new Error("coauth token required (host-provided WOPI/Graph credential)");
  if (!docSessionId) throw new Error("docSessionId required");
  let seq = 0;
  let knowledge = null;

  return {
    get seq() {
      return seq;
    },
    get knowledge() {
      return knowledge;
    },

    async put(ops, { attempts = 2 } = {}) {
      const problem = validateOps(ops);
      if (problem) throw new Error(problem);
      for (let attempt = 0; attempt < attempts; attempt++) {
        const body = { v: PROTOCOL_VERSION, docSessionId, base: seq, knowledge, ops };
        const res = await fetchImpl(endpoint, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${token}`,
            "x-doc-session-id": docSessionId,
          },
          body: JSON.stringify(body),
        });
        const json = await res.json().catch(() => ({}));
        if (res.status === 200) {
          seq = json.seq;
          knowledge = json.knowledge ?? knowledge;
          return { seq, knowledge };
        }
        if (res.status === 409 && attempt === 0) {
          seq = json.seq;
          knowledge = json.knowledge ?? knowledge;
          // The conflict carries the remote ops that must be applied before retrying.
          throw new CoauthConflict(json.seq, knowledge, json.ops || []);
        }
        throw new Error(`coauth write failed: ${json.error || res.status}`);
      }
      throw new Error("coauth write exhausted retries");
    },
  };
}
