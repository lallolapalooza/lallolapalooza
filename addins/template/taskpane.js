/* Minimal task-pane skeleton: Office.js host detection, session connect, presence rendering.
 * Transport is a stub: replace `openSession` with the host's collaboration contract
 * (GridCraft #3613 authoritative server or WordCraft RFC-0020 adapter) as described in
 * ../README.md and ../../IMPLEMENTATION.md. */
Office.onReady((info) => {
  const host = info.host;
  document.getElementById("host").textContent = "host: " + host;
  document.getElementById("connect").onclick = () => connect(host);
  document.getElementById("push").onclick = () => pushSelection(host);
});

let socket = null;

function log(line) {
  const el = document.getElementById("log");
  el.textContent = (line + "\n" + el.textContent).slice(0, 4000);
}

function renderPresence(users) {
  const ul = document.getElementById("presence");
  ul.innerHTML = "";
  for (const u of users) {
    const li = document.createElement("li");
    li.textContent = u.name + (u.color ? " (" + u.color + ")" : "");
    ul.appendChild(li);
  }
}

async function connect(host) {
  const session = document.getElementById("session").value.trim();
  if (!session) return log("session id required");
  // TODO(contract): open WebSocket/HTTP session per the host app's collab contract.
  socket = { session, send: (msg) => log("send " + JSON.stringify(msg)) };
  renderPresence([{ name: "you" }]);
  log("connected to " + session);
}

async function pushSelection(host) {
  if (!socket) return log("not connected");
  if (host === Office.HostType.Excel) {
    await Excel.run(async (ctx) => {
      const r = ctx.workbook.getSelectedRange();
      r.load("address,values");
      await ctx.sync();
      socket.send({ kind: "selection", address: r.address, values: r.values });
    });
  } else {
    await Word.run(async (ctx) => {
      const sel = ctx.document.getSelection();
      sel.load("text");
      await ctx.sync();
      socket.send({ kind: "selection", text: sel.text });
    });
  }
}
