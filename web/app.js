import { Ears } from "./ears.js";
import { Mouth } from "./mouth.js";
import { Brain, MODEL } from "./brain.js";
import { ADD_HELPER, addPeople, byRules, cleanPhone, getPeople, linkFor, phone, readVcf, removePerson } from "./hands.js";

const $ = (id) => document.getElementById(id), R = window.Rules;
const ears = new Ears(), mouth = new Mouth(), brain = new Brain();
const OPEN_FOR = 10000; // after an answer you can go on for 10 seconds without saying the name
let openUntil = 0, began = 0, beganWhileTalking = false, busy = false, wantMic = false, waiting = null, unfinished = null, common = null, talk = 0, lock = null, lastHeard = null;

const setting = (key, value) => value === undefined ? localStorage.getItem(key) : localStorage.setItem(key, value);
const english = () => setting("speak") !== "same";
const el = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };
const mb = (n) => Math.round(n / 1e6) + " MB";

// ---- What you see

function status(text, mode) { $("status").textContent = text; if (mode) document.body.dataset.mode = mode; }
function rest() {
  if (busy) return;
  if (ears.on && ears.detector.appIsTalking) status("Talking. Speak to interrupt", "speaking");
  else if (ears.on) status("Say “Prasamsa”, then what you want", "listening");
  else status($("flower").disabled ? "Getting ready…" : "Tap the flower and talk", "idle");
}
function add(text, mine) {
  $("hint").hidden = true;
  $("lines").append(el("li", { className: mine ? "mine" : "", textContent: text })); // textContent: never read as HTML
  while ($("lines").children.length > 60) $("lines").firstChild.remove(); // only on the screen, never saved
  $("lines").lastChild.scrollIntoView({ block: "end", behavior: "smooth" });
}
function reply(text) { add(text); mouth.say(text); }
function card(...buttons) { $("card").replaceChildren(...buttons); $("card").hidden = !buttons.length; }
const button = (text, onclick, className = "") => el("button", { textContent: text, onclick, className, type: "button" });

// ---- One sentence, spoken or typed

let echo = false, clean = 0; // does this phone hear its own voice? Learned while it talks.
async function heard(speech) {
  const at = began, overTalk = beganWhileTalking;
  for (let i = 0; busy && !overTalk && i < 40; i++) await new Promise((r) => setTimeout(r, 100)); // still finishing the last one
  if (busy && !overTalk) return;
  if (overTalk) {
    const text = await ears.hear(speech).catch(() => ""), w = R.wake(text);
    if (!w.called && R.isEcho(text, mouth.spoken)) { echo = true; return; }
    talk++; mouth.stop();
    if (R.isStop(w.rest)) return rest();
    for (let i = 0; busy && i < 40; i++) await new Promise((r) => setTimeout(r, 100));
    if (w.called || waiting || text.trim().split(/\s+/).length > 1) await handle(meant(w) || "hello");
    return rest();
  }
  busy = true; status("Thinking…", "thinking");
  let next = null;
  try {
    const t = performance.now(), text = await ears.hear(speech), w = R.wake(text);
    lastHeard = { seconds: speech.length / 16000, ms: Math.round(performance.now() - t) };
    w.rest = meant(w);
    const answering = waiting && (R.isYes(w.rest) || R.isNo(w.rest));
    // Talk that is not meant for the app is dropped here: not shown, not kept.
    if (w.called || answering || at < openUntil) {
      if (w.rest) next = w.rest;
      else if (w.called) { mouth.stop(); forget(); reply("I'm listening."); }
    }
  } catch (e) { add(e.message); }
  busy = false;
  if (next) await handle(next);
  rest();
}

// Said with the name: a new request, not the answer to an open question. Words of a message stay as they were heard.
function meant(w) {
  if (w.called && waiting?.need) forget();
  return waiting?.need === "text" ? w.rest : R.respell(w.rest);
}

async function think(sentence) {
  const now = new Date(), names = getPeople().map((p) => p.name), plain = R.guess(sentence, names), known = byRules(sentence, common, now);
  if (known && (!plain || /whatsapp/i.test(sentence) && known.do === "phone")) return { ...known, plain: true };
  if (!plain && !(brain.ready && R.mayAct(sentence))) return { do: "talk" };
  const json = plain || await brain.answer(sentence);
  return { ...R.decide(sentence, json, { hour: now.getHours(), minute: now.getMinutes() }, english(), names), plain: !!plain };
}

