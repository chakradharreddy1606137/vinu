import * as R from "./nlu.js";
import { Ears } from "./ears.js";
import { Mouth } from "./mouth.js";
import { OFFLINE_MODEL, OfflineBrain } from "./offline-brain.js";
import { ADD_HELPER, addPeople, byRules, cleanPhone, dateOf, getPeople, linkFor, phone, readVcf, removePerson, webLink } from "./hands.js";

const $ = (id) => document.getElementById(id);
const ears = new Ears();
const mouth = new Mouth();
const offlineBrain = new OfflineBrain();
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
const makeLink = isIOS ? linkFor : webLink;

let rulesData = null;
let state = { notes: [], reminders: [], alarms: [], timers: [] };
let chatHistory = [];
let waiting = null;
let unfinished = null;
let busy = false;
let talking = false;
let aiHealth = { ollama: false, omniroute: false, model: "local" };

const setting = (k, v) => (v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v));
const englishOnly = () => setting("speak") !== "same";
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const btn = (text, onclick, cls = "") => el("button", { textContent: text, onclick, className: cls, type: "button" });

function setStatus(text, mode) {
  $("status").textContent = text;
  if (mode) document.body.dataset.mode = mode;
}

function addLine(text, mine = false) {
  $("hints").hidden = true;
  const li = el("li", { className: mine ? "mine" : "", textContent: text });
  $("lines").append(li);
  while ($("lines").children.length > 60) $("lines").firstChild.remove();
  li.scrollIntoView({ block: "end", behavior: "smooth" });
  return li;
}

function reply(text) {
  addLine(text);
  mouth.say(text);
}

function setCard(...nodes) {
  $("card").replaceChildren(...nodes);
  $("card").hidden = !nodes.length;
}

function chime() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.46);
  } catch {}
}

const LOCAL_STATE_KEY = "prasamsa_local_state";

function mutateLocalState(method, body, query) {
  try {
    const saved = JSON.parse(localStorage.getItem(LOCAL_STATE_KEY) || "null");
    if (saved && typeof saved === "object") state = { ...state, ...saved };
  } catch {}
  if (method === "POST" && body) {
    if (body.type === "note" && body.text) {
      state.notes = [{ id: Date.now(), text: String(body.text).slice(0, 400), createdAt: new Date().toISOString() }, ...(state.notes || [])].slice(0, 100);
    } else if (body.type === "reminder" && body.text) {
      state.reminders = [{ id: Date.now(), text: String(body.text).slice(0, 300), at: body.at || null, when: Number(body.when) || null, done: false }, ...(state.reminders || [])].slice(0, 100);
    } else if (body.type === "alarm" && body.time) {
      state.alarms = [{ id: Date.now(), time: String(body.time), when: Number(body.when) || null, enabled: true }, ...(state.alarms || [])].slice(0, 50);
    } else if (body.type === "timer" && Number.isFinite(Number(body.seconds))) {
      state.timers = [{ id: Date.now(), label: String(body.label || "Timer"), endsAt: Date.now() + Number(body.seconds) * 1000 }, ...(state.timers || [])].slice(0, 20);
    }
  } else if (method === "DELETE" && query) {
    const params = new URLSearchParams(query.replace(/^\?/, ""));
    const kind = params.get("type");
    const id = Number(params.get("id"));
    if (kind && Array.isArray(state[kind])) {
      state[kind] = Number.isFinite(id) && id > 0 ? state[kind].filter((x) => x.id !== id) : [];
    }
  }
  try { localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(state)); } catch {}
  renderHud();
}

const isLocalServer = () =>
  /^(localhost|127\.0\.0\.1|192\.168\.|100\.|10\.|172\.)/.test(location.hostname) || location.hostname.endsWith(".ts.net");

