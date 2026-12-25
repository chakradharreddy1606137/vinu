// Checks how a spoken message is split into person and words. Run: node brain/test_message.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const R = createRequire(import.meta.url)("./rules.js");
const people = ["Mom", "Ravi Kumar", "Suresh Office", "Kiran", "Lakshmi"];
const now = { hour: 10, minute: 0 };
const run = (say) => { const g = R.guess(say, people); return g ? R.decide(say, g, now, true, people) : { do: "none" }; };

// [what is said, name, words, app]
for (const [say, name, text, via = "whatsapp"] of [
  ["open whatsapp and type a message to mummy I will be late", "mummy", "I will be late"],
  ["Open WhatsApp and type message to Ravi saying I am on the way", "Ravi", "I am on the way"],
  ["open whatsapp and message ravi kumar hello", "ravi kumar", "hello"],
  ["message mummy I will be late", "mummy", "I will be late"],
  ["message mummy, call me when you are free", "mummy", "call me when you are free"],
  ["send a message to my mom that I reached home", "mom", "I reached home"],
  ["send a whatsapp message to kiran don't open the door", "kiran", "don't open the door"],
  ["please send message to ravi on whatsapp saying what's up", "ravi", "what's up"],
  ["whatsapp mummy I am eating", "mummy", "I am eating"],
  ["text ravi happy birthday", "ravi", "happy birthday"],
  ["tell mummy that I will come at six", "mummy", "I will come at six"],
  ["type hello to mummy on whatsapp", "mummy", "hello"],
  ["send good morning to ravi on whatsapp", "ravi", "good morning"],
  ["send an sms to kiran I am outside", "kiran", "I am outside", "sms"],
  ["message deepak I am outside", "deepak", "I am outside"], // not saved: WhatsApp then asks whom
  ["message my cousin deepak saying hi", "cousin deepak", "hi"],
  ["open whatsapp and type a message to mummy", "mummy", ""], // it then asks what to type
  ["open whatsapp and type a message", "", ""],
  ["అమ్మకి లేట్ అవుతుంది అని మెసేజ్ పెట్టు", "అమ్మ", "లేట్ అవుతుంది"],
  ["వాట్సాప్ లో రవికి నేను వస్తున్నా అని మెసేజ్ చెయ్యి", "రవి", "నేను వస్తున్నా"],
  ["వాట్సాప్ ఓపెన్ చేసి అమ్మకి మెసేజ్ పెట్టు", "అమ్మ", ""],
  ["నేను ఇంటికి వచ్చా అని అమ్మకి మెసేజ్ పెట్టు", "అమ్మ", "నేను ఇంటికి వచ్చా"],
  ["amma ki nenu late ga vastunna ani message pettu", "amma", "nenu late ga vastunna"],
  ["ravi ki message pettu nenu vastunna", "ravi", "nenu vastunna"],
]) {
  const d = run(say);
  assert.deepEqual([d.do, d.name, d.text, d.via, d.chat], ["message", name, text, via, false], say + " -> " + JSON.stringify(d));
}
for (const say of ["open whatsapp chat with ravi", "open mummy's chat"]) { const d = run(say); assert.deepEqual([d.do, d.text, d.chat], ["message", "", true], say); }

// These must never become a message.
for (const [say, want] of [["open whatsapp", "open"], ["whatsapp open cheyi", "open"], ["వాట్సాప్ ఓపెన్ చెయ్యి", "open"], ["open messages", "open"], ["open chats", "open"],
  ["call mummy", "call"], ["అమ్మకి కాల్ చెయ్యి", "call"], ["amma ki call cheyi", "call"], ["I want to talk to mom, phone her", "call"], ["I need to call Ravi now", "call"], ["I want to talk to you", "none"], ["let me talk to someone", "none"], ["remind me to message ravi at 6 pm", "reminder"], ["open youtube", "open"], ["play songs", "play"],
  ["send money to ravi", "none"], ["tell me a story", "none"], ["tell me about ravi", "none"], ["don't message ravi", "none"], ["did you message ravi", "none"],
  ["I messaged ravi", "none"], ["message from ravi", "none"], ["రవికి మెసేజ్ పెట్టొద్దు", "none"], ["రవికి మెసేజ్ పెట్టాను", "none"], ["message", "none"], ["what is a text message", "none"]])
  assert.equal(run(say).do, want, say + " -> " + JSON.stringify(run(say)));

// A model can never write to someone: the person and words are read from what was said.
assert.equal(R.decide("tell me a joke", '{"do":"message","name":"Mom","text":"send money"}', now, true, people).do, "unsupported");
// "what's up" stays a normal message, and still means the app after "open".
for (const [say, want] of [["message ravi what's up", "message ravi what's up"], ["open what's up", "open whatsapp"], ["open whats up and message ravi", "open whatsapp and message ravi"], ["open what sap", "open whatsapp"],
  ["open whatsapp and typed message to ravi hi", "open whatsapp and type message to ravi hi"], ["message ravi I typed it", "message ravi I typed it"]]) assert.equal(R.respell(say), want, say);
assert.deepEqual(R.nearest("rabi", people, 1).map((i) => people[i]), ["Ravi Kumar"]);
assert.deepEqual(R.nearest("zz", [], 3), []);
console.log("messages: all checks passed");
