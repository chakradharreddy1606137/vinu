import test from "node:test";
import assert from "node:assert/strict";
import {
  numberIn,
  clean,
  decide,
  findApp,
  guess,
  isEcho,
  isNo,
  isStop,
  isYes,
  matchContacts,
  mayAct,
  messageIn,
  nameKey,
  nearest,
  parseTime,
  parseTimer,
  placeIn,
  respell,
  wake,
} from "../web/nlu.js";

test("wake word detects Prasamsa in English and Telugu, rejects unrelated names", () => {
  assert.deepEqual(wake("Prasamsa, call mummy"), { called: true, rest: "call mummy" });
  assert.deepEqual(wake("Hey Prasamsa open YouTube"), { called: true, rest: "open YouTube" });
  assert.deepEqual(wake("ప్రశంస, అమ్మకి కాల్ చెయ్యి"), { called: true, rest: "అమ్మకి కాల్ చెయ్యి" });
  assert.deepEqual(wake("call mummy Prasamsa"), { called: true, rest: "call mummy" });
  assert.equal(wake("Prashanth called me").called, false);
  assert.equal(wake("open whatsapp").called, false);
});

test("respell fixes common speech recognition mistakes", () => {
  assert.equal(respell("col mummy"), "call mummy");
  assert.equal(respell("open what sap"), "open whatsapp");
  assert.equal(respell("tarch on"), "torch on");
  assert.equal(respell("open you tube"), "open youtube");
  assert.equal(respell("wake me up to morrow at 6"), "wake me up tomorrow at 6");
});

test("parseTime parses English, Telugu script, and Tenglish times", () => {
  const afternoon = { hour: 15, minute: 0 };
  const night = { hour: 22, minute: 0 };

  assert.deepEqual(parseTime("alarm at 6", afternoon), { hour: 18, minute: 0, dayOffset: 0, guessed: true });
  assert.deepEqual(parseTime("alarm at 6", night), { hour: 6, minute: 0, dayOffset: 1, guessed: true });
  assert.deepEqual(parseTime("రేపు పొద్దున ఆరు గంటలకి అలారం పెట్టు", night), { hour: 6, minute: 0, dayOffset: 1, guessed: false });
  assert.deepEqual(parseTime("alarm at half past 6 tomorrow", night), { hour: 6, minute: 30, dayOffset: 1, guessed: true });
  assert.deepEqual(parseTime("repu edunnara ki alarm pettu", night), { hour: 7, minute: 30, dayOffset: 1, guessed: true });
  assert.deepEqual(parseTime("quarter to 8 pm", afternoon), { hour: 19, minute: 45, dayOffset: 0, guessed: false });
  assert.equal(parseTime("no time here", afternoon), null);
});

test("parseTimer handles hours, minutes, seconds, and half hour", () => {
  assert.deepEqual(parseTimer("set a timer for 5 minutes"), { seconds: 300, label: "5 minutes" });
  assert.deepEqual(parseTimer("timer for half an hour"), { seconds: 1800, label: "30 minutes" });
  assert.deepEqual(parseTimer("1 hour and 20 minutes timer"), { seconds: 4800, label: "1h 20m" });
  assert.deepEqual(parseTimer("10 nimishalu timer pettu"), { seconds: 600, label: "10 minutes" });
  assert.equal(parseTimer("what time is it"), null);
});

test("contact matching bridges English, Telugu, and family synonyms", () => {
  const people = ["Amma", "Ravi Kumar", "Priya", "Nanna"];
  assert.deepEqual(matchContacts("mummy", people), [0]);
  assert.deepEqual(matchContacts("అమ్మ", people), [0]);
  assert.deepEqual(matchContacts("dad", people), [3]);
  assert.deepEqual(matchContacts("ravi", people), [1]);
  assert.equal(nameKey("రవి"), "ravi");
  assert.deepEqual(nearest("Ravee", people, 1), [1]);
});

test("messageIn extracts recipient, message text, and channel in English and Telugu", () => {
  const people = ["Amma", "Ravi", "Sam"];
  assert.deepEqual(messageIn("message mummy saying I am late", people), { name: "mummy", text: "I am late", via: "whatsapp", chat: false });
  assert.deepEqual(messageIn("అమ్మకి లేట్ అవుతుంది అని మెసేజ్ పెట్టు", people), { name: "అమ్మ", text: "లేట్ అవుతుంది", via: "whatsapp", chat: false });
  assert.deepEqual(messageIn("open WhatsApp chat with Ravi", people), { name: "Ravi", text: "", via: "whatsapp", chat: true });
  assert.deepEqual(messageIn("text Sam on sms reaching now", people), { name: "Sam", text: "reaching now", via: "sms", chat: false });
  assert.equal(messageIn("I got a message from Ravi", people), null);
});