async function apiState(method = "GET", body = null, query = "") {
  if (!isLocalServer()) {
    mutateLocalState(method, body, query);
    return;
  }
  try {
    const r = await fetch(`./api/state${query}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const ct = r.headers.get("content-type") || "";
    if (r.ok && ct.includes("application/json")) {
      state = await r.json();
      try { localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(state)); } catch {}
      renderHud();
      return;
    }
  } catch {}
  mutateLocalState(method, body, query);
}

function formatRemaining(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

function renderHud() {
  const chips = [];
  const now = Date.now();
  for (const t of state.timers || []) {
    const rem = t.endsAt - now;
    if (rem > 0) chips.push(el("span", { className: "hud-chip on", textContent: `⏱ ${t.label}: ${formatRemaining(rem)}` }));
  }
  if (state.alarms?.length) chips.push(el("span", { className: "hud-chip", textContent: `⏰ ${state.alarms[0].time}` }));
  if (state.notes?.length) chips.push(el("span", { className: "hud-chip", textContent: `📝 ${state.notes.length} note${state.notes.length > 1 ? "s" : ""}` }));
  if (state.reminders?.length) chips.push(el("span", { className: "hud-chip", textContent: `🔔 ${state.reminders.length} reminder${state.reminders.length > 1 ? "s" : ""}` }));
  $("hud").replaceChildren(...chips);
}

setInterval(() => {
  const now = Date.now();
  let expired = false;
  for (const t of state.timers || []) {
    if (t.endsAt <= now && !t.done) {
      t.done = true;
      expired = true;
      chime();
      reply(`Timer finished: ${t.label}.`);
      apiState("DELETE", null, `?type=timers&id=${t.id}`);
    }
  }
  if (!isIOS && ringDue(now)) expired = true;
  if ((state.timers || []).length || expired) renderHud();
}, 1000);

// On an iPhone the Clock and Reminders apps ring. Elsewhere this page does, while it is open.
function ringDue(now) {
  let rang = false;
  for (const kind of ["alarms", "reminders"]) {
    for (const item of [...(state[kind] || [])]) {
      if (!item.when || item.when > now) continue;
      rang = true;
      item.when = null;
      for (let i = 0; i < 5; i++) setTimeout(chime, i * 1200);
      reply(kind === "alarms" ? `Alarm: ${item.time}.` : `Reminder: ${item.text}.`);
      apiState("DELETE", null, `?type=${kind}&id=${item.id}`);
    }
  }
  return rang;
}

function openBoard() {
  const body = $("boardBody");
  const section = (title, items, type, format) => {
    const list = el("ul", { className: "board-list" });
    if (!items.length) {
      list.append(el("li", { className: "muted", textContent: `No ${title.toLowerCase()} yet.` }));
    } else {
      for (const item of items) {
        list.append(
          el("li", {}, el("span", { textContent: format(item) }), btn("Remove", () => apiState("DELETE", null, `?type=${type}&id=${item.id}`).then(openBoard), "ghost"))
        );
      }
    }
    return el("section", {}, el("h3", { textContent: title }), list);
  };
  body.replaceChildren(
    section("Alarms", state.alarms || [], "alarms", (a) => `⏰ ${a.time}`),
    section("Reminders", state.reminders || [], "reminders", (r) => `🔔 ${r.text}${r.at ? ` (${r.at})` : ""}`),
    section("Notes", state.notes || [], "notes", (n) => `📝 ${n.text}`)
  );
  $("board").showModal();
}

function matchPeople(name) {
  const number = R.numberIn(name);
  if (number) return [{ name, phone: number }];
  const people = getPeople();
  return R.matchContacts(name, people.map((p) => p.name)).map((i) => people[i]);
}

function goLink(link, label) {
  return el("a", {
    href: link.url, ...(!isIOS && !sameTab(link.url) && { target: "_blank", rel: "noopener" }),
    textContent: label || link.label,
    className: "btn-link",
    onclick: () => { waiting = null; },
  });
}

// First-time steps on the iPhone: Home Screen, shortcut access, then the spoken name.
const inSafari = isIOS && !matchMedia("(display-mode: standalone)").matches && !navigator.standalone;
function step(text, url, next, className = "btn-link") {
  const a = el("a", { href: url, textContent: text, className });
  a.addEventListener("click", () => { setting("helper", next); if (next === "ready") outside(); else setTimeout(allow, 500); });
  return a;
}
function allow() {
  if (setting("helper") !== "added") return setCard(el("p", { textContent: "Step 1 of 2. Tap the button, then tap Add Shortcut. Come back here after that." }), step("Add the shortcut", ADD_HELPER, "added"));
  setCard(el("p", { textContent: "Step 2 of 2. Tap Allow access, then Allow on every question." }), step("Allow access", phone("set up").url, "ready"), step("It says the file does not exist: add the shortcut", ADD_HELPER, "added", "ghost"));
}
// Starts from adding the shortcut, because it may have been deleted from the phone.
const allowAgain = () => { setting("helper", ""); allow(); };
function outside() {
  const steps = ["Tap Open Settings. Go to Accessibility, then Vocal Shortcuts.", "Tap Set Up (or Add Action) and choose “input”.", "Type Prasamsa, and say it three times."];
  setCard(el("strong", { textContent: "Call me from any screen" }), el("ol", {}, ...steps.map((t) => el("li", { textContent: t }))), goLink(phone("open settings", "Open Settings")), btn("It says the file does not exist", allowAgain), btn("Done", () => { setting("outside", "done"); setCard(); }, "ghost"));
}
function nextStep() {
  if (inSafari) setCard(el("p", { textContent: "To keep Prasamsa on your phone: tap Share, then Add to Home Screen." }));
  else if (setting("helper") !== "ready") allow();
  else if (setting("outside") !== "done") outside();
}

async function applyLocalControl(d) {
  if (d.do === "alarm" && d.time) {
    const dt = dateOf(d.time);
    const label = dt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    await apiState("POST", { type: "alarm", time: label, when: dt.getTime() });
    return;
  }
  if (d.do === "reminder" && d.text) {
    const dt = d.time ? dateOf(d.time) : null;
    await apiState("POST", { type: "reminder", text: d.text, at: dt ? dt.toLocaleString() : null, when: dt?.getTime() });
    return;
  }
  if (d.do === "phone" && d.ruleDo === "note" && d.a) await apiState("POST", { type: "note", text: d.a });
}

const sameTab = (url) => /^(tel|sms|mailto|whatsapp):/.test(url);
function openLink(url) {
  if (sameTab(url)) {
    location.href = url;
    return true;
  }
  const w = window.open(url, "_blank");
  if (!w) return false;
  w.opener = null;
  return true;
}

// Android can show its own contact list, but only after a tap.
const canPick = () => !isIOS && Boolean(navigator.contacts?.select);
async function pickContacts(multiple) {
  const picked = await navigator.contacts.select(["name", "tel"], { multiple }).catch(() => []);
  const list = picked
    .map((p) => ({ name: String(p.name?.[0] || "").trim().slice(0, 80), phone: cleanPhone(p.tel?.[0] || "") }))
    .filter((p) => p.name && p.phone);
  if (list.length) addPeople(list);
  return list;
}
function pickPerson(d) {
  if (canPick()) {
    setCard(btn(`Choose ${d.name} from contacts`, async () => {
      const [person] = await pickContacts(false);
      if (person) act({ ...d, person });
    }));
    return reply(`Tap the button and choose ${d.name}.`);
  }
  if (d.do === "message") return act(d);
  setCard();
  return reply(`Add ${d.name} in Settings, then ask again.`);
}

async function act(d) {
  waiting = null;
  if (["ask", "chat", "unsupported"].includes(d.do)) {
    setCard();
    return reply(d.say);
  }
  if (d.do === "phone" && d.ruleDo === "battery") {
    if (navigator.getBattery) {
      try {
        const b = await navigator.getBattery();
        return reply(`Your battery is at ${Math.round(b.level * 100)} percent${b.charging ? " and charging" : ""}.`);
      } catch {}
    }
    if (!isIOS) return reply("This browser doesn't share the battery level.");
  }

  const link = makeLink(d);
  if (link.error) {
    setCard();
    return reply(link.error);
  }
  await applyLocalControl(d);
  if (link.board || link.saved) {
    setCard();
    if (link.board) openBoard();
    return reply(link.say);
  }

  const actionMsg =
    d.do === "call"
      ? `Calling ${d.person.name}…`
      : d.do === "message"
      ? `${d.person ? `Opening ${d.via === "sms" ? "Messages" : "WhatsApp"} for ${d.person.name}` : `Choose recipient in WhatsApp`}${d.text ? `: ${d.text}` : "."}`
      : d.confirm || link.helper
      ? `${d.say || link.label}`
      : d.say || link.label;

  if (isIOS && link.helper && setting("helper") !== "ready") {
    allow();
    return reply("Allow me once, then ask again.");
  }
  setCard(goLink(link), ...(isIOS && link.helper ? [btn("Allow access again", allowAgain, "ghost")] : []));
  const opened = isIOS || openLink(link.url);
  reply(opened ? actionMsg : "Tap the button to open it.");
  if (isIOS) {
    try { location.href = link.url; } catch {}
  }
}

function askConfirm(d, question) {
  const link = makeLink(d);
  if (link.error) return reply(link.error);
  setCard(btn("Yes", () => act(d)), btn("No", cancel, "ghost"));
  waiting = d;
  reply(question);
}

function cancel() {
  const te = waiting?.lang === "te";
  waiting = null;
  setCard();
  reply(te ? "సరే, వదిలేశాను." : "Okay, cancelled.");
}

function callAction(d) {
  const found = matchPeople(d.name);
  const te = d.lang === "te";
  if (!found.length) {
    if (!isIOS) return pickPerson(d);
    const go = { do: "phone", sentence: "call " + d.name, label: "Call " + d.name };
    if (d.plain && setting("askcall") !== "1") return act(go);
    return askConfirm(go, te ? `${d.name} కి కాల్ చేయనా?` : `Call ${d.name}?`);
  }
  if (found.length === 1 && d.plain && setting("askcall") !== "1") return act({ ...d, person: found[0] });
  if (found.length === 1) return askConfirm({ ...d, person: found[0] }, te ? `${found[0].name} కి కాల్ చేయనా?` : `Call ${found[0].name}?`);
  setCard(...found.slice(0, 5).map((p) => goLink({ url: makeLink({ ...d, person: p }).url, label: `${p.name} (${p.phone})` })));
  reply(te ? "ఎవరికి? ఒకరిని ఎంచుకోండి." : "Which one? Please choose.");
}

function messageAction(d) {
  const te = d.lang === "te";
  const askSlot = (need, text) => {
    setCard(btn(te ? "వద్దు" : "Cancel", cancel, "ghost"));
    waiting = { ...d, need };
    reply(text);
  };
  if (!d.name) return askSlot("name", te ? "ఎవరికి?" : "Who is it for?");
  const found = matchPeople(d.name);
  const who = found.length === 1 ? found[0].name : d.name;
  if (!d.text && !d.chat) return askSlot("text", te ? `${who} కి ఏమి రాయాలి?` : `What should I type to ${who}?`);
  if (found.length > 1) {
    setCard(...found.slice(0, 5).map((p) => goLink({ url: makeLink({ ...d, person: p }).url, label: `${p.name} (${p.phone})` })));
    return reply(te ? "ఎవరికి? ఒకరిని ఎంచుకోండి." : "Which one? Please choose.");
  }
  if (!found.length && !isIOS) return pickPerson(d);
  if (!found.length && d.via !== "sms") {
    return act({ do: "phone", sentence: d.text ? `message ${d.name} saying ${d.text}` : `open chat with ${d.name}`, label: "WhatsApp " + d.name });
  }
  return act({ ...d, person: found[0] });
}

async function queryBackendAI(sentence, mode) {
  if (!isLocalServer()) throw new Error("Static host");
  const telugu = !englishOnly() && /[\u0c00-\u0c7f]/.test(sentence);
  const r = await fetch("./api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: sentence,
      language: telugu ? "Telugu" : "English",
      history: chatHistory.slice(-6),
      mode,
    }),
  });
  if (!r.ok) throw new Error("No server AI");
  return r.json();
}

async function handle(raw) {
  const w = R.wake(raw);
  const sentence = R.respell(w.rest);
  if (!sentence || busy) return;
  busy = true;
  mouth.stop();
  addLine(sentence, true);
  setStatus("Thinking…", "thinking");

  try {
    if (waiting) {
      const asked = waiting;
      if (asked.need) {
        if (R.isNo(sentence) && sentence.split(/\s+/).length <= 2) return cancel();
        waiting = null;
        return await messageAction({
          ...asked,
          need: null,
          [asked.need]: asked.need === "name" ? sentence.replace(/^(to|for)\s+/i, "").replace(/[.!?,]+$/, "") : sentence,
        });
      }
      if (R.isNo(sentence)) return cancel();
      if (R.isYes(sentence)) return await act(asked);
      waiting = null;
    }
    setCard();

    if (/^(show|list|read|my)\s+(notes|reminders|alarms)$/i.test(sentence)) {
      openBoard();
      return reply("Opened your workspace.");
    }

    const timer = R.parseTimer(sentence);
    if (timer) {
      await apiState("POST", { type: "timer", label: timer.label, seconds: timer.seconds });
      if (isIOS) setCard(goLink(phone(sentence, `Start ${timer.label} timer`)));
      return reply(`Timer started for ${timer.label}.`);
    }

    let full = sentence;
    const place = R.placeIn(full);
    if (place) {
      const to = encodeURIComponent(place);
      const url = isIOS ? `comgooglemaps://?daddr=${to}&directionsmode=driving` : `https://www.google.com/maps/dir/?api=1&destination=${to}`;
      return await act({ do: "open", app: { id: "googlemaps", url, title: `directions to ${place}` }, say: `Opening directions to ${place}.`, plain: true });
    }
    const names = getPeople().map((p) => p.name);
    let plain = R.guess(full, names);
    const known = byRules(full, rulesData, new Date());

    if (known && (!plain || (/whatsapp/i.test(full) && known.do === "phone" && !/"do":"(open|message)"/.test(plain)))) {
      return await act({ ...known, plain: true });
    }

    if (!plain && unfinished) {
      const combined = R.clean(`${unfinished} ${full}`);
      const retry = R.guess(combined, names);
      if (retry) {
        full = combined;
        plain = retry;
      }
    }

    let d;
    if (plain) {
      d = { ...R.decide(full, plain, { hour: new Date().getHours(), minute: new Date().getMinutes() }, englishOnly(), names), plain: true };
    } else if (R.mayAct(full)) {
      const ai = await queryBackendAI(full, "classify").catch(() => ({ ok: false }));
      const rawJson = ai.ok ? ai.reply : (await wakeBrain()) ? await offlineBrain.answer(full).catch(() => null) : null;
      d = rawJson
        ? R.decide(full, rawJson, { hour: new Date().getHours(), minute: new Date().getMinutes() }, englishOnly(), names)
        : { do: "chat", say: "Please say the time or details clearly." };
    } else {
      const ai = await queryBackendAI(full, "chat").catch(() => ({ ok: false }));
      let text = ai.ok ? ai.reply : "";
      if (!text && (await wakeBrain())) {
        const telugu = !englishOnly() && /[\u0c00-\u0c7f]/.test(full);
        text = await offlineBrain.chat(full, telugu ? "Telugu" : "English").catch(() => "");
      }
      if (!text && loadingBrain) return reply("My offline brain is still getting ready. Ask me again in a minute.");
      if (!text && !offlineBrain.ready) {
        setCard(btn(`Get the offline brain (${OFFLINE_MODEL.mb} MB)`, loadBrain));
        return reply("I need my offline brain for that. Download it once, then it works without internet.");
      }
      if (!text) text = "Please say that again.";
      chatHistory = [...chatHistory, { role: "user", content: full }, { role: "assistant", content: text }].slice(-10);
      return reply(text);
    }

    unfinished = d.do === "ask" ? full : null;
    if (d.do === "call") await callAction(d);
    else if (d.do === "message") await messageAction(d);
    else if (d.confirm) askConfirm(d, d.say);
    else await act(d);
  } catch (err) {
    reply(err?.message || "Something went wrong.");
  } finally {
    busy = false;
    setStatus(ears.on ? "Listening…" : "Tap the orb and speak", ears.on ? "listening" : "idle");
  }
}

