// Tests the web app's parts that need no phone. Run: node web/test.mjs
import assert from "node:assert/strict";
import { Detector } from "./detector.js";
import { readFileSync } from "node:fs";
import { byRules, cleanPhone, linkFor, readVcf } from "./hands.js";

const noise = (seconds, loud) => Float32Array.from({ length: seconds * 16000 }, (_, i) => loud * Math.sin(i * 0.13) * (1 + Math.sin(i * 0.0021)) / 2);
const run = (d, ...parts) => parts.flatMap((p) => { const out = []; for (let i = 0; i < p.length; i += 700) out.push(...d.feed(p.slice(i, i + 700))); return out; });

let events = run(new Detector(), noise(1, 0.001), noise(1, 0.2), noise(1, 0.001));
assert.deepEqual(events.map((e) => e.type), ["started", "ended"]);
const seconds = events[1].speech.length / 16000;
assert.ok(seconds > 1.8 && seconds < 2.4, "0.4 s before + 1 s of talk + 0.7 s of quiet, got " + seconds);
assert.equal(run(new Detector(), noise(3, 0.001)).length, 0, "a quiet room starts nothing");
assert.equal(run(new Detector(), noise(1, 0.001), noise(0.06, 0.2), noise(1, 0.001)).length, 0, "a click starts nothing");
assert.ok(run(new Detector(), noise(0.5, 0.001), noise(16, 0.2)).find((e) => e.type === "ended").speech.length <= 15.5 * 16000, "never longer than 15 s");
const talking = new Detector(); talking.appIsTalking = true;
assert.equal(run(talking, noise(1, 0.001), noise(0.1, 0.2), noise(1, 0.001)).length, 0, "a click does not interrupt the app");
const cut = new Detector(); cut.appIsTalking = true;
assert.equal(run(cut, noise(1, 0.001), noise(0.3, 0.2), noise(1, 0.001)).length, 2, "a short word such as stop is heard over the app");

// Speech that begins softly must not be learned as background noise.
const word = Float32Array.from({ length: 24000 }, (_, i) => 0.2 * Math.min(1, i / 6400) * Math.sin(i * 0.13));
for (const talks of [false, true]) {
  const d = new Detector(); d.appIsTalking = talks;
  assert.deepEqual(run(d, noise(1, 0.001), word, noise(1, 0.001)).map((e) => e.type), ["started", "ended"], "soft start, app talking: " + talks);
}
// A fan is switched on: after one wrong start it is learned as noise, and speech over it is still heard.
const fan = Float32Array.from({ length: 16000 * 40 }, (_, i) => 0.03 * Math.sin(i * 0.4)), room = new Detector();
assert.ok(run(room, noise(1, 0.001), fan).filter((e) => e.type === "started").length <= 1, "a fan is learned");
assert.deepEqual(run(room, Float32Array.from(word, (x, i) => x * 1.5 + fan[i]), fan.slice(0, 32000)).map((e) => e.type), ["started", "ended"], "speech over a fan");

const now = new Date(2026, 11, 25, 22, 0);
const t = (hour, minute, dayOffset) => ({ hour, minute, dayOffset });
assert.equal(linkFor({ do: "alarm", time: t(6, 5, 1) }, now).url, "shortcuts://run-shortcut?name=input&input=text&text=alarm%20at%2006%3A05");
assert.match(linkFor({ do: "alarm", time: t(6, 0, 2) }, now).error, /24 hours/);
assert.match(linkFor({ do: "alarm", time: t(6, 0, 0) }, now).error, /passed/);
const reminder = new URL(linkFor({ do: "reminder", text: "buy milk & \"bread\"", time: t(18, 0, 7) }, now).url);
assert.equal(reminder.searchParams.get("text"), "remind me at 2027-01-01 18:00 to buy milk & \"bread\"");
assert.equal(linkFor({ do: "torch", on: false }).url, "shortcuts://run-shortcut?name=input&input=text&text=torch%20off");
assert.equal(linkFor({ do: "play", site: "youtube", query: "పాట & x" }).url, "youtube://www.youtube.com/results?search_query=" + encodeURIComponent("పాట & x"));
assert.equal(linkFor({ do: "call", person: { name: "Mom", phone: "+919876543210" } }).url, "tel:+919876543210");
assert.ok(linkFor({ do: "chat" }).error);
const note = (person, text, via = "whatsapp") => linkFor({ do: "message", person, text, via }).url;
assert.equal(note({ name: "Mom", phone: "+919876543210" }, "50% off & more? #1"), "whatsapp://send?phone=919876543210&text=50%25%20off%20%26%20more%3F%20%231");
assert.equal(note({ name: "Ravi", phone: "09876543210" }, "లేట్"), "whatsapp://send?phone=919876543210&text=" + encodeURIComponent("లేట్"));
assert.equal(note({ name: "Ravi", phone: "9876543210" }, ""), "whatsapp://send?phone=919876543210");
assert.equal(note(undefined, "hi"), "whatsapp://send?text=hi");
assert.equal(note({ name: "Sam", phone: "+14155550123" }, "hi"), "whatsapp://send?phone=14155550123&text=hi");
assert.equal(note({ name: "Mom", phone: "+919876543210" }, "a&b", "sms"), "sms:+919876543210&body=a%26b");

assert.equal(cleanPhone("+91 98765-43210"), "+919876543210");
assert.equal(cleanPhone("98765 43210;ext=12"), "9876543210");
assert.equal(cleanPhone("javascript:alert(1)"), null);
assert.equal(cleanPhone("12"), null);
assert.deepEqual(readVcf("BEGIN:VCARD\r\nVERSION:3.0\r\nN:Reddy;Mom;;;\r\nFN:Mom\\, home\r\nTEL;type=HOME:040 1234567\r\nTEL;type=CELL;type=VOICE:+91 98765 43210\r\nEND:VCARD\r\nBEGIN:VCARD\r\nFN:No Number\r\nEND:VCARD\r\nBEGIN:VCARD\r\nFN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=E0=B0=85=E0=B0=AE=E0=B1=8D=E0=B0=AE\r\nitem1.TEL:99999 88888\r\nEND:VCARD"),
  [{ name: "Mom, home", phone: "+919876543210" }, { name: "అమ్మ", phone: "9999988888" }]);

const rules = JSON.parse(readFileSync(new URL("./prasamsa.txt", import.meta.url), "utf8")), by = (s) => byRules(s, rules, now);
for (const s of ["battery", "volume 50", "mute", "wifi off", "set a timer for 5 minutes", "note that the key is under the mat", "call ravi on whatsapp", "open chat with ravi", "open calculator", "pause the music"])
  assert.deepEqual(by(s), { do: "phone", sentence: s, label: s[0].toUpperCase() + s.slice(1) }, s);
assert.equal(by("what time is it").say.replace(/\s/g, " "), "It is 10:00 PM.");
assert.equal(by("what is the date").say.replace(",", ""), "Today is Friday 25 December.");
assert.equal(by("what are you doing").say, "Just waiting for you. Tell me what you need.");
for (const s of ["call ravi", "message ravi hello", "open foobar", "open constructor", "who won the match", "update yourself"]) assert.equal(by(s), null, s);
rules.apps.truecaller = "truecaller://"; rules.apps.bad = "javascript://x";
assert.equal(by("open truecaller").app.url, "truecaller://");
assert.equal(by("open bad").do, "phone", "never a script link");
assert.equal(byRules("battery", null), null, "rules not loaded yet");
console.log("web parts: all checks passed");