test("guess and decide validate actions and block LLM hallucinations", () => {
  const now = { hour: 21, minute: 0 };
  const people = ["Amma", "Ravi"];

  assert.equal(JSON.parse(guess("call mummy", people)).do, "call");
  assert.equal(JSON.parse(guess("torch on", people)).on, true);
  assert.equal(JSON.parse(guess("open YouTube", people)).app, "YouTube");
  assert.equal(guess("who won the match", people), null);

  // LLM cannot trigger a call to someone the user never mentioned.
  const spoofedCall = decide("hello there", { do: "call", name: "Ravi" }, now, true, people);
  assert.equal(spoofedCall.do, "unsupported");

  const validAlarm = decide("wake me up at 6 am", { do: "alarm" }, now, true, people);
  assert.equal(validAlarm.do, "alarm");
  assert.equal(validAlarm.confirm, true);

  const validApp = findApp("open PhonePe");
  assert.equal(validApp?.title, "PhonePe");
});

test("echo, yes/no, stop, and mayAct safety checks", () => {
  assert.equal(isYes("yes please"), true);
  assert.equal(isYes("avunu cheyi"), true);
  assert.equal(isYes("call Ravi"), false);
  assert.equal(isNo("no cancel"), true);
  assert.equal(isNo("వద్దు"), true);
  assert.equal(isStop("stop it"), true);
  assert.equal(isEcho("timer started for five", "Timer started for five minutes."), true);
  assert.equal(mayAct("tell me a joke"), false);
  assert.equal(mayAct("call dad"), true);
  assert.equal(clean("  hi\u200b there  "), "hi there");
});

test("whatsapp messages: the right person and the right words", () => {
  const people = [{ name: "Amma" }, { name: "Ravi Kumar" }];
  const wa = (name, text) => ({ name, text, via: "whatsapp", chat: false });
  for (const [say, want] of [
    ["send whatsapp to amma saying I am late", wa("amma", "I am late")],
    ["send a whatsapp message to amma saying I am late", wa("amma", "I am late")],
    ["whatsapp amma I am late", wa("amma", "I am late")],
    ["tell amma on whatsapp that I am late", wa("amma", "I am late")],
    ["amma ki whatsapp lo late avutundi ani cheppu", wa("amma", "late avutundi")],
    ["అమ్మకి వాట్సాప్ లో లేట్ అవుతుంది అని పంపు", wa("అమ్మ", "లేట్ అవుతుంది")],
  ]) {
    const got = messageIn(say, people.map((p) => p.name));
    assert.ok(got, say);
    assert.deepEqual({ ...got, name: got.name.toLowerCase(), chat: Boolean(got.chat) }, want, say);
  }
});

test("Google Maps is not Apple Maps", () => {
  assert.equal(findApp("open google maps").url, "comgooglemaps://");
  assert.equal(findApp("గూగుల్ మ్యాప్స్ తెరువు").title, "Google Maps");
  assert.equal(findApp("open maps").url, "maps://");
});

test("the place in a request for directions", () => {
  assert.equal(placeIn("navigate to charminar"), "charminar");
  assert.equal(placeIn("take me to the airport on google maps"), "airport");
  assert.equal(placeIn("directions to Hitech City"), "Hitech City");
  assert.equal(placeIn("charminar ki daari chupinchu"), "charminar");
  assert.equal(placeIn("చార్మినార్‌కి దారి చూపించు").replace(/\u200c/g, ""), "చార్మినార్");
  for (const no of ["take me to my notes", "take me to youtube", "open google maps", "call amma"]) assert.equal(placeIn(no), null, no);
});

test("a phone number can be called directly", () => {
  for (const [said, digits] of [["call 9876543210", "9876543210"], ["call 98765 43210", "9876543210"], ["dial 100", "100"],
    ["call +91 98765 43210", "+919876543210"], ["call +91 987 654 3210", "+919876543210"], ["9876543210 కి కాల్ చెయ్", "9876543210"]]) {
    const d = decide(said, guess(said), { hour: 21, minute: 0 }, true, []);
    assert.equal(d.do, "call", said + " " + JSON.stringify(d));
    assert.equal(numberIn(d.name), digits, said);
  }
  // A number that was never said must not be called.
  assert.notEqual(decide("call amma", { do: "call", name: "9876543210" }, { hour: 21, minute: 0 }, true, []).name, "9876543210");
  for (const no of ["amma", "12", "", "ravi 2", "1234567890123456"]) assert.equal(numberIn(no), null, no);
});
