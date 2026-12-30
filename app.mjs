// Local web server. One tab owns the camera at a time, and only that tab receives readings and the picture.
import http from "node:http";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

const files = { "/": ["index.html", "text/html"], "/rest.mjs": ["rest.mjs", "text/javascript"], "/breaths.mjs": ["breaths.mjs", "text/javascript"], "/face.mjs": ["face.mjs", "text/javascript"] };

export function createApp(source, { demo = false, record = false } = {}) {
  const tabs = new Map();
  let owner = null, run = 0, chain = Promise.resolve();
  const queue = (job) => (chain = chain.then(job, job)); // starts and stops never overlap
  const send = (id, type, data) => tabs.get(id)?.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);

  function release(id) {
    if (owner !== id) return chain;
    owner = null; run++;
    return queue(async () => {
      try { await source.stop(); send(id, "status", { running: false }); }
      catch { send(id, "problem", { text: "The camera may still be on. Close the app to turn it off." }); }
    });
  }
  async function start(id, mode, options) {
    const mine = ++run; owner = id;
    const emit = (type, data) => { if (mine !== run) return; send(id, type, data); if (type === "problem") release(id); };
    await queue(async () => {
      if (mine !== run) return;
      await source.stop();
      try { await source.start(mode, emit, options); } catch (e) { emit("problem", { text: e.message }); return; }
      if (mine === run) send(id, "status", { running: true });
    });
  }

  const server = http.createServer(async (req, res) => {
    const path = req.url.split("?")[0], end = (code, text = "") => { res.writeHead(code); res.end(text); };
    const port = server.address().port, own = [`127.0.0.1:${port}`, `localhost:${port}`], id = req.headers["x-tab"];
    if (!own.includes(req.headers.host)) return end(403);
    if (req.headers.origin && !own.includes(req.headers.origin.replace("http://", ""))) return end(403);
    try {
      if (req.method === "POST") {
        if (!tabs.has(id)) return end(403);
        if (path === "/stop") { await release(id); return end(204); }
        if (path !== "/start-calm" && path !== "/start-rest") return end(404);
        if (owner && owner !== id) return end(409, "Another tab is using the camera. Close it or stop it there first.");
        await start(id, path.slice(7), { face: req.url.endsWith("?face=1") }); return end(204);
      }
      if (path === "/events") {
        const tab = randomUUID();
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
        tabs.set(tab, res); send(tab, "hello", { tab, demo, record });
        return res.on("close", () => { tabs.delete(tab); release(tab); });
      }
      if (path === "/frame") {
        const f = id && id === owner ? source.frame() : null; if (!f) return end(204);
        res.writeHead(200, { "cache-control": "no-store", "x-width": f.W, "x-height": f.H }); return res.end(f.out);
      }
      if (!files[path]) return end(404);
      const [name, type] = files[path], body = await readFile(new URL(`public/${name}`, import.meta.url));
      res.writeHead(200, { "content-type": `${type}; charset=utf-8`, "cache-control": "no-store" }); res.end(body);
    } catch { if (!res.headersSent) end(500); }
  });
  return { server, close: () => queue(() => source.stop()) };
}