function toggleMic() {
  mouth.unlock();
  if (ears.on) {
    ears.stop();
    setStatus("Tap the orb and speak", "idle");
    return;
  }
  ears
    .start({
      lang: $("listenLang").value || "en-IN",
      onState: (active, errMsg) => {
        if (errMsg) setStatus(errMsg, "idle");
        else if (!busy) setStatus(active ? "Listening…" : "Tap the orb and speak", active ? "listening" : "idle");
      },
      onStart: () => {
        if (talking) mouth.stop();
        if (!busy) setStatus("Hearing you…", "hearing");
      },
      onSpeech: (text) => {
        if (talking && R.isEcho(text, mouth.spoken)) return;
        const requireWake = $("wakeMode").checked;
        const w = R.wake(text);
        if (requireWake && !w.called && !waiting) return;
        handle(text);
      },
    })
    .catch((e) => setStatus(e.message, "idle"));
}

function renderPeople() {
  const list = getPeople();
  $("nopeople").hidden = list.length > 0;
  $("people").replaceChildren(
    ...list.map((p) =>
      el(
        "li",
        {},
        el("span", { textContent: `${p.name} · ${p.phone}` }),
        btn("Remove", () => { removePerson(p); renderPeople(); }, "ghost")
      )
    )
  );
}