export async function handle(raw) {
  const w = R.wake(raw), sentence = w.rest;
  if (!sentence || busy) return;
  if (w.called && waiting?.need) forget();
  busy = true; mouth.stop(); add(sentence, true); status("Thinking…", "thinking");
  try {
    if (waiting) {
      const asked = waiting;
      if (asked.need) {
        if (R.isNo(sentence) && sentence.split(/\s+/).length <= 2) return cancel();
        waiting = null;
        return message({ ...asked, need: null, [asked.need]: asked.need === "name" ? sentence.replace(/^(to|for)\s+/i, "").replace(/[.!?,]+$/, "") : sentence });
      }
      if (R.isNo(sentence)) return cancel();
      if (R.isYes(sentence)) return act(asked);
      waiting = null;
    }
    card();
    let full = sentence, d = await think(full);
    if (unfinished && ["chat", "talk", "unsupported", "ask"].includes(d.do)) { full = R.clean(unfinished + " " + sentence); d = await think(full); } // "set an alarm" + "six in the morning"
    unfinished = d.do === "ask" ? full : null;
    if (d.do === "talk" || d.do === "chat" && !d.done && brain.ready) await converse(sentence);
    else if (d.do === "call") call(d);
    else if (d.do === "message") message(d);
    else if (d.confirm) ask(d, d.say);
    else act(d);
  } catch (e) { reply(e.message || "Something went wrong."); }
  finally { busy = false; rest(); }
}

// Anything that is not a command: the LLM talks with you, one sentence at a time.
async function converse(sentence) {
  if (!brain.ready) return reply(Brain.crashed() ? "I can only do commands now. The LLM did not fit in memory." : "I can do commands now. To talk with me, add the LLM once in Settings.");
  const mine = ++talk, telugu = !english() && /[\u0c00-\u0c7f]/.test(sentence);
  let line = null;
  await brain.chat(sentence, telugu ? "Telugu" : "English", (text) => {
    if (mine !== talk || !text) return;
    if (line) line.textContent += " " + text; else { add(text); line = $("lines").lastChild; status("Talking. Speak to interrupt", "speaking"); }
    mouth.say(text, true);
  }, () => mine !== talk);
}

// An unanswered question goes away by itself, so a "yes" said much later means nothing.
let expiry = 0;
function wait(d) { waiting = d; clearTimeout(expiry); expiry = setTimeout(forget, 25000); }
function forget() { if (waiting) { waiting = null; card(); } }

function ask(d, question) {
  const link = linkFor(d);
  if (link.error) return reply(link.error);
  card(goLink(link, "Yes"), button("No", cancel));
  wait(d);
  reply(question);
}
function find(name) { const people = getPeople(); return R.matchContacts(name, people.map((p) => p.name)).map((i) => people[i]); }
const choose = (d, found) => { card(...found.slice(0, 6).map((p) => goLink({ url: linkFor({ ...d, person: p }).url, label: `${p.name} ${p.phone}` }))); reply(d.lang === "te" ? "ఎవరికి? ఒకరిని ఎంచుకోండి." : "Which one? Please choose."); };

// "Call mummy" calls. It only asks first if you want that, or if the LLM had to work out what you meant.
function call(d) {
  const found = find(d.name), te = d.lang === "te";
  if (!found.length) { // the shortcut looks in the contacts of the iPhone
    const go = { do: "phone", sentence: "call " + d.name, label: "Call " + d.name };
    if (d.plain && setting("askcall") !== "1") act(go); else ask(go, te ? `${d.name} కి కాల్ చేయనా?` : `Call ${d.name}?`);
  } else if (found.length === 1 && d.plain && setting("askcall") !== "1") act({ ...d, person: found[0] });
  else if (found.length === 1) { add(found[0].phone); ask({ ...d, person: found[0] }, te ? `${found[0].name} కి కాల్ చేయనా?` : `Call ${found[0].name}?`); }
  else choose(d, found);
}
// Opens the chat with the words already typed. You press Send: iPhone lets no web page do that.
function message(d) {
  const te = d.lang === "te", question = (need, text) => { card(button(te ? "వద్దు" : "Cancel", cancel)); wait({ ...d, need }); reply(text); };
  if (!d.name) return question("name", te ? "ఎవరికి?" : "Who is it for?");
  const found = find(d.name), who = found.length === 1 ? found[0].name : d.name;
  if (!d.text && !d.chat) return question("text", te ? `${who} కి ఏమి రాయాలి?` : `What should I type to ${who}?`);
  if (/^[^A-Z]*$/.test(d.text)) d = { ...d, text: d.text.replace(/\bi\b/g, "I").replace(/^[a-z]/, (c) => c.toUpperCase()) }; // the speech engine writes no capitals
  if (found.length > 1) return choose(d, found);
  if (!found.length && d.via !== "sms") return act({ do: "phone", sentence: d.text ? `message ${d.name} saying ${d.text}` : `open chat with ${d.name}`, label: "WhatsApp " + d.name });
  act({ ...d, person: found[0] });
}

