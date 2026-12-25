/**
 * Prasamsa Bilingual NLU & Safety Gate (English + Telugu + Tenglish).
 * Runs identically in the browser PWA and in Node.js tests.
 */

const HOURS = [
  [1, "ఒంటి|ఒకటి|ఒకట", "okati|onti|one"],
  [2, "రెండు|రెండ", "rendu|two"],
  [3, "మూడు|మూడ", "moodu|mudu|three"],
  [4, "నాలుగు|నాలుగ", "nalugu|naalugu|four"],
  [5, "ఐదు|ఐద|అయిదు|అయిద", "aidu|ayidu|five"],
  [6, "ఆరు|ఆర", "aaru|aru|six"],
  [7, "ఏడు|ఏడ", "edu|yedu|eedu|seven"],
  [8, "ఎనిమిది|ఎనిమిద", "enimidi|eight"],
  [9, "తొమ్మిది|తొమ్మిద", "tommidi|thommidi|nine"],
  [10, "పది|పద", "padi|ten"],
  [11, "పదకొండు|పదకొండ", "padakondu|eleven"],
  [12, "పన్నెండు|పన్నెండ", "pannendu|twelve"],
];

const MINUTES = [
  [25, "ఇరవై ఐదు", "twenty five|iravai aidu"],
  [35, "ముప్పై ఐదు", "thirty five|muppai aidu"],
  [45, "నలభై ఐదు", "forty five|nalabhai aidu"],
  [55, "యాభై ఐదు", "fifty five|yabhai aidu"],
  [15, "పదిహేను", "padihenu|fifteen"],
  [20, "ఇరవై", "iravai|twenty"],
  [30, "ముప్పై", "muppai|thirty"],
  [40, "నలభై", "nalabhai|forty"],
  [50, "యాభై", "yabhai|fifty"],
  [10, "పది", "padi|ten"],
  [5, "ఐదు|అయిదు", "aidu|five"],
];

const NUMBER_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  fifteen: 15, twenty: 20, thirty: 30, forty: 40, "forty-five": 45, "forty five": 45, fifty: 50, sixty: 60,
  okati: 1, rendu: 2, moodu: 3, nalugu: 4, aidu: 5, aaru: 6, edu: 7, enimidi: 8, tommidi: 9, padi: 10,
};

function buildTable(list) {
  const map = {};
  const words = [];
  for (const [val, te, en] of list) {
    for (const word of `${te}|${en}`.split("|")) {
      map[word] = val;
      words.push(word);
    }
  }
  words.sort((a, b) => b.length - a.length);
  return { map, any: `(\\d{1,2}|${words.join("|")})` };
}

const H = buildTable(HOURS);
const M = buildTable(MINUTES);
const valOf = (t, word) => (/^\d+$/.test(word) ? parseInt(word, 10) : t.map[word]);

export function clean(sentence) {
  return String(sentence ?? "")
    .replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, "")
    .replace(/<\|/g, " ")
    .replace(/[\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 400);
}

