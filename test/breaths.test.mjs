import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Breaths } from "../public/breaths.mjs";
import { Face, topExpression } from "../public/face.mjs";
const run = (f, fs = 10) => { const b = new Breaths(); for (let k = 0; k < 60 * fs; k++) b.add(f(k / fs), k / fs); return b; };
const wave = (rate, t) => Math.sin((2 * Math.PI * rate * t) / 60);
for (const rate of [6, 14, 20, 40]) for (const fs of [10, 30]) test(`${rate} breaths a minute at ${fs} samples a second`, () => {
  const b = run((t) => ({ value: wave(rate, t), stable: true }), fs); assert.ok(Math.abs(b.ins - rate) <= 1 && Math.abs(b.outs - rate) <= 1, `${b.ins}/${b.outs}`);
});
test("a still chest and an unsteady signal give no breaths", () => { assert.equal(run(() => ({ value: 3, stable: true })).ins, 0); const b = run((t) => ({ value: wave(14, t), stable: false })); assert.equal(b.ins, 0); assert.equal(b.since, null); });
test("a lost signal pauses the count", () => { const b = run((t) => ({ value: wave(15, t), stable: t < 20 || t > 40 })); assert.ok(b.ins >= 8 && b.ins <= 11, String(b.ins)); });
test("an unclear expression is not named", () => {
  assert.equal(topExpression([{ type: 6, confidence: 0.8 }, { type: 5, confidence: 0.1 }]), "neutral");
  assert.equal(topExpression([{ type: 6, confidence: 0.3 }, { type: 5, confidence: 0.3 }, { type: 7, confidence: 0.3 }]), null); assert.equal(topExpression([]), null);
});
test("talking needs more than a flicker and ends after silence", () => {
  const f = new Face(); f.add({ talking: true }, 0); assert.equal(f.talking(0.2), false);
  for (let t = 0.2; t <= 1.4; t += 0.2) f.add({ talking: true }, t); assert.equal(f.talking(1.4), true);
  f.add({ talking: false }, 3); assert.equal(f.talking(3), false);
});
const cases = JSON.parse(readFileSync(new URL("./breaths-cases.json", import.meta.url), "utf8"));
const passed = (change = (s) => s) => cases.filter((c) => { const b = new Breaths(); for (const [at, value, stable] of c.samples) b.add({ value, stable: change(stable, at) }, at); return [b.ins, b.outs].every((n) => Math.abs(n - c.cycles) <= c.tolerance); }).length;
// Computer-made signals, not people. The known miss is unstable_5s: a breath cut by a long loss is not guessed.
test("19 of 20 generated signals are counted", () => assert.equal(passed(), 19));
for (const gap of [0.1, 0.5, 0.9]) test(`a ${gap} s flicker does not restart the count`, () => assert.ok(passed((s, at) => s && at % 5 >= gap) >= 18, String(passed((s, at) => s && at % 5 >= gap))));
test("the first 30 seconds are counted once the signal is steady", () => {
  assert.ok(passed((s, at) => s && at >= 30) >= 18, String(passed((s, at) => s && at >= 30)));
  const b = run((t) => ({ value: wave(20, t), stable: t >= 30 })); assert.ok(b.ins >= 19 && b.ins <= 20); assert.equal(b.partial, false);
});
test("a total that misses a part says so", () => {
  assert.equal(run((t) => ({ value: wave(15, t), stable: t < 20 || t > 25 })).partial, true);
  const b = new Breaths(); for (let t = 0; t < 10; t += 0.1) b.add({ value: wave(15, t), stable: false }, t); b.lose(); assert.equal(b.partial, true);
});
test("an equal split between two expressions is not named", () => assert.equal(topExpression([{ type: 5, confidence: 0.5 }, { type: 6, confidence: 0.5 }]), null));
test("flickers and far apart samples are not talking", () => {
  const f = new Face(); for (let k = 0; k < 100; k++) { f.add({ talking: k % 10 < 2 }, k / 10); assert.equal(f.talking(k / 10), false); }
  const g = new Face(); g.add({ talking: true }, 0); g.add({ talking: true }, 5); assert.equal(g.talking(5), false);
});