// Contacts and phone controls: one tap adds the shortcut, one more lets iPhone ask for all access. Nothing else to set.
function allow() {
  const step = (text, url, next, className = "go") => { const a = el("a", { href: url, textContent: text, className }); a.addEventListener("click", () => { setting("helper", next); if (next === "ready") outside(); }); return a; };
  if (setting("helper") !== "added") return card(step("Allow contacts and phone controls", ADD_HELPER, "added"));
  card(step("Finish: allow access", phone("set up").url, "ready"), step("I did not add the shortcut yet", ADD_HELPER, "added", "quiet"));
}
// iPhone gives a web app no ear once it is closed. Its own Vocal Shortcuts has one, and only the user can teach it their voice.
function outside() {
  const li = (text) => el("li", { textContent: text });
  const done = (text) => button(text, () => { setting("outside", "done"); card(); showBrain(); }, "quiet");
  card(el("div", { className: "steps" }, el("strong", { textContent: "Call me from any screen" }),
    el("ol", {}, li("Tap Open Settings. Go to Accessibility, then Vocal Shortcuts."), li("Tap Set Up (or Add Action) and choose “input”."), li("Type Prasamsa, and say it three times."))),
    goLink(phone("open settings", "Open Settings")), done("Done"));
  showBrain();
}
// What is still missing, one thing at a time.
function nextStep() {
  if (inSafari) card(el("p", { textContent: "To keep Prasamsa on your phone: tap Share, then Add to Home Screen." }));
  else if (setting("helper") !== "ready") allow();
  else if (setting("outside") !== "done") outside();
}
const allowAgain = () => { setting("helper", "added"); allow(); }; // it is on the phone already, so it is not added twice
function cancel() { const te = waiting?.lang === "te"; waiting = null; card(); reply(te ? "సరే, వదిలేశాను." : "Okay, cancelled."); }

// A real link always stays on the screen: iPhone may refuse to leave the page unless you tap.
function goLink(link, text) { return el("a", { href: link.url, textContent: text || link.label, className: "go", onclick: () => { waiting = null; } }); }
function act(d) {
  waiting = null;
  if (["ask", "chat", "unsupported"].includes(d.do)) { card(); return reply(d.say); }
  const link = linkFor(d);
  if (link.error) { card(); return reply(link.error); }
  if (link.helper && setting("helper") !== "ready") { allow(); return reply(setting("helper") === "added" ? "One more tap, then say it again." : "Please allow it once. Tap the button, then Add Shortcut, and come back here."); }
  const go = goLink(link), app = d.via === "sms" ? "Messages" : "WhatsApp";
  card(go);
  openUntil = 0; // done: say the name again for the next thing
  add(d.do === "call" ? "Calling " + d.person.name + "…"
    : d.do === "message" ? (d.person ? `Opening ${app} for ${d.person.name}` : `I don't have a number for ${d.name}. Choose them in ${app}`) + (d.text ? ": " + d.text : ".") : d.confirm || link.helper ? link.label + "…" : d.say);
  window.dispatchEvent(new CustomEvent("prasamsa-go", { detail: link.url, cancelable: true })) && (location.href = link.url);
  setTimeout(() => {
    if (document.hidden || !go.isConnected) return;
    add("If nothing opened, tap the button below.");
    if (link.helper) card(go, button("Allow access again", allowAgain));
  }, 3000);
}

// ---- Microphone