export function norm(sentence) {
  return (
    " " +
    clean(sentence)
      .toLowerCase()
      .replace(/([ap])\.\s?m\b\.?/g, "$1m")
      .replace(/(\d)\.(\d\d)/g, "$1:$2")
      .replace(/[-,.!?;"'’]/g, " ")
      .replace(/\s+/g, " ")
      .trim() +
    " "
  );
}

function partOfDay(s) {
  if (/ఉదయ|పొద్దు|ప్రొద్దు|తెల్లవారు|\b(udaya\w*|poddu\w*|tellavaru\w*|morning)\b|\d ?am\b|\bam\b/.test(s)) return "am";
  if (/మధ్యాహ్న|\b(madhyah?na\w*|afternoon)\b/.test(s)) return "noon";
  if (/సాయంత్ర|సాయంకాల|\b(sa+yant\w*|sayamt\w*|evening)\b/.test(s)) return "pm";
  if (/రాత్రి|\b(ra+tri\w*|night|tonight)\b/.test(s)) return "night";
  if (/\d ?pm\b|\bpm\b/.test(s)) return "pm";
  return null;
}

function rawTime(s) {
  let m;
  if ((m = s.match(/ (\d{1,2}):(\d{2})/))) return [+m[1], +m[2]];
  if (/\bmidnight\b|అర్ధరాత్రి|అర్థరాత్రి|ardharatri/.test(s)) return [0, 0, true];
  if (/\b(12|twelve)? ?noon\b|మధ్యాహ్నం పన్నెండు/.test(s)) return [12, 0, true];
  if ((m = s.match(new RegExp(` half past ${H.any} `)))) return [valOf(H, m[1]), 30];
  if ((m = s.match(new RegExp(` (?:a )?(quarter|${M.any.slice(1, -1)}) (?:minutes )?(past|to) ${H.any} `)))) {
    const add = m[1] === "quarter" ? 15 : valOf(M, m[1]);
    const hour = valOf(H, m[3]);
    return m[2] === "past" ? [hour, add] : [hour === 1 ? 12 : hour - 1, 60 - add];
  }
  if ((m = s.match(new RegExp(` ${H.any}(?:ు|ి)?(?:న్నర|nnara)`)))) return [valOf(H, m[1]), 30];
  if ((m = s.match(new RegExp(` ${H.any}(?:ు|ి)?ంబావు`)))) return [valOf(H, m[1]), 15];
  if ((m = s.match(new RegExp(` (?:పావు తక్కువ|pavu takkuva) ${H.any}`)))) {
    const h = valOf(H, m[1]);
    return [h === 1 ? 12 : h - 1, 45];
  }
  if ((m = s.match(new RegExp(` ${H.any} ?(?:గంట|gant)[^ ]*(?: (?:మీద |mida )?${M.any} ?(?:నిమిష|nimish))?`)))) {
    return [valOf(H, m[1]), m[2] ? valOf(M, m[2]) : 0];
  }
  if ((m = s.match(new RegExp(` ${H.any}(?:ు|ి)?ంటికి`)))) return [valOf(H, m[1]), 0];
  if ((m = s.match(new RegExp(` ${H.any} ${M.any} (?:am |pm |in the |at night|tonight|today|tomorrow|$)`)))) {
    return [valOf(H, m[1]), valOf(M, m[2])];
  }
  if ((m = s.match(new RegExp(` ${H.any} ?(?:am|pm|o ?clock) `)))) return [valOf(H, m[1]), 0];
  if ((m = s.match(new RegExp(` (?:at|for|by|around) ${H.any} ${M.any} `)))) return [valOf(H, m[1]), valOf(M, m[2])];
  if ((m = s.match(new RegExp(` (?:at|for|by|around) ${H.any} `)))) return [valOf(H, m[1]), 0];
  if ((m = s.match(new RegExp(` ${H.any}(?:కి|కు| ki| ku) `)))) return [valOf(H, m[1]), 0];
  if ((m = s.match(new RegExp(` ${H.any} (?:in the|at night|tonight|tomorrow) ?`)))) return [valOf(H, m[1]), 0];
  return null;
}

export function parseTime(sentence, now) {
  const s = norm(sentence);
  const raw = rawTime(s);
  if (!raw || raw[0] > 23 || raw[1] > 59) return null;
  let [hour, minute] = raw;
  const part = partOfDay(s);
  let guessed = false;
  if (!raw[2] && hour >= 1 && hour <= 12) {
    if (part === "am") hour %= 12;
    else if (part === "noon") hour = hour <= 6 ? hour + 12 : hour;
    else if (part === "pm") hour = hour === 12 ? 12 : hour + 12;
    else if (part === "night") hour = hour === 12 ? 0 : hour <= 4 ? hour : hour + 12;
    else guessed = true;
  }
  let later = /ఎల్లుండి|\bellundi\b|day after tomorrow/.test(s) ? 2 : /రేపు|\b(repu|tomorrow)\b/.test(s) ? 1 : 0;
  const nowMinutes = now.hour * 60 + now.minute;
  if (guessed && later === 0 && hour * 60 + minute <= nowMinutes && hour < 12 && (hour + 12) * 60 + minute > nowMinutes) {
    hour += 12;
  }
  if (later === 0 && hour * 60 + minute <= nowMinutes) later = 1;
  return { hour, minute, dayOffset: later, guessed };
}

export function parseTimer(sentence) {
  const s = norm(sentence);
  if (!/\b(timer|countdown)\b|టైమర్/.test(s)) return null;
  if (/one and a half hours?|(?:an|one|1) hour and a half/.test(s)) return { seconds: 5400, label: "1 hour 30 minutes" };
  if (/half an hour|అరగంట|araganta/.test(s)) return { seconds: 1800, label: "30 minutes" };
  let m;
  if ((m = s.match(/(\d+|an?|one) hours? (?:and )?(\d+) minutes?/))) {
    const hrs = /^\d+$/.test(m[1]) ? Number(m[1]) : 1;
    const mins = Number(m[2]);
    return { seconds: hrs * 3600 + mins * 60, label: `${hrs}h ${mins}m` };
  }
  const numToken = `(\\d+|${Object.keys(NUMBER_WORDS).join("|")})`;
  if ((m = s.match(new RegExp(`(?:an?|${numToken}) ?(hours?|hrs?|minutes?|mins?|nimishal\\w*|seconds?|secs?|గంటల?|నిమిషాల?|సెకన్ల?)`)))) {
    const rawNum = m[1] ? (NUMBER_WORDS[m[1]] ?? Number(m[1])) : 1;
    if (!Number.isFinite(rawNum) || rawNum <= 0) return null;
    const unit = m[2];
    const mult = /^(h|గంట)/.test(unit) ? 3600 : /^(m|n|నిమిష)/.test(unit) ? 60 : 1;
    const unitWord = mult === 3600 ? "hour" : mult === 60 ? "minute" : "second";
    return { seconds: rawNum * mult, label: `${rawNum} ${unitWord}${rawNum === 1 ? "" : "s"}` };
  }
  return null;
}

const APPS = [
  ["youtube_music", "YouTube Music", "youtubemusic://", "youtubemusic|యూట్యూబ్మ్యూజిక్"],
  ["youtube", "YouTube", "youtube://", "youtube|యూట్యూబ్"],
  ["chatgpt", "ChatGPT", "chatgpt://", "chatgpt|చాట్జీపీటీ"],
  ["whatsapp", "WhatsApp", "whatsapp://", "whatsapp|watsapp|వాట్సాప్|వాట్సప్|వాట్సాప|వాట్సప|chats|చాట్స్"],
  ["messages", "Messages", "sms:", "messages|message|మెసేజ్"],
  ["instagram", "Instagram", "instagram://", "instagram|insta|ఇన్స్టా"],
  ["googlemaps", "Google Maps", "comgooglemaps://", "googlemap|గూగుల్మ్యాప్"],
  ["maps", "Maps", "maps://", "maps|map|మ్యాప్"],
  ["camera", "Camera", "camera://", "camera|కెమెరా|కెమెర"],
  ["photos", "Photos", "photos-redirect://", "photos|photo|gallery|ఫోటో|గ్యాలరీ"],
  ["spotify", "Spotify", "spotify://", "spotify|స్పాటిఫై|స్పాటిఫ"],
  ["music", "Apple Music", "music://", "applemusic|music|మ్యూజిక్"],
  ["telegram", "Telegram", "tg://", "telegram|టెలిగ్రామ్"],
  ["linkedin", "LinkedIn", "linkedin://", "linkedin|లింక్డ్"],
  ["facebook", "Facebook", "fb://", "facebook|ఫేస్బుక్"],
  ["snapchat", "Snapchat", "snapchat://", "snapchat|స్నాప్చాట్"],
  ["gmail", "Gmail", "googlegmail://", "gmail|జీమెయిల్"],
  ["phonepe", "PhonePe", "phonepe://", "phonepe|phonepay|ఫోన్పే"],
  ["gpay", "Google Pay", "tez://", "googlepay|gpay|జీపే"],
  ["paytm", "Paytm", "paytm://", "paytm|పేటీఎం"],
  ["swiggy", "Swiggy", "swiggy://", "swiggy|స్విగ్గీ"],
  ["zomato", "Zomato", "zomato://", "zomato|జొమాటో"],
  ["uber", "Uber", "uber://", "uber|ఉబర్"],
  ["calendar", "Calendar", "calshow://", "calendar|క్యాలెండర్"],
  ["shortcuts", "Shortcuts", "shortcuts://", "shortcuts|షార్ట్కట్స్"],
  ["settings", "Settings", "app-settings:", "settings|సెట్టింగ్"],
  ["notes", "Notes", "mobilenotes://", "notes|note|నోట్స్"],
  ["reminders", "Reminders", "x-apple-reminderkit://", "reminders|reminder|రిమైండర్"],
  ["calculator", "Calculator", "calc://", "calculator|క్యాలిక్యులేటర్"],
  ["clock", "Clock", "clock-alarm://", "clock|క్లాక్"],
];

export function findApp(text) {
  const t = norm(text).replace(/ /g, "");
  for (const [id, title, url, pattern] of APPS) {
    if (pattern.split("|").some((w) => t.includes(w))) {
      return { id, title, url };
    }
  }
  return null;
}

const CONSONANTS = {
  "క": "k", "ఖ": "k", "గ": "g", "ఘ": "g", "ఙ": "n", "చ": "c", "ఛ": "c", "జ": "j", "ఝ": "j", "ఞ": "n",
  "ట": "t", "ఠ": "t", "డ": "d", "ఢ": "d", "ణ": "n", "త": "t", "థ": "t", "ద": "d", "ధ": "d", "న": "n",
  "ప": "p", "ఫ": "p", "బ": "b", "భ": "b", "మ": "m", "య": "y", "ర": "r", "ఱ": "r", "ల": "l", "ళ": "l",
  "వ": "v", "శ": "s", "ష": "s", "స": "s", "హ": "h",
};
const VOWELS = {
  "అ": "a", "ఆ": "a", "ఇ": "i", "ఈ": "i", "ఉ": "u", "ఊ": "u", "ఋ": "ru",
  "ఎ": "e", "ఏ": "e", "ఐ": "ai", "ఒ": "o", "ఓ": "o", "ఔ": "au",
};
const SIGNS = {
  "ా": "a", "ి": "i", "ీ": "i", "ు": "u", "ూ": "u", "ృ": "ru",
  "ె": "e", "ే": "e", "ై": "ai", "ొ": "o", "ో": "o", "ౌ": "au", "్": "",
};

export function nameKey(name) {
  let out = "";
  const s = clean(name).toLowerCase();
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (CONSONANTS[c]) out += CONSONANTS[c] + (s[i + 1] in SIGNS ? "" : "a");
    else if (c in VOWELS) out += VOWELS[c];
    else if (c in SIGNS) out += SIGNS[c];
    else if (c === "ం") out += "n";
    else if (/[a-z ]/.test(c)) out += c;
  }
  return out
    .replace(/ch/g, "c")
    .replace(/ph|f/g, "p")
    .replace(/w/g, "v")
    .replace(/x/g, "ks")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/([kgcjtdbs])h/g, "$1")
    .replace(/([a-z])\1+/g, "$1")
    .trim();
}

