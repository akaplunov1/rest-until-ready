import { test } from "node:test";
import assert from "node:assert/strict";
import { Rest, Signals, Picture, RULES, SETS, goals, againstUsual } from "../public/rest.mjs";
const goal = goals({ breathing: 14, pulse: 70 }), onlyB = goals({ breathing: 14, pulse: null });
const run = (g, f, to = 200) => { const r = new Rest(g); for (let t = 1; t <= to; t++) { f(r, t); const c = r.check(t); if (c.state !== "wait") return { t, ...c }; } return { t: to, ...r.check(to) }; };
const b = (value, stable = true) => ({ kind: "breathing", value, stable }), p = (value, stable = true) => ({ kind: "pulse", value, stable });
const LOST = { t: 180, state: "limit", reason: "no-signal" }, NO_PULSE = { ...LOST, reason: "no-pulse" };

test("comparison with the usual rest", () => {
  assert.equal(againstUsual(125, 90), "0:35 longer"); assert.equal(againstUsual(50, 120), "1:10 shorter"); assert.equal(againstUsual(94, 90), "about the same");
});
test("goals come from the calm level", () => assert.deepEqual(goal, { breathing: 18, pulse: 95 }));
test("never ready before the minimum", () => assert.equal(run(onlyB, (r, t) => r.add(b(14), t)).t, 30));
test("must hold after dropping", () => assert.equal(run(onlyB, (r, t) => r.add(b(t < 60 ? 28 : 16), t)).t, 68));
test("a spike restarts the hold", () => assert.equal(run(onlyB, (r, t) => r.add(b(t < 60 || t === 65 ? 28 : 16), t)).t, 74));
test("a spike between two checks restarts the hold", () => {
  const r = new Rest(onlyB); for (let t = 20; t <= 28; t++) r.add(b(14), t);
  r.add(b(35), 28.05); r.add(b(14), 28.1); assert.equal(r.check(30).state, "wait");
});
test("one reading followed by silence is not enough", () => assert.deepEqual(run(onlyB, (r, t) => { if (t === 22) r.add(b(14), t); }), LOST));
test("an unstable reading cancels the hold", () => assert.deepEqual(run(onlyB, (r, t) => r.add(t <= 22 ? b(14) : b(30, false), t)), LOST));
test("a bad picture cancels the hold", () => assert.deepEqual(run(onlyB, (r, t) => { if (t === 25) r.quality(false); r.add(b(14), t); }), LOST));
test("high pulse blocks ready", () => assert.equal(run(goal, (r, t) => { r.add(p(t < 100 ? 130 : 90), t); r.add(b(14), t); }).t, 113));
test("a pulse lost while high does not count as settled", () => assert.deepEqual(run(goal, (r, t) => { if (t < 20) r.add(p(132), t); r.add(b(14), t); }), NO_PULSE));
test("a pulse lost while low does not count as settled", () => assert.deepEqual(run(goal, (r, t) => { if (t < 10) r.add(p(80), t); r.add(b(14), t); }), NO_PULSE));
test("pulse alone is not enough", () => assert.equal(run(goal, (r, t) => r.add(p(70), t)).state, "limit"));
test("the limit wins at three minutes", () => assert.deepEqual(run(onlyB, (r, t) => { if (t >= 172) r.add(b(14), t); }), { t: 180, state: "limit", reason: "not-settled" }));
test("pulse is judged by several readings, not one", () => {
  assert.deepEqual(run(goal, (r, t) => { if (t === 31) r.add(p(70), t); r.add(b(14), t); }), NO_PULSE);
  assert.equal(run(goal, (r, t) => { r.add(t % 7 ? p(80) : p(80, false), t); r.add(b(14), t); }).t, 30);
  assert.equal(run(goal, (r, t) => { r.add(p(t % 8 ? 80 : 99), t); r.add(b(14), t); }).t, 30);
  assert.equal(run(goal, (r, t) => { if (t % 3 === 0) r.add(p(80), t); r.add(b(14), t); }).t, 30);
  assert.equal(run(goal, (r, t) => { r.add(p(80, t < 12), t); r.add(b(14), t); }).state, "limit");
});
test("readings are rounded like the screen", () => {
  assert.equal(run(onlyB, (r, t) => r.add(b(18.4), t)).state, "ready"); assert.equal(run(onlyB, (r, t) => r.add(b(18.5), t)).state, "limit");
});
test("a heavy set waits at least two minutes and up to five", () => {
  const heavy = (f) => { const r = new Rest(onlyB, { ...RULES, ...SETS.heavy }); for (let t = 1; ; t++) { r.add(b(f(t)), t); const c = r.check(t); if (c.state !== "wait") return [t, c.state]; } };
  assert.deepEqual(heavy(() => 14), [120, "ready"]); assert.deepEqual(heavy(() => 25), [300, "limit"]);
});
test("no Ready while the picture is bad, and the hold survives a flicker", () => {
  const r = new Rest(onlyB); for (let t = 20; t <= 30; t++) r.add(b(14), t);
  r.paused = true; assert.equal(r.check(31).state, "wait"); r.paused = false; assert.equal(r.check(31.2).state, "ready");
});
test("a picture is bad only after one second", () => {
  const q = new Picture(); q.set(false, 10); assert.equal(q.bad(10.2), false); q.set(true, 10.2); assert.equal(q.bad(12), false);
  q.set(false, 20); assert.equal(q.bad(21), true); q.set(true, 22); assert.equal(q.bad(22.2), true); assert.equal(q.bad(22.5), false);
  for (let t = 30; t < 32; t += 0.25) { q.set(false, t); q.set(true, t + 0.2); } assert.equal(q.bad(31.9), true);
});
test("talking stays out of breathing until the average has passed", () => {
  const go = (guard) => { const r = new Rest(onlyB); for (let t = 1; t <= 200; t++) { if (guard && t >= 10 && t <= 25) r.signals.block(t + 31); r.add(b(14), t); if (r.check(t).state !== "wait") return t; } };
  assert.equal(go(false), 30); assert.equal(go(true), 64);
});
const calmAt = (f, every = 1) => { const s = new Signals(); for (let t = 30; t <= 150; t += every) { s.add(f(t), t); const c = s.calm(t); if (t >= 40 && c.breathing != null) return { t, level: c.breathing }; } return s.calm(150); };
test("calm level needs two separate averages that agree", () => {
  assert.deepEqual(calmAt(() => b(14)), { t: 62, level: 14 });
  assert.deepEqual(calmAt((t) => b(14, t !== 50)), { t: 83, level: 14 });
  const falling = calmAt((t) => b(14 + 8 * Math.exp(-t / 45))); assert.ok(falling.t > 80 && falling.level < 16, JSON.stringify(falling));
  assert.equal(calmAt((t) => b(30 - t / 10)).settling, true);
});
test("calm breathing uses only confident readings", () => {
  const c = (n) => (t) => ({ ...b(t < 60 ? 14 : n < 50 ? 20 : 14), confidence: t < 60 ? 80 : n });
  assert.equal(calmAt(c(46)).breathing, null); assert.equal(calmAt(c(80)).level, 14);
});
test("one unsteady pulse does not lose the calm pulse", () => {
  const s = new Signals(); for (const t of [30, 31, 32]) s.add(p(68), t); s.add(p(90, false), 33); assert.equal(s.calm(33).pulse, 68);
});
