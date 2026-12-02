// Browser-companion coauthoring writer (option B): replay a WAC edit-session RPC with the
// signed-in browser's cookies and session headers. No sideload, no whole-file upload.
//
// The caller supplies a request *template* captured from the user's own session
// (URL, headers, body) and a function that substitutes the target cell value; the browser
// session's cookies are forwarded verbatim. Treat cookies/headers as secrets: they are never
// logged or persisted here.
export function createWacWriter({ template, cookies, fetchImpl = fetch }) {
  if (!template || !template.url) throw new Error("template with url required");
  if (!cookies || typeof cookies !== "string") throw new Error("cookie header required");
  if (typeof template.body !== "function") throw new Error("template.body(edit) required");

  return {
    async apply(edit) {
      const body = template.body(edit);
      const headers = { ...(template.headers || {}), cookie: cookies };
      const res = await fetchImpl(template.url, { method: template.method || "POST", headers, body });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch {}
      if (!res.ok) {
        const err = new Error(`WAC edit failed: ${res.status}`);
        err.status = res.status;
        err.body = text.slice(0, 500);
        throw err;
      }
      return { status: res.status, json };
    },
  };
}

export const REQUIRED_HEADERS = [
  "content-type",
  "x-xl-sessionid",
  "x-usersessionid",
  "x-usertype",
  "x-waccluster",
  "x-key",
  "x-aad-token",
];

// Concrete builder for the captured Excel Online mutation (SetRichTextCell).
// Fields are 0-based rows/columns; `text` is written verbatim (captured traffic used a trailing \n).
export function buildSetCellRequest(template, { sheet, row, column, text, revision = 0 }) {
  if (!template || !template.body) throw new Error("template with body required");
  const body = structuredClone(template.body);
  body.context.ClientRequestId = (globalThis.crypto?.randomUUID?.() ) || body.context.ClientRequestId;
  body.context.InstantaneousType = 1;
  body.context.MakeInstantaneousChange = true;
  const p = body.setCellParameters;
  if (!p) throw new Error("template is not a SetCellParameters request");
  p.CurrentObject = sheet;
  p.ActiveCell = { SheetName: sheet, NamedObjectName: "", FirstRow: row, FirstColumn: column };
  p.Row = row;
  p.Column = column;
  p.RowCount = 1;
  p.ColumnCount = 1;
  p.SetCellRanges = {
    SheetName: sheet,
    NamedObjectName: "",
    Ranges: [{ FirstRow: row, FirstColumn: column, LastRow: row, LastColumn: column }],
  };
  p.FormattedText = { Text: text, TextRuns: null, Fonts: null };
  p.Revision = revision;
  return { url: template.url, headers: template.headers || {}, body };
}

// Word: build the next PutChanges revision from a captured template.
// The captured payload is a full revision manifest: the replay must advance Revision.Id, point
// BaseId/ExpectedLatestId at the previous revision, and rewrite the text property (469769250).
// Verified live: the service stamped RevisionId "<guid>|<seq+1>" and the open tab updated.
export function buildWordPutChanges(template, { fromText, toText }) {
  if (!template || !template.body) throw new Error("template with body required");
  if (typeof fromText !== "string" || typeof toText !== "string") throw new Error("fromText/toText required");
  const data = JSON.parse(template.body);
  const op = data?.srs?.[0]?.[1];
  if (!op || !op.Revision?.Id) throw new Error("template is not a PutChanges revision manifest");
  const current = op.Revision.Id;
  const [guid, seq] = current.split("|");
  const next = `${guid}|${Number(seq) + 1}`;
  op.Revision.BaseId = current;
  op.Revision.ExpectedLatestId = current;
  op.ExpectedLatestId = current;
  op.Revision.Id = next;
  op.ClientToWfeTime = 0;
  let touched = 0;
  for (const group of op.Revision.ObjectGroups || []) {
    for (const obj of group.Objects || []) {
      const props = obj.Properties || [];
      for (let i = 0; i < props.length - 1; i += 2) {
        if (props[i] === 469769250 && typeof props[i + 1] === "string" && props[i + 1].includes(fromText)) {
          props[i + 1] = props[i + 1].split(fromText).join(toText);
          touched++;
        }
      }
    }
  }
  if (!touched) throw new Error("fromText not present in the revision text properties");
  return { url: template.url, headers: template.headers || {}, body: JSON.stringify(data), revision: next };
}
