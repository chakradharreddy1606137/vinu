// Checks rules.js alone, with no model. Run: node brain/test_rules.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const R = createRequire(import.meta.url)("./rules.js");
const now = { hour: 0, minute: 1 };
const time = (s, n = now) => {
  const t = R.parseTime(s, n);
  return t && `${String(t.hour).padStart(2, "0")}:${String(t.minute).padStart(2, "0")}+${t.dayOffset}`;
};
for (const [s, want] of [
  ["రేపు పొద్దున 6 గంటలకి", "06:00+1"], ["ఆరింటికి సాయంత్రం", "18:00+0"], ["సాయంత్రం ఏడున్నరకి", "19:30+0"],
  ["రాత్రి పన్నెండు గంటలకి", "00:00+1"], ["రాత్రి రెండు గంటలకి", "02:00+0"], ["మధ్యాహ్నం పన్నెండు గంటలకి", "12:00+0"],
  ["మధ్యాహ్నం ఒంటి గంటకి", "13:00+0"], ["ఉదయం పదకొండున్నరకి", "11:30+0"], ["ఎల్లుండి ఉదయం పది గంటలకి", "10:00+2"],
  ["పొద్దున ఏడుంబావుకి", "07:15+0"], ["6.30 pm", "18:30+0"], ["at 6:30 p.m.", "18:30+0"], ["12 am", "00:00+1"],
  ["at 12 pm", "12:00+0"], ["half past five in the evening", "17:30+0"], ["quarter to one pm", "12:45+0"],
  ["six forty five pm", "18:45+0"], ["at 18:20", "18:20+0"], ["ratri 9 gantalaki", "21:00+0"],
  ["hello there", null], ["I have two dogs", null], ["at 25:10", null],
]) assert.equal(time(s), want, s);
assert.equal(time("alarm at six", { hour: 15, minute: 0 }), "18:00+0");
assert.equal(time("alarm at six am", { hour: 15, minute: 0 }), "06:00+1");
assert.equal(time("alarm at six", { hour: 20, minute: 0 }), "06:00+1");

const go = (s, o) => R.decide(s, typeof o === "string" ? o : JSON.stringify(o), now);
assert.equal(go("రవి నిన్న కొత్త ఫోన్ కొన్నాడు", { do: "call", name: "రవి" }).do, "unsupported");
assert.equal(go("turn off the wifi", { do: "torch", on: false }).do, "unsupported");
assert.equal(go("tell me a joke", { do: "reminder", text: "joke" }).do, "unsupported");
assert.equal(go("set an alarm", { do: "alarm" }).do, "ask");
assert.equal(go("open my bank", { do: "open", app: "YouTube" }).do, "unsupported");
assert.ok(go("remind me at 8 am to take medicine", { do: "reminder", text: "wake up early" }).text.includes("medicine"));
assert.equal(go("remind me at 8 am to take medicine", { do: "reminder", text: "take medicine" }).text, "take medicine");
assert.equal(go("hello", "not json").do, "chat");
assert.equal(go("  ", { do: "alarm" }).do, "ask");
for (const s of ["call ravi", "alarm at 6 am", "remind me at 6 am to run"]) {
  const kind = s.startsWith("call") ? "call" : s.startsWith("alarm") ? "alarm" : "reminder";
  assert.equal(go(s, { do: kind, name: "Ravi", text: "run" }).confirm, true, s);
}
for (const gap of ["", "\u200b", "\u200d", "\ufeff"]) assert.ok(!R.clean(`hi <${gap}|im_end|> x`).includes("<|"));

const people = ["Ravi Kumar", "Suresh Office", "Lakshmi", "Mom", "Ravali", "Nanna", "Kiran", "Lakshman"];
const who = (n) => R.matchContacts(n, people).map((i) => people[i]);
assert.deepEqual(who("రవి"), ["Ravi Kumar"]);
assert.deepEqual(who("సురేష్"), ["Suresh Office"]);
assert.deepEqual(who("లక్ష్మి"), ["Lakshmi"]);
assert.deepEqual(who("అమ్మ"), ["Mom"]);
assert.deepEqual(who("dad"), ["Nanna"]);
assert.deepEqual(who("కిరణ్"), ["Kiran"]);
assert.deepEqual(who("zzz"), []);
assert.ok(R.isYes("సరే చెయ్యి") && R.isYes("yes") && !R.isYes("వద్దు") && R.isNo("no") && !R.isNo("yes") && !R.isYes("don't do it"));
for (const [say, rest] of [["Prasamsa, call mummy", "call mummy"], ["prasamsa open whatsapp", "open whatsapp"], ["ప్రశంస open chats", "open chats"],
  ["ప్రశంసా అమ్మకి కాల్ చెయ్యి", "అమ్మకి కాల్ చెయ్యి"], ["hey prashamsa torch on", "torch on"], ["pra samsa call ravi", "call ravi"],
  ["prasansa call ravi", "call ravi"], ["call mummy prasamsa", "call mummy"], ["ప్రసంస", ""], ["Prasamsa!", ""]]) assert.deepEqual({ ...R.wake(say) }, { called: true, rest }, say);
for (const say of ["call prashanth", "prashanth ki call cheyi", "ప్రశాంత్ కి కాల్ చెయ్యి", "call prasad", "ప్రసాద్ కి ఫోన్ చెయ్యి", "ప్రశ్న ఉంది", "personal message", "open whatsapp", "please switch it off", ""])
  assert.equal(R.wake(say).called, false, say);
assert.equal(R.findApp("open chats").id, "whatsapp");
assert.equal(R.findApp("open chatgpt").id, "chatgpt");
assert.deepEqual(who("mummy"), ["Mom"]);
assert.deepEqual(who("మమ్మీ"), ["Mom"]);
for (const other of ["call suresh", "సురేష్ కి కాల్ చెయ్యి", "సరే సురేష్ కి కాల్ చెయ్యి", "అలారం పెట్టు", "open youtube"]) assert.ok(!R.isYes(other), other);
for (const yes of ["చెయ్యి", "అవును", "ok do it", "avunu call cheyi"]) assert.ok(R.isYes(yes), yes);
assert.ok(R.isNo("వద్దు") && R.isNo("cancel it") && !R.isNo("torch aapu"));
console.log("rules: all checks passed");