async function listen() {
  mouth.unlock();
  wantMic = true;
  try {
    await ears.start((e) => {
      if (e.type === "started") {
        beganWhileTalking = ears.detector.appIsTalking;
        if (beganWhileTalking && !echo && clean > 1) { talk++; mouth.stop(); } // surely you, so be quiet at once
        began = Date.now(); if (!busy) status("Listening…", "hearing");
      }
      else heard(e.speech);
    }, () => { status("The microphone was taken. Tap the flower.", "idle"); });
    openUntil = Date.now() + OPEN_FOR;
    lock = await navigator.wakeLock?.request("screen").catch(() => null); // stay awake, so the name is always heard
    rest();
  } catch (e) {
    wantMic = false;
    status(e.name === "NotAllowedError" ? "Please allow the microphone, then tap again" : e.message, "idle");
  }
}
function hush() { wantMic = false; forget(); ears.stop(); mouth.stop(); lock?.release().catch(() => {}); lock = null; rest(); }

mouth.onChange = (talking) => { if (talking) { if (!ears.detector.appIsTalking) beganWhileTalking = false; } else if (ears.on && ears.detector.appIsTalking && !beganWhileTalking) clean++;
  ears.detector.appIsTalking = talking; if (!talking) openUntil = Math.max(openUntil, Date.now() + (waiting || unfinished ? 2 : 1) * OPEN_FOR * (ears.on ? 1 : 0));
  rest(); };
$("flower").onclick = () => ears.on ? hush() : listen();
$("say").onsubmit = (e) => { e.preventDefault(); const t = $("text").value; $("text").value = ""; mouth.unlock(); handle(t); };
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { forget(); const again = wantMic; ears.stop(); mouth.stop(); wantMic = again; } // iPhone does not let a hidden page listen
  else { if (setting("helper") === "added") allow(); goOn(); if (wantMic) listen(); else rest(); }
});
(function pulse() { document.documentElement.style.setProperty("--level", ears.on ? Math.min(1, ears.detector.level * 12).toFixed(2) : 0); requestAnimationFrame(pulse); })();

// ---- Settings

function showPeople() {
  $("people").replaceChildren(...getPeople().map((p) => el("li", {}, el("span", { textContent: `${p.name}  ${p.phone}` }), button("Remove", () => { removePerson(p); showPeople(); }))));
  $("nopeople").hidden = getPeople().length > 0;
}
function openSettings() { showPeople(); showBrain(); $("settings").showModal(); check(); }
$("gear").onclick = openSettings;
$("close").onclick = () => $("settings").close();
$("addperson").onsubmit = (e) => {
  e.preventDefault();
  const name = $("pname").value.trim().slice(0, 80), phone = cleanPhone($("pphone").value);
  if (!name || !phone) { $("pnote").textContent = "Please give a name and a phone number."; return; }
  addPeople([{ name, phone }]); $("pname").value = $("pphone").value = ""; $("pnote").textContent = name + " is saved on this phone."; showPeople();
};
$("vcf").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const found = f.size < 3e7 ? readVcf(await f.text()) : [];
  if (found.length) addPeople(found);
  $("pnote").textContent = found.length ? `${found.length} people added. They stay on this phone.` : "No phone numbers found in that file.";
  e.target.value = ""; showPeople();
};
$("again").onclick = () => { $("settings").close(); allowAgain(); };
$("teach").onclick = () => { $("settings").close(); if (setting("helper") === "ready") outside(); else allow(); };
$("type").onclick = () => { $("say").hidden = !$("say").hidden; if (!$("say").hidden) $("text").focus(); };
$("speak").value = english() ? "english" : "same";
$("speak").onchange = (e) => setting("speak", e.target.value);
$("askcall").checked = setting("askcall") === "1";
$("askcall").onchange = (e) => setting("askcall", e.target.checked ? "1" : "0");
$("auto").checked = setting("auto") !== "0";
$("auto").onchange = (e) => setting("auto", e.target.checked ? "1" : "0");

