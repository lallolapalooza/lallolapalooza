// Maps collaboration ops onto an Office.js batch runner.
// `run` receives the Excel or Word global (or a test double) and returns the callback's result.

export function createAdapter({ kind, run }) {
  return {
    kind,
    async getSelection() {
      return run(async (ctx) => {
        if (kind === "Excel") {
          const sheet = ctx.workbook.worksheets.getActiveWorksheet();
          const range = ctx.workbook.getSelectedRange();
          sheet.load("name");
          range.load("address,values");
          await ctx.sync();
          return {
            ops: [{ kind: "cell.set", sheet: sheet.name, address: range.address, values: range.values }],
            selection: { address: range.address, values: range.values },
          };
        }
        const selection = ctx.document.getSelection();
        selection.load("text");
        await ctx.sync();
        return { ops: [{ kind: "text.insert", text: selection.text }], selection: { text: selection.text } };
      });
    },

    async applyRemote(op) {
      if (!op || typeof op.kind !== "string") throw new Error("invalid op");
      return run(async (ctx) => {
        switch (op.kind) {
          case "cell.set": {
            const sheet = op.sheet
              ? ctx.workbook.worksheets.getItem(op.sheet)
              : ctx.workbook.worksheets.getActiveWorksheet();
            sheet.getRange(op.address).values = op.values;
            await ctx.sync();
            return;
          }
          case "cell.clear": {
            const sheet = ctx.workbook.worksheets.getActiveWorksheet();
            sheet.getRange(op.address).clear("Contents");
            await ctx.sync();
            return;
          }
          case "text.insert": {
            if (!op.text) return;
            ctx.document.getSelection().insertText(op.text, "End");
            await ctx.sync();
            return;
          }
          default:
            throw new Error(`unsupported op kind: ${op.kind}`);
        }
      });
    },
  };
}
