// Decides when a rest is over. No camera, network or DOM here, so it can be tested alone.
export const RULES = {
  min: 30,               // never say ready earlier (s)
  max: 180,              // stop waiting and let the person decide (s)
  hold: 8,               // measured values must stay at or below the goal this long (s)
  holdReadings: 3,       // and at least this many breathing readings must confirm it
  fresh: 10,             // a reading older than this no longer counts (s)
  pulseWindow: 10,       // pulse is the middle value of this many seconds
  pulseReadings: 3,      // with at least this many steady readings,
  pulseSpan: 6,          // spread over at least this long (s),
  pulseFresh: 5,         // the newest no older than this (s)
  average: 30,           // the SDK averages breathing over this long (s)
  calmDrift: 1,          // calm breathing may differ this much between two separate averages
  calmConfidence: 50,    // calm breathing uses only readings the SDK is this sure about (0-100)
  breathingFactor: 1.25, // goal = calm breathing x this, rounded
  pulseMargin: 25,       // goal = calm pulse + this, rounded
};

// A heavy set is short, so breathing settles long before the muscles do.
export const SETS = { lighter: {}, heavy: { min: 120, max: 300 } };

export function goals(calm, rules = RULES) {
  return {
    breathing: calm.breathing == null ? null : Math.round(calm.breathing * rules.breathingFactor),
    pulse: calm.pulse == null ? null : Math.round(calm.pulse + rules.pulseMargin),
  };
}

// Compares this rest with the fixed time the person normally uses. Whole seconds.
export function againstUsual(rest, usual) {
  const d = rest - usual, a = Math.abs(d);
  return a < 5 ? "about the same" : `${Math.floor(a / 60)}:${String(a % 60).padStart(2, "0")} ${d > 0 ? "longer" : "shorter"}`;
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const usable = (r) => r.stable && Number.isFinite(r.value) && r.value > 0;

// One bad frame is not a bad picture: it counts after 1 s and is over after 0.5 s of good picture.
export class Picture {
  constructor() { this.ok = true; this.badSince = null; this.okSince = 0; }
  set(ok, at) {
    if (ok === this.ok) return;
    this.ok = ok;
    if (ok) this.okSince = at; else if (this.badSince == null || at - this.okSince >= 0.5) this.badSince = at;
  }
  bad(at) {
    if (this.badSince != null && this.ok && at - this.okSince >= 0.5) this.badSince = null;
    return this.badSince != null && at - this.badSince >= 1;
  }
}

// Keeps an unbroken run of good readings for each signal. One bad reading or a long gap starts it again.
export class Signals {
  constructor(rules = RULES) { this.rules = rules; this.runs = { breathing: [], pulse: [] }; this.good = true; this.blocked = 0; }
  add(r, at) {
    const run = this.runs[r.kind], last = run.at(-1);
    if (r.kind === "pulse" && this.good && !r.stable) return false; // one unsteady pulse is skipped, the age limits do the rest
    if (!this.good || !usable(r) || (r.kind === "breathing" && at < this.blocked)) { run.length = 0; return false; }
    if (last && at - last.at > this.rules.fresh) run.length = 0;
    run.push({ value: r.value, at, confidence: r.confidence });
    return true;
  }
  // The SDK says whether the picture is good enough to measure.
  quality(ok) { this.good = ok; if (!ok) this.lose(); }
  lose() { this.runs.breathing.length = this.runs.pulse.length = 0; }
  // Talking stays in the SDK's breathing average until the whole window has passed.
  block(until) { this.blocked = Math.max(this.blocked, until); this.runs.breathing.length = 0; }
  now(kind, at) { const r = this.runs[kind].at(-1); return r && at - r.at <= this.rules.fresh ? r.value : null; }
  calm(at) {
    const values = (xs) => xs.map((r) => r.value), { average, calmDrift, calmConfidence } = this.rules;
    const pulse = this.now("pulse", at) != null && this.runs.pulse.length >= 3 ? median(values(this.runs.pulse)) : null;
    // Two averages that share no time must agree, or breathing is still settling.
    const run = this.runs.breathing.filter((r) => r.confidence == null || r.confidence >= calmConfidence), last = run.at(-1);
    if (!last || at - last.at > this.rules.fresh) return { breathing: null, pulse, settling: false };
    const late = run.filter((r) => last.at - r.at <= 5), early = run.filter((r) => last.at - r.at >= average && last.at - r.at <= average + 5);
    if (late.length < 3 || early.length < 3) return { breathing: null, pulse, settling: false };
    const level = median(values(late)), close = Math.abs(median(values(early)) - level) <= calmDrift;
    return { breathing: close ? level : null, pulse, settling: !close };
  }
  // Middle value of the recent pulse, so one reading can neither allow nor block Ready.
  pulse(at) {
    const { pulseWindow, pulseReadings, pulseSpan, pulseFresh } = this.rules, xs = this.runs.pulse.filter((r) => at - r.at <= pulseWindow);
    return xs.length >= pulseReadings && xs.at(-1).at - xs[0].at >= pulseSpan && at - xs.at(-1).at <= pulseFresh ? median(xs.map((r) => r.value)) : null;
  }
}

export class Rest {
  constructor(goal, rules = RULES) { this.goal = goal; this.rules = rules; this.signals = new Signals(rules); this.peak = {}; this.done = null; this.paused = false; this.reset(); }
  reset() { this.heldSince = this.heldUntil = null; this.confirmed = 0; }
  quality(ok) { this.signals.quality(ok); if (!ok) this.reset(); }
  // at = seconds since the rest began
  add(r, at) {
    const last = this.signals.runs.breathing.at(-1);
    if (!this.signals.add(r, at)) { if (r.kind === "breathing") this.reset(); return; }
    this.peak[r.kind] = Math.max(this.peak[r.kind] ?? 0, r.value);
    if (r.kind === "breathing" && last && at - last.at > this.rules.fresh) this.reset();
    if (this.why(at) !== "holding") return this.reset();
    // Only new breathing readings extend the hold. Time passing does not.
    if (r.kind === "breathing") { this.heldSince ??= at; this.heldUntil = at; this.confirmed++; }
  }
  why(at) {
    const b = this.signals.now("breathing", at), p = this.signals.pulse(at);
    if (b == null || this.goal.breathing == null) return "no-signal";
    // Rounded like the numbers on the screen.
    if (Math.round(b) > this.goal.breathing) return "breathing-high";
    if (this.goal.pulse != null && p == null) return "no-pulse";
    if (this.goal.pulse != null && Math.round(p) > this.goal.pulse) return "pulse-high";
    return "holding";
  }
  // Returns { state: "wait" | "ready" | "limit", reason }
  check(at) {
    if (this.done) return this.done;
    const reason = this.why(at);
    if (reason !== "holding") this.reset();
    if (at >= this.rules.max) return (this.done = { state: "limit", reason: reason === "no-signal" || reason === "no-pulse" ? reason : "not-settled" });
    // paused = the picture is bad right now, even if only for a moment
    if (!this.paused && at >= this.rules.min && this.confirmed >= this.rules.holdReadings && this.heldUntil - this.heldSince >= this.rules.hold)
      return (this.done = { state: "ready", reason: "settled" });
    return { state: "wait", reason };
  }
}