const FAMILY = [
  ["amma", "mom", "mother", "mummy", "mum", "mama", "మమ్మీ", "మమ్మి", "అమ్మ"],
  ["nana", "nanna", "dad", "father", "daddy", "papa", "డాడీ", "డాడి", "నాన్న"],
  ["aka", "akka", "sister", "sis", "అక్క"],
  ["ana", "anna", "anaya", "annayya", "brother", "bro", "అన్న", "అన్నయ్య"],
  ["celi", "chelli", "celelu", "చెల్లి"],
  ["tamudu", "thammudu", "తమ్ముడు"],
].map((g) => g.map(nameKey));

export function matchContacts(name, contacts) {
  const key = nameKey(name).replace(/(ki|ku|to)$/, (end) => (/ /.test(name) ? "" : end)).trim();
  if (!key) return [];
  let keys = [key];
  for (const group of FAMILY) {
    if (group.includes(key)) keys = keys.concat(group);
  }
  const scored = [];
  contacts.forEach((contact, index) => {
    const full = nameKey(contact);
    const words = full.split(" ");
    let best = 0;
    for (const k of keys) {
      if (full === k) best = Math.max(best, 3);
      else if (words.includes(k)) best = Math.max(best, 2);
      else if (k.length >= 4 && words.some((w) => w.startsWith(k))) best = Math.max(best, 1);
    }
    if (best) scored.push([best, index]);
  });
  const top = scored.reduce((a, b) => Math.max(a, b[0]), 0);
  return scored.filter((x) => x[0] === top).map((x) => x[1]);
}