async function refreshDiagnostics() {
  let phoneStatus = "USB check on laptop only";
  const isLocalHost = isLocalServer();
  if ($("caCertLink")) $("caCertLink").hidden = !isLocalHost;
  try {
    const [healthRes, phoneRes] = await Promise.all([
      isLocalHost ? fetch("./api/health").catch(() => null) : Promise.resolve(null),
      isLocalHost ? fetch("./api/iphone").catch(() => null) : Promise.resolve(null),
    ]);
    if (healthRes?.ok && (healthRes.headers.get("content-type") || "").includes("application/json")) {
      const h = await healthRes.json();
      aiHealth = h.ai || aiHealth;
      const ready = aiHealth.ollama || aiHealth.omniroute;
      document.body.dataset.ai = ready ? "online" : "offline";
      $("aibadge").textContent = aiHealth.ollama ? `Ollama (${aiHealth.model})` : aiHealth.omniroute ? "OmniRoute AI" : "Offline rules";
      const httpsUrls = (h.urls?.https || []).map((u) => `${u.iface}: ${u.url}`).join(" · ");
      if ($("iphoneUrls")) $("iphoneUrls").textContent = httpsUrls ? `iPhone HTTPS URLs: ${httpsUrls}` : "";
    } else {
      document.body.dataset.ai = offlineBrain.ready ? "online" : "offline";
      $("aibadge").textContent = offlineBrain.ready ? `${OFFLINE_MODEL.name}` : "On-device mode";
    }
    if (phoneRes?.ok) {
      const p = await phoneRes.json();
      if (p.connected) {
        phoneStatus = `${p.deviceName || "iPhone"} (${p.productType || "iOS"} ${p.productVersion || ""}) · ${p.batteryCurrentCapacity ?? "?"}%`;
      } else {
        phoneStatus = "Not connected via USB";
      }
    }
  } catch {
    $("aibadge").textContent = offlineBrain.ready ? `${OFFLINE_MODEL.name}` : "Offline PWA";
  }

  const rows = {
    "Local AI": aiHealth.ollama ? `Ollama (${aiHealth.model})` : aiHealth.omniroute ? "OmniRoute" : offlineBrain.ready ? `${OFFLINE_MODEL.name} (On-device)` : "Offline rules active",
    "On-device LLM": offlineBrain.ready ? `${OFFLINE_MODEL.name} (${offlineBrain.gpu ? "GPU" : "CPU"})` : OfflineBrain.crashed() ? "Paused (low memory)" : "Not downloaded",
    "Offline Speech": ears.shrutiReady ? "Shruti Telugu/English ready" : "Browser default",
    "iPhone USB": phoneStatus,
    "Speech Input": Ears.supported() ? "Available" : "Use text box (browser has no Web Speech)",
    "English Voice": mouth.voice("en") ? "Ready" : "Default",
    "Telugu Voice": mouth.voice("te") ? "Ready" : "Install Telugu voice in device Accessibility settings",
    "Offline Cache": navigator.serviceWorker?.controller ? "Saved" : "Active on reload",
  };
  if (!isLocalHost) {
    delete rows["Local AI"];
    delete rows["iPhone USB"];
  }
  $("check").replaceChildren(...Object.entries(rows).flatMap(([k, v]) => [el("dt", { textContent: k }), el("dd", { textContent: v })]));
}

