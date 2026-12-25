import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Detector } from "../web/detector.js";
import { byRules, cleanPhone, linkFor, readVcf, waNumber } from "../web/hands.js";

const tone = (seconds, amp) =>
  Float32Array.from({ length: seconds * 16000 }, (_, i) => (amp * Math.sin(i * 0.13) * (1 + Math.sin(i * 0.0021))) / 2);

const feedAll = (det, ...chunks) =>
  chunks.flatMap((c) => {
    const events = [];
    for (let i = 0; i < c.length; i += 700) events.push(...det.feed(c.slice(i, i + 700)));
    return events;
  });

test("Detector separates speech from silence, fan noise, and brief clicks", () => {
  const det = new Detector();
  const events = feedAll(det, tone(1, 0.001), tone(1, 0.2), tone(1, 0.001));
  assert.deepEqual(events.map((e) => e.type), ["started", "ended"]);

  assert.equal(feedAll(new Detector(), tone(3, 0.001)).length, 0);
  assert.equal(feedAll(new Detector(), tone(1, 0.001), tone(0.05, 0.2), tone(1, 0.001)).length, 0);

  const talking = new Detector();
  talking.appIsTalking = true;
  assert.equal(feedAll(talking, tone(1, 0.001), tone(0.1, 0.2), tone(1, 0.001)).length, 0);
  assert.equal(feedAll(talking, tone(1, 0.001), tone(0.3, 0.2), tone(1, 0.001)).length, 2);
});

test("linkFor builds safe iPhone deep links and rejects past or out-of-range alarms", () => {
  const now = new Date(2026, 11, 25, 22, 0);
  assert.equal(
    linkFor({ do: "alarm", time: { hour: 6, minute: 5, dayOffset: 1 } }, now).url,
    "shortcuts://run-shortcut?name=input&input=text&text=alarm%20at%2006%3A05"
  );
  assert.match(linkFor({ do: "alarm", time: { hour: 6, minute: 0, dayOffset: 2 } }, now).error, /24 hours/);
  assert.match(linkFor({ do: "alarm", time: { hour: 6, minute: 0, dayOffset: 0 } }, now).error, /passed/);

  assert.equal(linkFor({ do: "call", person: { name: "Mom", phone: "+919876543210" } }).url, "tel:+919876543210");
  assert.equal(
    linkFor({ do: "message", person: { name: "Mom", phone: "09876543210" }, text: "50% off & more", via: "whatsapp" }).url,
    "whatsapp://send?phone=919876543210&text=50%25%20off%20%26%20more"
  );
  assert.equal(
    linkFor({ do: "play", site: "spotify", query: "telugu hits" }).url,
    "spotify:search:telugu%20hits"
  );
});

test("phone sanitization, waNumber, and vCard parsing", () => {
  assert.equal(cleanPhone("+91 98765-43210"), "+919876543210");
  assert.equal(cleanPhone("javascript:alert(1)"), null);
  assert.equal(waNumber("9876543210"), "919876543210");
  assert.equal(waNumber("+14155550123"), "14155550123");

  const vcf =
    "BEGIN:VCARD\r\nFN:Mom\\, home\r\nTEL;type=CELL:+91 98765 43210\r\nEND:VCARD\r\n" +
    "BEGIN:VCARD\r\nFN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=E0=B0=85=E0=B0=AE=E0=B1=8D=E0=B0=AE\r\nTEL:99999 88888\r\nEND:VCARD";
  assert.deepEqual(readVcf(vcf), [
    { name: "Mom, home", phone: "+919876543210" },
    { name: "అమ్మ", phone: "9999988888" },
  ]);
});

test("byRules matches shared prasamsa.txt rules safely", () => {
  const rules = JSON.parse(readFileSync(new URL("../web/prasamsa.txt", import.meta.url), "utf8"));
  const now = new Date(2026, 11, 25, 22, 0);

  assert.equal(byRules("what time is it", rules, now).say.replace(/\s/g, " "), "It is 10:00 PM.");
  assert.equal(byRules("volume 50", rules, now).ruleDo, "volume");
  assert.equal(byRules("battery entha", rules, now).ruleDo, "battery");

  rules.apps.bad = "javascript://alert(1)";
  assert.equal(byRules("open bad", rules, now).do, "phone");
});