function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let corner = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = Math.min(above + 1, row[j - 1] + 1, corner + (a[i - 1] === b[j - 1] ? 0 : 1));
      corner = above;
    }
  }
  return row[b.length];
}

export function nearest(name, contacts, count = 3) {
  const key = nameKey(name);
  return contacts
    .map((c, i) => [
      Math.min(...nameKey(c).split(" ").map((w) => distance(key, w) / Math.max(key.length, w.length, 1))),
      i,
    ])
    .sort((a, b) => a[0] - b[0])
    .slice(0, count)
    .map((x) => x[1]);
}

// A typed or spoken phone number, such as "98765 43210" or "100", as plain digits
export function numberIn(name) {
  const s = String(name || "").trim();
  const digits = s.replace(/[^\d+]/g, "");
  return /^\+?[\d\s()-]+$/.test(s) && /^\+?\d{3,15}$/.test(digits) ? digits : null;
}

function wasSaid(name, sentence) {
  const number = numberIn(name);
  if (number) return sentence.replace(/[^\d+]/g, "").includes(number);
  const key = nameKey(name);
  const said = " " + nameKey(sentence);
  let keys = [key];
  for (const group of FAMILY) {
    if (key.split(" ").some((w) => group.includes(w))) keys = keys.concat(group);
  }
  return keys.some((k) => k.split(" ").some((w) => w.length >= 2 && said.includes(" " + w.slice(0, 4))));
}

const WA = "(?:whats ?app|వాట్సాప్|వాట్సప్)";
const MSG = "(?:మెసేజ్|మెసేజి|message|msg|sms)";
const TO = "(?:కి|కు|ki|ku)";
const DOIT = "(?:pettu|cheyi|cheyyi|chey|pampu|pampinchu|type|raayi|పెట్టు|చెయ్యి|చేయి|పంపు|పంపించు|టైప్|రాయి)";
const rx = (source) => new RegExp(source, "i");