$("orb").onclick = toggleMic;
$("say").onsubmit = (e) => {
  e.preventDefault();
  const v = $("text").value.trim();
  $("text").value = "";
  if (!v) return;
  mouth.unlock();
  handle(v);
};

document.querySelectorAll(".chip").forEach((chip) => {
  chip.onclick = () => {
    mouth.unlock();
    handle(chip.dataset.say);
  };
});

$("boardBtn").onclick = () => apiState().then(openBoard);
$("closeBoard").onclick = () => $("board").close();
$("gear").onclick = () => { renderPeople(); refreshDiagnostics(); $("settings").showModal(); };
$("close").onclick = () => $("settings").close();
$("addHelperLink").href = ADD_HELPER;
$("addHelperLink").closest("section").hidden = !isIOS && !isLocalServer();
if (canPick()) $("nopeople").after(btn("Import from phone contacts", async () => {
  await pickContacts(true);
  renderPeople();
}));
$("testShortcut").onclick = () => {
  $("settings").close();
  allowAgain();
};
$("teach").onclick = () => { $("settings").close(); outside(); };

$("addperson").onsubmit = (e) => {
  e.preventDefault();
  const name = $("pname").value.trim().slice(0, 80);
  const phoneNum = cleanPhone($("pphone").value);
  if (!name || !phoneNum) {
    $("pnote").textContent = "Please enter a valid name and phone number.";
    return;
  }
  addPeople([{ name, phone: phoneNum }]);
  $("pname").value = $("pphone").value = "";
  $("pnote").textContent = `${name} saved privately on this device.`;
  renderPeople();
};

