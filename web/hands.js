/**
 * Phone & Desktop Action Builder: deep links for iPhone + rule matching + vCard contact storage.
 */

export const ADD_HELPER = "https://www.icloud.com/shortcuts/61bc6aeb14944aa4bce7edc713854cd7";

export const phone = (sentence, label) => ({
  url: "shortcuts://run-shortcut?name=input&input=text&text=" + encodeURIComponent(sentence),
  label,
  helper: true,
});

const two = (n) => String(n).padStart(2, "0");

export function dateOf(time, now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + time.dayOffset, time.hour, time.minute);
}

export function cleanPhone(raw) {
  const n = String(raw).split(/[;,xX#]/)[0].replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
  return /^\+?\d{3,15}$/.test(n) ? n : null;
}

export function waNumber(phoneNum) {
  const n = phoneNum.replace(/^\+|^00/, "").replace(/\D/g, "");
  if (phoneNum[0] === "+") return n;
  return /^0?[6-9]\d{9}$/.test(n) ? "91" + n.slice(-10) : n;
}

export function linkFor(d, now = new Date()) {
  if (d.do === "open") return { url: d.app.url, label: "Open " + d.app.title };
  if (d.do === "play") {
    const q = encodeURIComponent(d.query);
    if (d.site === "spotify") return { url: "spotify:search:" + q, label: "Play on Spotify" };
    if (d.site === "music") return { url: "music://music.apple.com/in/search?term=" + q, label: "Play on Apple Music" };
    return { url: "youtube://www.youtube.com/results?search_query=" + q, label: "Play on YouTube" };
  }
  if (d.do === "message") {
    const text = encodeURIComponent((d.text || "").replace(/[\ud800-\udbff]$/, ""));
    const to = d.person?.phone;
    if (d.via === "sms") return { url: `sms:${to || ""}&body=${text}`, label: to ? "Message " + d.person.name : "Choose the person" };
    return {
      url: "whatsapp://send?" + [to && "phone=" + waNumber(to), text && "text=" + text].filter(Boolean).join("&"),
      label: to ? "WhatsApp " + d.person.name : "Choose the person in WhatsApp",
    };
  }
  if (d.do === "call") return { url: "tel:" + d.person.phone, label: "Call " + d.person.name };
  if (d.do === "phone") return phone(d.sentence, d.label);
  if (d.do === "torch") return phone(d.on ? "torch on" : "torch off", d.on ? "Torch on" : "Torch off");
  if (!d.time) return { error: "I can't do that one." };
  const when = dateOf(d.time, now);
  if (when <= now) return { error: "That time has already passed." };
  if (d.do === "alarm") {
    if (when - now > 864e5) return { error: "iPhone alarms can only be set for the next 24 hours." };
    return phone(`alarm at ${two(when.getHours())}:${two(when.getMinutes())}`, "Set the alarm");
  }
  const at = `${when.getFullYear()}-${two(when.getMonth() + 1)}-${two(when.getDate())} ${two(when.getHours())}:${two(when.getMinutes())}`;
  return phone(`remind me at ${at} to ${d.text}`, "Add the reminder");
}

const APP_LINK = /^[a-z][a-z0-9+.-]*:\/\//i;
const UNSAFE = /^(javascript|data|file|blob|vbscript):/i;

export function byRules(sentence, data, now = new Date()) {
  const rule = data?.rules?.find((r) => new RegExp(r.p, "i").test(sentence));
  if (!rule) return null;
  const fill = (t) => sentence.replace(new RegExp(rule.p, "i"), t);
  const say = (text) => ({ do: "chat", done: true, say: text });
  const send = { do: "phone", ruleDo: rule.do, a: fill(rule.a || ""), b: fill(rule.b || ""), sentence, label: sentence[0].toUpperCase() + sentence.slice(1) };

  if (["update", "call", "message"].includes(rule.do)) return null;
  if (rule.do === "say") return say(fill(rule.s));
  if (rule.do === "clock") {
    const formatted = /h/.test(rule.a)
      ? now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
      : now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
    return say(fill(rule.s).replace("{v}", formatted));
  }
  if (rule.do === "app") {
    const key = fill(rule.a).toLowerCase().replace(/[^a-z0-9]+/g, "");
    const app = Object.hasOwn(data.apps || {}, key) && data.apps[key];
    if (!app) return null;
    return APP_LINK.test(app) && !UNSAFE.test(app)
      ? { do: "open", app: { url: app, title: fill(rule.a) }, say: "Opening " + fill(rule.a) + "." }
      : send;
  }
  return send;
}

export function readVcf(text) {
  const people = [];
  const unquote = (line) => {
    const at = line.indexOf(":");
    const value = line.slice(at + 1);
    if (!/QUOTED-PRINTABLE/i.test(line.slice(0, at))) return value;
    try {
      return decodeURIComponent(value.replace(/%/g, "%25").replace(/=([0-9A-F]{2})/gi, "%$1"));
    } catch {
      return value;
    }
  };
  for (const card of text.replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split(/BEGIN:VCARD/i).slice(1)) {
    const lines = card.split("\n");
    const find = (key) => lines.filter((l) => new RegExp(`^(item\\d+\\.)?${key}[;:]`, "i").test(l));
    const name = unquote(find("FN")[0] || ":").replace(/\\([,;\\])/g, "$1").trim().slice(0, 80);
    const tel = find("TEL");
    const best = tel.find((l) => /cell|mobile|iphone/i.test(l)) || tel[0];
    const phoneNum = best && cleanPhone(unquote(best).replace(/^tel:/i, ""));
    if (name && phoneNum) people.push({ name, phone: phoneNum });
  }
  return people;
}

const KEY = "prasamsa_people";

export function getPeople() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]").filter((p) => typeof p.name === "string" && cleanPhone(p.phone));
  } catch {
    return [];
  }
}

