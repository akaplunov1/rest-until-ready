import { topExpression } from "./public/face.mjs";

// Where readings come from: the camera through the Presage SDK, or a simulation for trying the screen.
// Both have start(mode, emit, options), stop() and frame(). app.mjs never starts one before the last has stopped.
export function demoSource() {
  let timer, n = 0;
  return {
    async start(mode, emit, { face = false } = {}) {
      clearInterval(timer);
      const t0 = Date.now(), calm = { breathing: 14, pulse: 68 };
      const peak = mode === "calm" ? calm : { breathing: 28 + n, pulse: 138 + n * 3 };
      if (mode !== "calm") n++;
      let ticks = 0, turn = 0;
      timer = setInterval(() => {
        const t = (Date.now() - t0) / 1000, k = Math.exp(-t / 32), rate = calm.breathing + (peak.breathing - calm.breathing) * k;
        turn += (2 * Math.PI * rate) / 600;
        emit("trace", [{ value: Math.sin(turn), stable: t > 30, at: t }]);
        if (face) emit("face", { look: t < 12 && mode !== "calm" ? "surprised" : "neutral", talking: false });
        if (++ticks % 10) return;
        for (const kind of ["breathing", "pulse"])
          emit("reading", { kind, value: calm[kind] + (peak[kind] - calm[kind]) * k + Math.sin(t * 1.3) * 0.4, stable: t > (kind === "breathing" ? 30 : 12) });
      }, 100);
    },
    async stop() { clearInterval(timer); },
    frame: () => null,
  };
}

// Writes the numbers of each measurement to a file, so a live run can be checked later. No picture and no expression.
export function recorded(source, write) {
  return { ...source, start: (mode, emit, options) => {
    const t0 = performance.now(), log = (type, data) => write(JSON.stringify({ t: +((performance.now() - t0) / 1000).toFixed(3), type, data }) + "\n");
    log("start", { mode });
    return source.start(mode, (type, data) => { if (type !== "face") log(type, data); else if (data.talking !== undefined) log("talking", data.talking); emit(type, data); }, options);
  } };
}

const ERRORS = { 2: "The API key was not accepted. Check the .env file.", 4: "The Presage account has no credits left.", 5: "The Presage server did not answer. Check the internet connection or try another network.", 6: "The Presage server has a problem. Try again later.", 13: "This Presage account does not include one of the measurements. Try again without the face option.", 7: "The camera is not available. Close other apps that use it.", 14: "The camera is too slow. Add more light." };

export async function cameraSource(apiKey) {
  const { SmartSpectraSDK, CameraSelection, MetricType, PixelFormat } = await import("@smartspectra/node-sdk");
  const { decodeMetrics } = await import("@smartspectra/node-sdk/messages");
  let current = null, latest = null;
  async function stop() {
    const old = current; current = null; latest = null;
    if (old) try { await old.stopAsync(); } finally { await old.destroy(); }
  }
  return {
    stop,
    async start(_mode, emit, { face = false } = {}) {
      const sdk = (current = new SmartSpectraSDK({ apiKey, enableTelemetry: false, requestedMetrics: [MetricType.CHEST_BREATHING, MetricType.BREATHING_RATE, MetricType.PULSE_RATE, ...(face ? [MetricType.EXPRESSIONS, MetricType.TALKING] : [])] }));
      const live = () => current === sdk, seen = {};
      let started = false, ran = false, copied = 0;
      sdk.on("metrics", (buf) => {
        if (!live()) return;
        const m = decodeMetrics(buf);
        const send = (kind, list) => {
          const r = list?.at(-1), ts = Number(r?.timestamp);
          if (!r || (ts > 0 && ts <= seen[kind])) return; // a repeated measurement is not a new one
          if (ts > 0) seen[kind] = ts;
          emit("reading", { kind, value: r.value, stable: !!r.stable, confidence: r.confidence });
        };
        // Talking goes first, because it decides whether the rest of the packet may count.
        const look = m.face?.expression?.at(-1), talk = m.face?.talking?.at(-1);
        if (look || talk) emit("face", { ...(look && { look: look.stable ? topExpression(look.scores) : null }), ...(talk && { talking: !!(talk.detected && talk.stable) }) });
        // Each packet holds only the trace samples that are new since the last one.
        const trace = (m.breathing?.upperTrace ?? []).map((r) => ({ value: r.value, stable: !!r.stable, at: Number(r.timestamp) / 1e6 }));
        if (trace.length) emit("trace", trace);
        send("pulse", m.cardio?.pulseRate); send("breathing", m.breathing?.rate);
      });
      sdk.on("validationStatus", (code, _ts, hint) => live() && emit("hint", { ok: code === 0, code, text: code === 0 ? "" : hint }));
      sdk.on("error", (code, message) => live() && emit("problem", { text: ERRORS[code] ?? message }));
      // The SDK can also give up without an error event, for example when it cannot confirm the key.
      sdk.on("processingStatus", (s) => {
        if (s === 3) ran = true;
        if (s === 1 && started && live()) emit("problem", { text: ran ? "The measurement stopped." : "The measurement could not start. Check the API key and the internet connection." });
      });
      // Preview only: a small copy of the newest frame stays in memory and is replaced about ten times a second.
      sdk.on("videoOutput", (buf, w, h, stride, fmt) => {
        const now = Date.now(); if (!live() || now - copied < 100) return;
        const px = { [PixelFormat.kRGB]: [3, 0, 2], [PixelFormat.kBGR]: [3, 2, 0], [PixelFormat.kRGBA]: [4, 0, 2], [PixelFormat.kBGRA]: [4, 2, 0] }[fmt];
        if (!px) return; copied = now;
        const step = Math.max(1, Math.ceil(w / 400)), W = Math.floor(w / step), H = Math.floor(h / step), out = Buffer.alloc(W * H * 4);
        for (let y = 0, o = 0; y < H; y++) for (let x = 0; x < W; x++, o += 4) { const i = y * step * stride + x * step * px[0]; out[o] = buf[i + px[1]]; out[o + 1] = buf[i + 1]; out[o + 2] = buf[i + px[2]]; out[o + 3] = 255; }
        latest = { W, H, out };
      });
      try { sdk.useCamera(CameraSelection.default, { width: 1280, height: 720 }); sdk.start(); started = true; }
      catch (e) { await stop(); throw new Error(ERRORS[e.code] ?? e.message); }
    },
    frame: () => latest,
  };
}
