import { createApp } from "./app.mjs";
import { appendFileSync } from "node:fs";
import { demoSource, cameraSource, recorded } from "./source.mjs";

const demo = process.argv.includes("--demo"), port = Number(process.env.PORT) || 8130;
if (!demo) { try { process.loadEnvFile(new URL(".env", import.meta.url)); } catch {} }
const key = process.env.PRESAGE_API_KEY?.trim();
if (!demo && !key) { console.error("No API key. Copy .env.example to .env and put your key there, or run: npm run demo"); process.exit(1); }

let source = demo ? demoSource() : await cameraSource(key);
const record = process.argv.includes("--record");
if (record) {
  const file = `measurements-${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}.jsonl`;
  source = recorded(source, (line) => appendFileSync(file, line)); console.log(`Recording numbers to ${file}`);
}
const app = createApp(source, { demo, record });
app.server.on("error", (e) => { console.error(e.code === "EADDRINUSE" ? `Port ${port} is busy. Stop the other copy with Ctrl+C first.` : e.message); process.exit(1); });
app.server.listen(port, "127.0.0.1", () => console.log(`Open http://127.0.0.1:${port}  ${demo ? "(simulated signal)" : "(camera)"}`));
process.on("SIGINT", async () => { try { await app.close(); } finally { process.exit(0); } });
