// Turns face samples into two plain facts: what the face looks like and whether the person is talking.
// An expression is not a feeling or a health sign, so it never changes when a rest ends.
export const LOOKS = { 1: "angry", 2: "contemptuous", 3: "disgusted", 4: "afraid", 5: "happy", 6: "neutral", 7: "sad", 8: "surprised" };

export function topExpression(scores = []) {
  const sum = scores.reduce((s, x) => s + Math.max(0, x.confidence), 0), best = [...scores].sort((a, b) => b.confidence - a.confidence)[0];
  return best && sum > 0 && best.confidence / sum > 0.5 && LOOKS[best.type] ? LOOKS[best.type] : null;
}

export class Face {
  constructor() { this.looks = []; this.talk = []; this.lastTalk = null; }
  add({ look, talking }, at) {
    if (look !== undefined) { this.looks.push({ look, at }); while (at - this.looks[0].at > 1.5) this.looks.shift(); }
    if (talking === undefined) return;
    this.talk.push({ talking, at }); while (at - this.talk[0].at > 1.5) this.talk.shift();
    if (this.talking(at)) this.lastTalk = at;
  }
  // Shown only when most of the last second and a half agrees.
  look(at) {
    const xs = this.looks.filter((x) => at - x.at <= 1.5), n = {}; for (const { look } of xs) if (look) n[look] = (n[look] ?? 0) + 1;
    const [best, count] = Object.entries(n).sort((a, b) => b[1] - a[1])[0] ?? []; return count > xs.length / 2 ? best : null;
  }
  // Talking means at least half of the last second and a half. Short flickers and two far apart samples do not count.
  talking(at) {
    const xs = this.talk.filter((x) => at - x.at <= 1.5), yes = xs.filter((x) => x.talking);
    return yes.length >= 3 && yes.length * 2 >= xs.length && yes.at(-1).at - yes[0].at >= 0.7;
  }
}
