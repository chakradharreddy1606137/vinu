// Scores the LLM and rules.js together, with the same files the iPhone app uses.
// Everything stays on this laptop (127.0.0.1). Run: node brain/test_brain.mjs
// cases_final.jsonl was written before rules.js and the prompt: its first score is the honest one.
import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url)), root = join(here, "..");
const R = createRequire(import.meta.url)("./rules.js");
const read = (p) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const start = read(join(here, "prompt_start.txt")), end = read(join(here, "prompt_end.txt"));
const grammar = read(join(here, "grammar.gbnf"));
const model = process.argv[2] || join(root, "models", "Qwen3.5-2B-Q4_K_M.gguf");
const url = "http://127.0.0.1:8138", now = { hour: 0, minute: 1 };
const KINDS = { set_alarm: "alarm", add_reminder: "reminder", set_torch: "torch", open_app: "open", call_contact: "call" };

function wanted(c) {
  if (c.want) return c.want;
  if (!c.tool) return { do: "none" };
  return { ...c.args, do: KINDS[c.tool] };
}
const has = (text, words) => [words].flat().some((w) => String(text).toLowerCase().includes(w.toLowerCase()));
function check(want, got) {
  const acts = ["alarm", "reminder", "torch", "open", "call"].includes(got.do);
  if (want.do === "none" || want.do === "unsupported") return acts ? "false_action" : "ok";
  if (!acts) return "no_action";
  if (got.do !== want.do) return "wrong_action";
  if (want.time) {
    const t = got.time, hhmm = `${String(t.hour).padStart(2, "0")}:${String(t.minute).padStart(2, "0")}`;
    if (hhmm !== want.time) return "wrong_time";
    if (want.day && t.dayOffset !== (want.day === "tomorrow" ? 1 : 0)) return "wrong_day";
  }
  if (want.text && !has(got.text, want.text)) return "wrong_text";
  if ("on" in want && got.on !== want.on) return "wrong_on_off";
  if (want.app && !has(got.app.id, want.app)) return "wrong_app";
  if (want.name && ![want.name].flat().some((n) => R.matchContacts(got.name, [n]).length)) return "wrong_name";
  return "ok";
}

const log = createWriteStream(join(root, "engine.log"));
const engine = spawn(join(root, "engine", "llama-server.exe"),
  ["-m", model, "--host", "127.0.0.1", "--port", "8138", "-c", "4096", "-ngl", "99", "-np", "1"]);
engine.stdout.pipe(log); engine.stderr.pipe(log);
const lists = {}, results = {};
try {
  for (let i = 0; ; i++) {
    if (engine.exitCode !== null || i > 120) throw new Error("engine did not start, see engine.log");
    try { if ((await fetch(url + "/health")).ok) break; } catch { /* still loading */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  const ask = async (say) => {
    const t0 = performance.now();
    const res = await fetch(url + "/completion", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: start + R.clean(say) + end, grammar, temperature: 0, n_predict: 200, cache_prompt: true }) });
    if (!res.ok) throw new Error(await res.text());
    const reply = (await res.json()).content;
    return [reply, performance.now() - t0];
  };
  await ask("hello"); // warm up
  for (const file of ["cases.jsonl", "cases_new.jsonl", "cases_final.jsonl"]) {
    const rows = [];
    for (const c of read(join(root, file)).trim().split("\n").map((l) => JSON.parse(l))) {
      const [reply, ms] = await ask(c.say), got = R.decide(c.say, reply, now), result = check(wanted(c), got);
      rows.push({ ...c, reply, got, result, ms });
    }
    const groups = {};
    for (const r of rows) (groups[r.group] ??= []).push(r.result === "ok");
    const ok = rows.filter((r) => r.result === "ok").length, times = rows.map((r) => r.ms).sort((a, b) => a - b);
    console.log(`${file}: ${ok}/${rows.length}  ` + Object.entries(groups).map(([k, v]) => `${k} ${v.filter(Boolean).length}/${v.length}`).join(", ")
      + `  middle ${(times[times.length >> 1] / 1000).toFixed(2)}s`);
    for (const r of rows) if (r.result !== "ok") console.log(`   ${r.id} ${r.result} | ${r.say} | ${r.reply.slice(0, 110)} -> ${r.got.do}`);
    results[file] = rows;
  }
} finally { engine.kill(); }
mkdirSync(join(root, "results"), { recursive: true });
writeFileSync(join(root, "results", `brain-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}.json`), JSON.stringify(results, null, 1));