export function addPeople(more) {
  const all = getPeople();
  for (const p of more) {
    if (!all.some((q) => q.name === p.name && q.phone === p.phone)) all.push(p);
  }
  all.sort((a, b) => a.name.localeCompare(b.name));
  localStorage.setItem(KEY, JSON.stringify(all.slice(0, 5000)));
  return all;
}

export function removePerson(p) {
  localStorage.setItem(KEY, JSON.stringify(getPeople().filter((q) => q.name !== p.name || q.phone !== p.phone)));
}

// Android phones and laptops: the same sentences, through links a normal browser can open.
const WEB = {
  youtube: "https://www.youtube.com/",
  youtubemusic: "https://music.youtube.com/",
  music: "https://music.youtube.com/",
  instagram: "https://www.instagram.com/",
  telegram: "https://web.telegram.org/",
  facebook: "https://www.facebook.com/",
  messenger: "https://www.messenger.com/",
  snapchat: "https://www.snapchat.com/",
  x: "https://x.com/",
  linkedin: "https://www.linkedin.com/",
  gmail: "https://mail.google.com/",
  mail: "https://mail.google.com/",
  googlemaps: "https://www.google.com/maps",
  maps: "https://www.google.com/maps",
  google: "https://www.google.com/",
  chrome: "https://www.google.com/",
  safari: "https://www.google.com/",
  googlephotos: "https://photos.google.com/",
  photos: "https://photos.google.com/",
  googlepay: "https://pay.google.com/",
  gpay: "https://pay.google.com/",
  spotify: "https://open.spotify.com/",
  netflix: "https://www.netflix.com/",
  jiohotstar: "https://www.hotstar.com/",
  amazon: "https://www.amazon.in/",
  flipkart: "https://www.flipkart.com/",
  phonepe: "https://www.phonepe.com/",
  paytm: "https://paytm.com/",
  swiggy: "https://www.swiggy.com/",
  zomato: "https://www.zomato.com/",
  uber: "https://m.uber.com/",
  ola: "https://www.olacabs.com/",
  myjio: "https://www.jio.com/",
  chatgpt: "https://chatgpt.com/",
  claude: "https://claude.ai/",
  github: "https://github.com/",
  calendar: "https://calendar.google.com/",
  appstore: "https://play.google.com/store",
  weather: "https://www.google.com/search?q=weather",
  phone: "tel:",
  messages: "sms:",
};
const PAGE = { clock: 1, notes: 1, reminders: 1 };
const isAndroid = () => /Android/.test(globalThis.navigator?.userAgent || "");
const search = (q) => "https://www.google.com/search?q=" + encodeURIComponent(q);

