// Counts breaths in and out from the chest movement trace. No camera or DOM here, so it can be tested alone.
// The trace has no fixed unit, so the size of a breath is judged against the recent movement itself.
// Assumption to confirm with a live camera: the trace rises when the chest rises (breathing in).
const WARMUP = 3, WINDOW = 12, SMOOTH = 0.5, MIN_HALF = 0.45; // seconds
const BRIDGE = 1.5; // a shorter loss of signal does not restart the count
const EARLY = 35;   // the SDK calls the trace steady only after about 30 s, so the start is kept until then

export class Breaths {
  constructor() { this.ins = this.outs = 0; this.since = null; this.partial = false; this.early = []; this.lose(); this.partial = false; }
  // Forget the current movement but keep the counts. From here on the total misses a part of the rest.
  lose() { if (this.early.length || this.since != null) this.partial = true; this.early = []; this.raw = []; this.trace = []; this.phase = this.high = this.low = null; this.ready = false; }
  add({ value, stable }, at) {
    if (!Number.isFinite(value)) return this.lose();
    if (this.since == null) {
      if (!stable) { this.early.push({ value, at }); if (at - this.early[0].at > EARLY) { this.early.shift(); this.partial = true; } return; }
      const early = this.early; this.early = []; this.since = early[0]?.at ?? at;
      for (const p of early) this.take(p.value, p.at);
    }
    const last = this.raw.at(-1);
    if (!stable) { if (last && at - last.at > BRIDGE) this.lose(); return; }
    this.take(value, at);
  }
  take(value, at) {
    let last = this.raw.at(-1);
    if (last && at <= last.at) return;
    if (last && at - last.at > BRIDGE) { this.lose(); last = null; }
    if (last && at - last.at > SMOOTH) { this.raw = []; last = null; } // after a short loss, do not average across it
    this.raw.push({ at, value });
    while (at - this.raw[0].at > SMOOTH) this.raw.shift();
    const p = { at, v: this.raw.reduce((s, q) => s + q.value, 0) / this.raw.length, step: last ? Math.abs(value - last.value) : 0 };
    this.trace.push(p); while (at - this.trace[0].at > WINDOW) this.trace.shift();
    if (at - this.trace[0].at < WARMUP && !this.ready) return;
    const need = this.size(); if (!need) return;
    if (this.ready) return this.follow(p, need);
    this.ready = true; for (const q of this.trace) this.follow(q, need);
  }
  // A breath in ends when the chest has clearly turned down, a breath out when it has clearly turned up.
  follow(p, need) {
    this.high ??= p; this.low ??= p;
    if (this.phase !== "out" && p.v > this.high.v) this.high = p;
    if (this.phase !== "in" && p.v < this.low.v) this.low = p;
    if (this.phase !== "out" && this.high.v - p.v > need) {
      if (this.phase && this.high.at - this.low.at >= MIN_HALF) this.ins++;
      this.phase = "out"; this.low = p;
    } else if (this.phase !== "in" && p.v - this.low.v > need) {
      if (this.phase && this.low.at - this.high.at >= MIN_HALF) this.outs++;
      this.phase = "in"; this.high = p;
    }
  }
  // Smallest movement that counts as a turn, or 0 when there is no breathing rhythm to see.
  size() {
    const vs = this.trace.map((p) => p.v).sort((a, b) => a - b), q = (f) => vs[Math.floor(f * (vs.length - 1))];
    const range = q(0.9) - q(0.1), jitter = this.trace.reduce((s, p) => s + p.step, 0) / this.trace.length;
    return range > 1e-6 && range > jitter * 2 ? range * 0.35 : 0;
  }
}
