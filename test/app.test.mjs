import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../app.mjs";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// A fake camera that records what happens to it and can be slow.
function fake({ slowStart = 0, slowStop = 0 } = {}) {
  const c = { on: 0, most: 0, starts: 0, emit: null, async start(_m, emit) { c.starts++; c.on++; c.most = Math.max(c.most, c.on); c.emit = emit; await wait(slowStart); }, async stop() { await wait(slowStop); c.on = 0; }, frame: () => ({ W: 1, H: 1, out: Buffer.alloc(4) }) };
  return c;
}
async function open(camera, body) {
  const app = createApp(camera); await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${app.server.address().port}`;
  const tab = async () => {
    const stop = new AbortController(), res = await fetch(url + "/events", { signal: stop.signal }), got = [], t = { got, close: () => stop.abort() };
    (async () => { let s = ""; try { for await (const x of res.body) { s += Buffer.from(x).toString(); const parts = s.split("\n\n"); s = parts.pop(); for (const q of parts) { const [, type, data] = q.match(/event: (.*)\ndata: (.*)/); got.push([type, JSON.parse(data)]); } } } catch {} })();
    while (!got.length) await wait(5);
    t.post = (p) => fetch(url + p, { method: "POST", headers: { "x-tab": got[0][1].tab } });
    t.frame = () => fetch(url + "/frame", { headers: { "x-tab": got[0][1].tab } }); return t;
  };
  try { await body(tab, url); } finally { app.server.closeAllConnections(); app.server.close(); }
}
test("only the tab that started the camera receives readings and the picture", async () => {
  const cam = fake(); await open(cam, async (tab) => {
    const a = await tab(), b = await tab(); await a.post("/start-rest"); cam.emit("reading", { value: 1 }); await wait(30);
    assert.ok(a.got.some(([t]) => t === "reading")); assert.ok(!b.got.some(([t]) => t === "reading"));
    assert.equal((await a.frame()).status, 200); assert.equal((await b.frame()).status, 204);
    assert.equal((await b.post("/start-rest")).status, 409); await b.post("/stop"); assert.equal(cam.on, 1);
  });
});
test("closing the owner stops the camera while another tab stays open", async () => {
  const cam = fake(); await open(cam, async (tab) => { const a = await tab(), b = await tab(); await a.post("/start-calm"); a.close(); await wait(60); assert.equal(cam.on, 0); assert.equal((await b.post("/start-calm")).status, 204); });
});
test("closing the tab during a slow start leaves the camera off", async () => {
  const cam = fake({ slowStart: 80 }); await open(cam, async (tab) => { const a = await tab(); a.post("/start-calm").catch(() => {}); await wait(20); a.close(); await wait(200); assert.equal(cam.on, 0); });
});
test("stop and a quick new start never overlap, and late events are dropped", async () => {
  const cam = fake({ slowStop: 40 }); await open(cam, async (tab) => {
    const a = await tab(); await a.post("/start-rest"); const old = cam.emit; a.post("/stop"); await wait(5); await a.post("/start-rest");
    old("reading", { value: 9 }); old("problem", { text: "late" }); await wait(80);
    assert.ok(!a.got.some(([t]) => t === "reading" || t === "problem")); assert.equal(cam.most, 1); assert.equal(cam.on, 1);
  });
});
test("a camera problem is reported once and turns the camera off", async () => {
  const cam = fake(); await open(cam, async (tab) => { const a = await tab(); await a.post("/start-rest"); cam.emit("problem", { text: "x" }); cam.emit("problem", { text: "x" }); await wait(60); assert.equal(a.got.filter(([t]) => t === "problem").length, 1); assert.equal(cam.on, 0); });
});
test("requests without an open tab or from another site are refused", () => open(fake(), async (_tab, url) => {
  assert.equal((await fetch(url + "/start-calm", { method: "POST" })).status, 403);
  assert.equal((await fetch(url + "/", { headers: { origin: "http://evil.test" } })).status, 403);
  assert.equal((await fetch(url + "/.env")).status, 404);
}));