$("vcf").onchange = async (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  const found = f.size < 3e7 ? readVcf(await f.text()) : [];
  if (found.length) addPeople(found);
  $("pnote").textContent = found.length ? `${found.length} contacts imported locally.` : "No valid phone numbers found in that file.";
  e.target.value = "";
  renderPeople();
};

$("speak").value = englishOnly() ? "english" : "same";
$("speak").onchange = (e) => setting("speak", e.target.value);
$("listenLang").value = setting("listenLang") || "en-IN";
$("listenLang").onchange = (e) => setting("listenLang", e.target.value);
$("wakeMode").checked = setting("wakeMode") === "1";
$("wakeMode").onchange = (e) => setting("wakeMode", e.target.checked ? "1" : "0");
$("askcall").checked = setting("askcall") === "1";
$("askcall").onchange = (e) => setting("askcall", e.target.checked ? "1" : "0");

mouth.onChange = (isTalking) => {
  talking = isTalking;
  ears.detector.appIsTalking = isTalking;
  if (!busy) setStatus(isTalking ? "Talking… speak to interrupt" : ears.on ? "Listening…" : "Tap the orb and speak", isTalking ? "speaking" : ears.on ? "listening" : "idle");
};

setInterval(() => {
  document.documentElement.style.setProperty("--level", ears.on ? Math.min(1, ears.detector.level * 10).toFixed(2) : "0");
}, 60);