let loading = "", part = null, stopped = ""; // what the LLM is doing now, how much of it is here, why it stopped
function showBrain() {
  $("braintext").textContent = loading || stopped || (brain.ready ? `${MODEL.name} is on. It handles unusual sentences.`
    : Brain.crashed() ? "Safari ran out of memory with the LLM last time, so it is off. Plain commands still work."
    : `Plain commands work without it. For unusual sentences you can add ${MODEL.name} (${MODEL.mb} MB, once, on Wi-Fi).`);
  $("brainget").hidden = brain.ready || !!loading;
  $("brainget").textContent = stopped ? "Continue" : Brain.crashed() ? "Try again" : "Add the LLM";
  $("getting").hidden = !loading; $("gettext").textContent = loading;
  if (part === null) $("getbar").removeAttribute("value"); else $("getbar").value = part;
  // One thing at a time: first the access, then the LLM.
  $("getbrain").hidden = inSafari || brain.ready || !!loading || Brain.crashed() || !(stopped || setting("helper") === "ready" && setting("outside") === "done");
  $("getbrain").textContent = stopped ? "Continue the LLM download" : `Add my LLM, so we can talk (${MODEL.mb} MB, once, on Wi-Fi)`;
}
async function loadBrain() {
  if (loading || brain.ready) return;
  const show = (text, p = null) => { loading = text; part = p; showBrain(); };
  stopped = ""; show("Starting the LLM…");
  const had = await brain.saved().catch(() => false);
  try {
    await brain.load((got, total) => got < total ? show(`Getting my LLM: ${mb(got)} of ${mb(total)}. If you leave, it goes on when you come back.`, got / total) : show("Starting the LLM…"));
    show("");
    if (!had && !busy) reply("I am ready. Talk to me.");
  } catch (e) {
    const here = had || await brain.saved().catch(() => false);
    stopped = here ? "" : e.name === "QuotaExceededError" ? "The iPhone does not have enough free space for the LLM." : "The LLM download stopped. What is already here is kept.";
    show("");
    if (here) $("braintext").textContent = "The LLM could not start: " + e.message;
  }
}
const goOn = () => { if (stopped && !document.hidden && navigator.onLine) loadBrain(); };
window.addEventListener("online", goOn);
$("getbrain").onclick = loadBrain;
$("brainget").onclick = () => { Brain.forgive(); loadBrain(); };

// What this phone can do, so a problem can be found without a computer.
async function check() {
  const saved = await caches.keys().then((all) => all.find((n) => n.startsWith("prasamsa-engines-"))).then((n) => n ? caches.open(n).then((c) => c.keys()) : []).catch(() => []);
  const rows = {
    "Saved for offline use": navigator.serviceWorker?.controller && saved.length >= 3 ? "yes" : "not yet, open it once more with internet",
    "Speech engine": $("flower").disabled ? "not ready" : "ready",
    "Last sentence": lastHeard ? `${lastHeard.seconds.toFixed(1)} s heard in ${lastHeard.ms} ms` : "none yet",
    "Telugu voice": mouth.voice("te") ? "yes" : "no: Settings, Accessibility, Read & Speak, Voices, Telugu",
    "English voice": mouth.voice("en") ? "yes" : "no",
    "LLM": brain.ready ? `on (${brain.gpu ? "GPU" : "processor"})` : Brain.crashed() ? "stopped by Safari" : "off",
    "Several cores": window.crossOriginIsolated ? "yes" : "no", "GPU": navigator.gpu ? "yes" : "no",
    "Opened from": matchMedia("(display-mode: standalone)").matches ? "Home Screen" : "browser",
  };
  $("check").replaceChildren(...Object.entries(rows).flatMap(([k, v]) => [el("dt", { textContent: k }), el("dd", { textContent: v })]));
}

// ---- Start

const inSafari = /iPhone|iPad/.test(navigator.userAgent) && !matchMedia("(display-mode: standalone)").matches && !navigator.standalone;
async function start() {
  fetch("prasamsa.txt").then((r) => r.json()).then((d) => { common = d; }).catch(() => {});
  if (navigator.serviceWorker) {
    await navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).catch(() => {});
    await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(r, 15000))]);
    if (!window.crossOriginIsolated && !sessionStorage.getItem("again")) { sessionStorage.setItem("again", "1"); return location.reload(); } // the saved copy brings the headers
  }
  navigator.storage?.persist?.().catch(() => {});
  window.speechSynthesis?.getVoices();
  try { await ears.load((got, total) => status(total && got < total ? `Getting the speech engine: ${mb(got)} of ${mb(total)}` : "Starting the speech engine…", "loading")); }
  catch (e) { return status(e.message + " Check the internet and open again.", "idle"); }
  $("flower").disabled = false;
  rest();
  if (!Brain.crashed() && (await brain.saved().catch(() => false) || !inSafari && await brain.begun().catch(() => false))) loadBrain();
  // The home screen app keeps its own data, so in Safari the only useful step is to put it there.
  nextStep();
  showBrain();
  if (setting("auto") !== "0") listen();
}
export { ears, mouth, brain, think, heard };
start();
