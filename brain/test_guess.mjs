// How far the rules get with no LLM at all. Run: node brain/test_guess.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { check, wanted } from "./score.mjs";
const R = createRequire(import.meta.url)("./rules.js");
let wrong = 0;
for (const file of ["cases.jsonl", "cases_new.jsonl", "cases_final.jsonl"]) {
  const count = { ok: 0, "needs LLM": 0, wrong: 0 }, notes = [];
  for (const c of readFileSync(new URL("../" + file, import.meta.url), "utf8").trim().split("\n").map((l) => JSON.parse(l))) {
    const g = R.guess(c.say), result = g ? check(R, wanted(c), R.decide(c.say, g, { hour: 0, minute: 1 })) : null;
    if (!g) { count["needs LLM"]++; if (wanted(c).do !== "none") notes.push(`   LLM   ${c.say}`); }
    else if (result === "ok") count.ok++;
    else { count.wrong++; wrong++; notes.push(`   ${result} ${c.say} -> ${g}`); }
  }
  console.log(file, JSON.stringify(count)); notes.forEach((n) => console.log(n));
}
process.exit(wrong ? 1 : 0);