$("loadShrutiBtn").onclick = async () => {
  const out = $("offlineStatus");
  out.textContent = "Downloading Shruti Telugu/English speech engine (30 MB)…";
  try {
    await ears.loadShruti((got, total) => {
      if (total) out.textContent = `Loading Shruti speech: ${Math.round(got / 1e6)} / ${Math.round(total / 1e6)} MB`;
    });
    out.textContent = "Shruti offline speech is ready.";
    refreshDiagnostics();
  } catch (e) {
    out.textContent = e?.message || "Failed to load Shruti speech.";
  }
};

let loadingBrain = false;

// Starts the brain that is already saved on this device. Never downloads one.
let waking = null;
function wakeBrain() {
  if (offlineBrain.ready) return Promise.resolve(true);
  if (busy && waking) setStatus("Waking my offline brain…", "thinking");
  return (waking ??= (async () => {
    if (loadingBrain || OfflineBrain.crashed() || !(await offlineBrain.saved())) return false;
    if (busy) setStatus("Waking my offline brain…", "thinking");
    await offlineBrain.load();
    refreshDiagnostics();
    return true;
  })()
    .catch((e) => {
      console.warn("Offline brain:", e?.message);
      return false;
    })
    .finally(() => { waking = null; }));
}

async function loadBrain() {
  if (loadingBrain) return;
  loadingBrain = true;
  if (waking) await waking;
  if (offlineBrain.ready) {
    loadingBrain = false;
    $("offlineStatus").textContent = "Offline brain is ready. Ask me anything.";
    return;
  }
  const out = $("offlineStatus");
  const tell = (t) => { out.textContent = t; if (!busy) setCard(el("p", { textContent: t })); };
  OfflineBrain.forgive();
  tell(`Downloading ${OFFLINE_MODEL.name} (${OFFLINE_MODEL.mb} MB)…`);
  try {
    await offlineBrain.load((got, total) => {
      if (total > 1) tell(`Downloading ${OFFLINE_MODEL.name}: ${Math.round(got / 1e6)} / ${Math.round(total / 1e6)} MB. Keep this open.`);
    });
    tell("Offline brain is ready. Ask me anything.");
    refreshDiagnostics();
  } catch (e) {
    out.textContent = e?.message || "Download stopped. Tap to continue it.";
    setCard(btn("Continue the download", loadBrain));
  } finally {
    loadingBrain = false;
  }
}
$("loadOfflineBrainBtn").onclick = loadBrain;

async function init() {
  if (navigator.serviceWorker) {
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).catch((e) => console.warn("Offline copy not saved:", e?.message));
  }
  window.speechSynthesis?.getVoices();
  await Promise.all([
    fetch("prasamsa.txt").then((r) => r.json()).then((d) => { rulesData = d; }).catch(() => {}),
    apiState(),
    refreshDiagnostics(),
  ]);
  if (isIOS) nextStep();
  if (!ears.shrutiReady) {
    ears
      .loadShruti((got, total) => {
        if (!busy && !ears.on && total) setStatus(`Loading speech engine: ${Math.round(got / 1e6)} / ${Math.round(total / 1e6)} MB`, "idle");
      })
      .then(() => {
        if (!busy && !ears.on) setStatus("Tap the orb and speak", "idle");
        refreshDiagnostics();
      })
      .catch(() => {});
  }
  wakeBrain();
}

// Android and laptop browsers offer to install the page; iPhone uses Share, Add to Home Screen.
addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  if (isIOS || busy || ears.on || waiting) return;
  setCard(btn("Install Prasamsa", async () => {
    setCard();
    await e.prompt();
  }));
});

init();