function openWeb(name) {
  const key = String(name).toLowerCase().replace(/[^a-z]/g, "");
  if (PAGE[key]) return { board: true, say: `Here are your ${key === "clock" ? "alarms and timers" : key}.` };
  if (key === "whatsapp") return { url: isAndroid() ? "whatsapp://send" : "https://web.whatsapp.com/", label: "Open WhatsApp" };
  if (WEB[key]) return { url: WEB[key], label: "Open " + name };
  return { error: `A web page can't open ${name} on this device.` };
}

const NOT_HERE = {
  torch: "the torch", wifi: "Wi-Fi", bluetooth: "Bluetooth", airplane: "airplane mode", data: "mobile data",
  lowpower: "battery saver", volume: "the volume", brightness: "the brightness", pause: "music in other apps",
};

export function webLink(d, now = new Date()) {
  if (d.do === "open" && /^https:\/\/www\.google\.com\/maps\/dir\//.test(d.app.url || "")) return { url: d.app.url, label: "Open " + d.app.title };
  if (d.do === "open") return openWeb(d.app.title);
  if (d.do === "play") {
    const q = encodeURIComponent(d.query);
    const url =
      d.site === "spotify" ? "https://open.spotify.com/search/" + q
      : d.site === "music" ? "https://music.apple.com/in/search?term=" + q
      : "https://www.youtube.com/results?search_query=" + q;
    return { url, label: "Play " + d.query };
  }
  if (d.do === "message") {
    const text = encodeURIComponent((d.text || "").replace(/[\ud800-\udbff]$/, ""));
    const to = d.person?.phone;
    if (d.via === "sms") return { url: `sms:${to || ""}?body=${text}`, label: "Open Messages" };
    return { url: `https://wa.me/${to ? waNumber(to) : ""}?text=${text}`, label: "Open WhatsApp" };
  }
  if (d.do === "call") return { url: "tel:" + d.person.phone, label: "Call " + d.person.name };
  if (d.do === "torch") return { error: `A web page can't control ${NOT_HERE.torch} on this device.` };
  if (d.do === "alarm" || d.do === "reminder") {
    if (!d.time) return d.do === "reminder" && d.text ? { saved: true, say: `Saved: ${d.text}.` } : { error: "What time?" };
    const when = dateOf(d.time, now);
    if (when <= now) return { error: "That time has already passed." };
    if (d.do === "alarm" && when - now > 864e5) return { error: "I can set an alarm only for the next 24 hours." };
    const at = when.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    const day = when.toDateString() === now.toDateString() ? "" : when - now < 1728e5 ? " tomorrow" : " on " + when.toLocaleDateString("en-US", { month: "long", day: "numeric" });
    const what = d.do === "alarm" ? `Alarm set for ${at}` : `I'll remind you at ${at}${day} to ${d.text}`;
    return { saved: true, say: `${what}. Keep Prasamsa open so it can ring.` };
  }
  if (d.do === "phone") {
    const rule = d.ruleDo || "";
    if (rule === "app") return openWeb(d.a);
    if (rule === "search") return { url: search(d.a), label: "Search " + d.a };
    if (rule === "play") return { url: WEB.youtubemusic, label: "Open YouTube Music" };
    if (rule === "note" && d.a) return { saved: true, say: `Noted: ${d.a}.` };
    if (rule === "setup") return { saved: true, say: "Nothing to set up here. Tap the orb and speak." };
    if (rule === "clock") return { saved: true, say: `It's ${now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}.` };
    const thing = NOT_HERE[rule.split("-")[0]];
    if (thing) return { error: `A web page can't control ${thing} on this device.` };
  }
  return { error: "I can't do that one on this device." };
}