export function messageIn(sentence, people) {
  let said = clean(sentence).replace(/^(?:(?:please|can you|could you|will you|just)\s+)+/i, "");
  const known = (name) => Boolean(name && matchContacts(name, people || []).length > 0);
  const CHAN = `(?:${WA}|sms|imessage|text message)`;
  const tidy = (text) =>
    text
      .replace(rx(`^\\s*(?:(?:on|in|through|via|using)\\s+)?${CHAN}\\s*(?:lo\\b|లో)?`), "")
      .replace(rx(`\\s+(?:on|in|through|via|using)\\s+${CHAN}[.!]*\\s*$`), "")
      .replace(/^[\s,:.-]*(?:(?:saying|that says|and say|and tell (?:him|her|them)|telling (?:him|her|them)|that)(?=[\s,:]|$))?[\s,:-]*/i, "")
      .replace(/\s+(?:అని|ani)[.!]*$/i, "")
      .trim();

  const made = (name, text, chat = false) => {
    const cleanName = String(name || "").replace(/^(?:(?:to|my|మా)\s+)+/i, "").replace(/[,.!?:]+/g, " ").replace(/\s+/g, " ").trim();
    const cleanText = tidy(text || "");
    const frame = cleanText ? clean(sentence).replace(cleanText, " ") : clean(sentence);
    return { name: cleanName, text: cleanText, via: /\b(sms|imessage|text message)\b/i.test(frame) ? "sms" : "whatsapp", chat: Boolean(chat) };
  };

  const split = (rest, mustKnow = false) => {
    const words = rest.replace(/^(?:(?:to|for|my)\s+)+/i, "").trim().split(/\s+/).filter(Boolean);
    for (let n = Math.min(4, words.length); n > 0; n--) {
      const candidate = words.slice(0, n).join(" ").replace(/[,.!?:]+$/, "");
      if (!/[,:]/.test(candidate) && known(candidate)) return made(candidate, words.slice(n).join(" "));
    }
    if (mustKnow) return null;
    const m = words.join(" ").match(/^(.{1,40}?)[\s,]+(?:saying|that says|and say|that)(?:[\s,:]+(.*))?$/i);
    if (m && m[1].split(" ").length <= 3) return made(m[1], m[2]);
    if (!words.length || rx(`^(?:${DOIT}|on|in|saying|and)$`).test(words[0])) return made("", "");
    if (/^(from|came|is|was|has|have|vachindi|a|the|me|it)$/i.test(words[0])) return null;
    return made(words[0], words.slice(1).join(" "));
  };

  let m;
  if (
    ((m = said.match(rx("^open (?:the |my )?(?:whats ?app )?chat (?:with|of) (.{1,40})$"))) ||
      (m = said.match(/^open (.{1,40}?)(?:'s|’s)? chat$/i))) &&
    known(m[1].replace(/[.!?]+$/, ""))
  ) {
    return made(m[1], "", true);
  }

  const inner = said.replace(
    rx(`^(?:(?:open|launch|go to|on|in)\\s+)?${WA}(?:\\s*(?:లో|ఓపెన్ చేసి|తెరిచి)|\\s+(?:lo|open chesi))?[\\s,]+(?:(?:and|then)\\s+)*(?=\\S)`),
    ""
  );
  const lead = inner !== said;
  said = inner;

  if ((m = said.match(rx(`^((?:type|send|write|drop|leave)\\s+)?((?:a|an|the|one|my|new|quick)\\s+)*(?:(?:whats ?app|text)\\s+)?(?:message|msg|sms)(?![a-z])(?:\\s+(?:on|in)\\s+${WA})?(.*)$`)))) {
    if (!m[3].trim() && !m[1] && !lead) return null;
    return split(m[3].replace(/^[\s,:]+/, ""));
  }
  if ((m = said.match(rx(`^(?:type|send|write|drop|leave)\\s+(?:(?:a|an|the|one|my|new|quick)\\s+)*${WA}(?:\\s+to)?\\s+(.+)$`)))) return split(m[1]);
  if ((m = said.match(rx(`^(?:type|write|say|send)\\s+(.+)\\s+to\\s+(.{1,40}?)(\\s+(?:on|in)\\s+${WA})?[.!]*$`))) && known(m[2]) && (lead || m[3] || !/^send/i.test(said))) {
    return made(m[2], m[1]);
  }
  if ((m = said.match(/^(?:text|tell|ping)\s+(.+)$/i))) {
    const res = split(m[1], true);
    return res && (res.text || !/^tell/i.test(said)) ? res : null;
  }
  if (lead && (m = split(said, true))) return m;

  if (/(?:ొద్దు|వద్దు|vaddu|oddu)[.!]*$/i.test(said)) return null;
  const who = "((?:\\S+\\s){0,2}\\S+?)";
  const person = `^${who}\\s?${TO}\\s+`;
  const inWa = `(?:${WA}\\s*(?:lo\\s|లో\\s)?\\s*)?`;
  if ((m = said.match(rx(`${person}${inWa}(?:(?:ఒక|oka)\\s+)?(?:${MSG}|${WA}(?=\\s+${DOIT}))(?:\\s+${DOIT}(?=[\\s,.!]|$))*[\\s,:.!]*(.*)$`)))) {
    if (/^(?:పెట్ట|చేశ|చేసా|పంపా|pett|ches|pamp)\S*$/i.test(m[2])) return null;
  } else if ((m = said.match(rx(`^(.+?)\\s+(?:అని|ani)\\s+${who}\\s?${TO}\\s+${inWa}${MSG}`)))) {
    m = [m[0], m[2], m[1]];
  } else {
    m =
      said.match(rx(`${person}${WA}\\s*(?:lo|లో)?\\s+(.+?)\\s+(?:అని|ani)\\s+(?:${DOIT}|cheppu|చెప్పు)[.!]*$`)) ||
      said.match(rx(`${person}(.+?)\\s+(?:అని|ani)\\s+(?:.*\\s)?(?:${MSG}|${WA})`)) ||
      said.match(rx(`${person}(.+?)\\s+${MSG}(?:\\s+${DOIT})+[.!]*$`));
  }
  return m ? made(m[1], m[2]) : null;
}

const W = {
  alarm: /అలారం|అలారమ్|లేపు|లేపవా|\b(alarm|alaram|wake me|get me up|lepu)\b/,
  remind: /గుర్తు|రిమైండ|మర్చిపో|\b(remind\w*|gurtu\w*|don t let me forget)\b/,
  torch: /టార్చ్|టార్చి|లైట్|ఫ్లాష్|\b(torch|flash ?light|lights?|lite)\b/,
  off: /ఆఫ్|ఆపు|ఆపె|ఆపే|ఆర్పు|ఆర్పె|ఆర్పే|అక్కర్లే|వద్దు|\b(off|stop|aapu|apu|aapey\w*|aarpu|vaddu|don t need|no longer)\b/,
  on: /ఆన్|వెయ్యి|వేయి|వెలిగించు|కావాలి|\b(on|veyyi|veyi|veliginchu)\b/,
  open: /తెరువు|తెరిచి|తెరవ|తెరచి|ఓపెన్|\b(open|launch|start|take me to|show me|go to|teruvu|terav\w*)\b/,
  call: /కాల్|ఫోన్|మాట్లాడాలి|\b(call|phone|ring|dial|matladali|talk to|speak to)\b/,
  not: /వద్దు|\b(don t|do not|dont|never|vaddu)\b/,
  song: /పాట|సాంగ్|\b(songs?|music|pa+ta(lu)?)\b/,
  play: /ప్లే|\bplay\b/,
  put: /పెట్టు|వెయ్యి|వేయి|వినిపించు|\b(pettu|veyyi|veyi|put on|start)\b/,
  past: /నిన్న|చేశా|చేసింది|చేసారు|చేశారు|కొన్నా|\b(called|rang|yesterday|ninna|chesanu|chesindi|chesadu)\b/,
};

const TEXT = {
  te: {
    cannot: "అది నేను చేయలేను.", when: "ఎన్ని గంటలకి?", who: "ఎవరికి కాల్ చేయాలి?",
    noapp: "ఆ యాప్ నేను తెరవలేను.", play: "ప్లే చేస్తున్నాను: ", on: "టార్చ్ ఆన్ చేశాను.",
    off: "టార్చ్ ఆఫ్ చేశాను.", okay: "సరే.", empty: "మళ్ళీ చెప్పండి.",
  },
  en: {
    cannot: "I can't do that one.", when: "What time?", who: "Who should I call?",
    noapp: "I can't open that app.", play: "Playing ", on: "Torch is on.",
    off: "Torch is off.", okay: "Okay.", empty: "Please say that again.",
  },
};

function clockStr(t) {
  const h = t.hour % 12 || 12;
  const m = String(t.minute).padStart(2, "0");
  return `${h}:${m} ${t.hour < 12 ? "AM" : "PM"}`;
}

function dayWord(t, te) {
  if (te) return ["ఈ రోజు", "రేపు", "ఎల్లుండి"][t.dayOffset];
  return ["today", "tomorrow", "the day after tomorrow"][t.dayOffset];
}

function wantsSong(s) {
  return !W.off.test(s) && !W.not.test(s) && !W.past.test(s) && (W.play.test(s) || (W.song.test(s) && W.put.test(s)));
}

function songIn(sentence) {
  const app = findApp(sentence);
  const site = app && (app.id === "spotify" || (app.id === "music" && /apple|యాపిల్/i.test(sentence))) ? app.id : "youtube";
  let query = " " + clean(sentence).replace(/[,.!?]+/g, " ").replace(/\s+/g, " ") + " ";
  query = query
    .replace(/ (please|can you|open|launch|and|then|play|put on|start|pettu|veyyi|veyi|cheyi|chey|lo|in|on|from|me|for me|a|the|some|youtube|spotify|apple music)(?= )/gi, "")
    .replace(/ (యూట్యూబ్|స్పాటిఫై|ఓపెన్|తెరిచి|తెరువు|ప్లే|పెట్టు|వెయ్యి|వేయి|వినిపించు|చేసి|చెయ్యి|చేయి|లో|ఒక|కొన్ని)(లో)?(?= )/g, "")
    .trim();
  return { site, query: query || "songs" };
}

export function decide(sentence, reply, now, english = true, people = []) {
  const s = norm(sentence);
  const te = !english && /[\u0c00-\u0c7f]/.test(s);
  const t = te ? TEXT.te : TEXT.en;
  const lang = te ? "te" : "en";
  const out = (kind, say, more = {}) => ({ do: kind, say, confirm: false, lang, ...more });

  if (!s.trim()) return out("ask", t.empty);
  let got = null;
  try {
    got = typeof reply === "string" ? JSON.parse(reply) : reply;
  } catch {
    got = null;
  }
  if (!got || typeof got !== "object") return out("chat", t.empty);
  let kind = got.do;

  if (kind === "message") {
    const note = messageIn(sentence, people);
    return note ? out("message", "", note) : out("unsupported", t.cannot);
  }
  if (kind === "reminder" && !W.remind.test(s) && W.alarm.test(s)) kind = "alarm";
  if (kind === "alarm" && !W.alarm.test(s) && W.remind.test(s)) kind = "reminder";

  if (kind === "alarm" || kind === "reminder") {
    if (!W[kind === "alarm" ? "alarm" : "remind"].test(s)) return out("unsupported", t.cannot);
    const time = parseTime(sentence, now);
    if (!time) return out("ask", t.when);
    const when = `${dayWord(time, te)} ${clockStr(time)}`;
    if (kind === "alarm") {
      return out("alarm", te ? `${when} కి అలారం పెట్టనా?` : `Set an alarm for ${when}?`, { time, confirm: true });
    }
    let text = typeof got.text === "string" ? got.text.trim() : "";
    const words = norm(text).trim().split(" ");
    const own = words.filter((w) => s.includes(" " + w.slice(0, 4))).length;
    if (!text || own * 2 < words.length) text = clean(sentence);
    return out("reminder", te ? `${when} కి గుర్తు చేయనా: ${text}?` : `Remind you ${when}: ${text}?`, { time, text, confirm: true });
  }
  if (kind === "torch") {
    if (!W.torch.test(s)) return out("unsupported", t.cannot);
    const on = W.off.test(s) ? false : W.on.test(s) ? true : got.on === true;
    return out("torch", on ? t.on : t.off, { on });
  }
  if ((kind === "play" || kind === "open" || kind === "call") && W.not.test(s)) return out("chat", t.okay, { done: true });
  if (kind === "play") {
    const song = wantsSong(s) ? songIn(sentence) : null;
    return song ? out("play", t.play + song.query + ".", song) : out("unsupported", t.cannot);
  }
  if (kind === "open") {
    if (!W.open.test(s) || W.past.test(s)) return out("unsupported", t.cannot);
    const app = findApp(sentence);
    if (!app) return out("unsupported", t.noapp);
    return out("open", te ? `${app.title} తెరుస్తున్నాను.` : `Opening ${app.title}.`, { app });
  }
  if (kind === "call") {
    if (!W.call.test(s) || W.past.test(s)) return out("unsupported", t.cannot);
    const name = typeof got.name === "string" ? got.name.trim() : "";
    if (!name || !wasSaid(name, sentence)) return out("ask", t.who);
    return out("call", te ? `${name} కి కాల్ చేయనా?` : `Call ${name}?`, { name, confirm: true });
  }
  const said = typeof got.reply === "string" && got.reply.trim() ? got.reply.trim() : t.cannot;
  return out("chat", said);
}

function answers(sentence, strong, weak) {
  const s = norm(sentence);
  const count = s.trim().split(" ").length;
  const action = [W.alarm, W.remind, W.torch, W.open, W.call, W.play].some((w) => w.test(s));
  if (strong.test(s)) return count <= (action ? 3 : 5);
  return weak.test(s) && !action && count <= 2;
}

export function isNo(sentence) {
  return answers(sentence, /వద్దు|కాదు|క్యాన్సిల్|\b(no|nope|don t|cancel|vaddu|kadu)\b/, /ఆపు|లేదు|\b(stop|aapu|ledu)\b/);
}

export function isYes(sentence) {
  const words = norm(sentence).trim().split(" ");
  const yes = /^(yes|yeah|yep|ok|okay|sure|avunu|sare|అవును|సరే|ఓకే)$/;
  const act = /^(cheyi|cheyyi|chey|pettu|call|do|go|చెయ్యి|చేయి|పెట్టు|కాల్)$/;
  const extra = /^(it|him|her|them|please|ahead|ప్లీజ్|now)$/;
  if (words.length > 4 || isNo(sentence)) return false;
  return (
    words.every((w) => yes.test(w) || act.test(w) || extra.test(w)) &&
    (words.some((w) => yes.test(w)) ||
      (words.length > 1 && /^(do it|go ahead)/.test(words.join(" "))) ||
      (words.length <= 2 && /^(cheyi|cheyyi|chey|pettu|చెయ్యి|చేయి|పెట్టు)$/.test(words[words.length - 1]) && !/^(call|కాల్)$/.test(words[0])))
  );
}

export function mayAct(sentence) {
  const s = norm(sentence);
  return [W.alarm, W.remind, W.torch, W.open, W.call, W.play, W.song].some((w) => w.test(s));
}

export function guess(sentence, people = []) {
  const s = norm(sentence);
  const said = clean(sentence).replace(/[,.!?]+/g, " ").replace(/\s+/g, " ").trim();
  if (/^ ?(who|what|why|how|when|where|did|does|is|are)\b/.test(s)) return null;
  if (messageIn(sentence, people)) return JSON.stringify({ do: "message" });
  if (W.remind.test(s)) {
    const text = said
      .replace(/^(please )?(can you )?(remind me|set a reminder|put a reminder|reminder)( to| that| for)?/i, " ")
      .replace(/(రిమైండర్|గుర్తు)\s*(పెట్టు|చెయ్యి|చేయి|చెయ్యవా|చేయవా)?|gurtu( cheyi| chey)?/gi, " ")
      .replace(/\b(today|tonight|tomorrow|morning|afternoon|evening|at night|in the|repu|ee roju|udayam|podduna|sayantram|ratri|madhyahnam)\b/gi, " ")
      .replace(/ఈ రోజు|రేపు|ఎల్లుండి|ఉదయం|పొద్దున్న?|మధ్యాహ్నం|సాయంత్రం|రాత్రి/g, " ")
      .replace(new RegExp(`\\b(?:at|by|for) (?:half past |quarter (?:past|to) )?${H.any}(?::\\d\\d)?(?: ${M.any})?(?: ?(?:am|pm|o ?clock))?(?= |$)`, "gi"), " ")
      .replace(new RegExp(`(^| )${H.any}(?::\\d\\d)?(?:న్నర|nnara)?(?: ?(?:గంట|gant)[^ ]*|కి|కు| ?(?:am|pm))(?: ${M.any} ?(?:నిమిష|nimish)[^ ]*)?(?= |$)`, "gi"), " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^to /i, "");
    return text ? JSON.stringify({ do: "reminder", text }) : null;
  }
  if (W.alarm.test(s)) return JSON.stringify({ do: "alarm" });
  if (W.past.test(s) || (W.not.test(s) && !W.off.test(s))) return null;
  if (wantsSong(s)) return JSON.stringify({ do: "play" });
  if (W.torch.test(s) && (W.off.test(s) || W.on.test(s))) return JSON.stringify({ do: "torch", on: !W.off.test(s) });
  if (W.open.test(s) && findApp(sentence)) return JSON.stringify({ do: "open", app: findApp(sentence).title });
  if (W.call.test(s)) {
    const m =
      said.match(/^(?:please )?(?:can you )?(?:make a call to|call to|call|phone|dial|ring up|ring)(?: my)? (.+)$/i) ||
      said.match(/^(?:i (?:want|need|have|would like)|i d like|let me) (?:to )?(?:talk to|speak to|speak with|call|phone|ring)(?: my)? (?!you\b|u\b|some|any|him\b|her\b|them\b)(\S+)/i) ||
      said.match(/^(.+?)\s?(?:కి|కు|తో|ki|ku|tho)\s(?=.*(?:కాల్|ఫోన్|మాట్లాడ|call|phone|matlad))/i);
    if (m && (numberIn(m[1]) || m[1].split(" ").length <= 3)) return JSON.stringify({ do: "call", name: m[1].replace(/ (please|now|from .*)$/i, "") });
  }
  return null;
}

export function respell(sentence) {
  return clean(sentence)
    .replace(/^(col|kol|cal|kal|caal|kaal|coll|cole|korl|cawl)(?= )/i, "call")
    .replace(/(^| )(col|kol|kaal|caal|coll)(?= (cheyi|chey|cheyyi|chesey|cheyandi)\b)/gi, "$1call")
    .replace(/\b(what|whats|what s|wats|wat|watts)[' ]?s? ?(sap|sapp|app|ap)\b(?!\w)/gi, "whatsapp")
    .replace(/^((?:please )?(?:open|launch|on|in) |.* (?:on|in) (?=\S+ ?up$))(what|whats|wats|wat)[' ]?s? ?up\b/i, "$1whatsapp")
    .replace(/^(opened|opens|opening)(?= )/i, "open")
    .replace(/^(played|plays)(?= )/i, "play")
    .replace(/^((?:.* (?:and|then) )?)(?:typed|types|typing|tight)(?= (?:a |the )?message\b)/i, "$1type")
    .replace(/\b(you|u) (tube|tub|tyub)\b/gi, "youtube")
    .replace(/\binsta gram\b/gi, "instagram")
    .replace(/\bto morrow\b/gi, "tomorrow")
    .replace(/\b(tarch|torj|tortch|touch light)\b/gi, "torch")
    .replace(/\bflash lite\b/gi, "flashlight");
}

export function isEcho(heard, spoken) {
  const own = norm(spoken);
  const words = norm(heard).trim().split(" ").filter(Boolean);
  const same = words.filter((w) => own.includes(` ${w} `) || (w.length > 4 && own.includes(" " + w.slice(0, 4)))).length;
  return words.length === 0 || same / words.length >= 0.5;
}

export function isStop(sentence) {
  return /^ (please )?(stop|stop it|quiet|enough|be quiet|shut up|ఆపు|ఆపేయ్|చాలు|aapu|chalu) $/.test(norm(sentence));
}

function isMyName(words) {
  const key = nameKey(words.join("")).replace(/ /g, "");
  return /^[pb].*s.*s/.test(key) && Math.min(distance(key, "prasansa"), distance(key, "prasamsa")) <= 2;
}

export function wake(sentence) {
  const words = clean(sentence).split(" ").filter(Boolean);
  const from = /^(hey|hi|hello|ok|okay|హే|హాయ్|హలో|ఓకే|ఏయ్)[,.!]*$/i.test(words[0] || "") ? 1 : 0;
  for (let n = 1; n <= 3 && from + n <= words.length; n++) {
    if (isMyName(words.slice(from, from + n))) {
      return { called: true, rest: words.slice(from + n).join(" ").replace(/^[\s,.!?:-]+/, "") };
    }
  }
  if (words.length > 1 && isMyName(words.slice(-1))) {
    return { called: true, rest: words.slice(0, -1).join(" ").replace(/[\s,]+$/, "") };
  }
  return { called: false, rest: words.join(" ") };
}

// The place in "navigate to Charminar" or "Charminar ki daari chupinchu".
export function placeIn(sentence) {
  const said = String(sentence || "").trim().replace(/[.!?]+$/, "");
  const m =
    said.match(/^(?:please\s+)?(?:navigate|directions?|route|(?:show|give|get)\s+(?:me\s+)?(?:the\s+)?(?:directions?|route|way))\s+to\s+(?:the\s+)?(.+)$/i) ||
    said.match(/^(?:please\s+)?(?:take|drive|guide)\s+me\s+to\s+(?:the\s+)?(.+)$/i) ||
    said.match(/^(.+?)\s?(?:కి|కు|\ski|\sku)\s+(?:దారి|రూట్|daari|dari|route|way)(?:\s+(?:చూపించు|చూపించండి|చూపు|చెప్పు|chupinchu|choopinchu|chupi|cheppu|pettu))?$/i);
  if (!m) return null;
  const place = m[1].replace(/\s+(?:on|in|using|with)\s+(?:google\s+)?maps?$/i, "").replace(/\s+please$/i, "").trim();
  if (!place || /^(?:my|the)?\s*(?:notes?|contacts?|settings|photos?|messages?|calendar|home ?screen)$/i.test(place)) return null;
  return findApp(place) && place.split(/\s+/).length === 1 ? null : place;
}
