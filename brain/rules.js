// The checks that sit between the LLM and the phone.
// The same file runs in the laptop test (Node), the web app and the native app (JavaScriptCore),
// so what is tested here is exactly what ships.
//
// The LLM only says WHICH action and the free text. This file reads the time from the
// user's own words, and refuses an action the user's words do not support.
var Rules = (function () {
  "use strict";

  // Telugu letters are not "word characters" to a JavaScript regex, so \b is used for English only.
  var HOURS = [
    [1, "ఒంటి|ఒకటి|ఒకట", "okati|onti|one"], [2, "రెండు|రెండ", "rendu|two"],
    [3, "మూడు|మూడ", "moodu|mudu|three"], [4, "నాలుగు|నాలుగ", "nalugu|naalugu|four"],
    [5, "ఐదు|ఐద|అయిదు|అయిద", "aidu|ayidu|five"], [6, "ఆరు|ఆర", "aaru|aru|six"],
    [7, "ఏడు|ఏడ", "edu|yedu|eedu|seven"], [8, "ఎనిమిది|ఎనిమిద", "enimidi|eight"],
    [9, "తొమ్మిది|తొమ్మిద", "tommidi|thommidi|nine"], [10, "పది|పద", "padi|ten"],
    [11, "పదకొండు|పదకొండ", "padakondu|eleven"], [12, "పన్నెండు|పన్నెండ", "pannendu|twelve"]
  ];
  var MINUTES = [
    [25, "ఇరవై ఐదు", "twenty five"], [35, "ముప్పై ఐదు", "thirty five"], [45, "నలభై ఐదు", "forty five"],
    [55, "యాభై ఐదు", "fifty five"], [15, "పదిహేను", "padihenu|fifteen"], [20, "ఇరవై", "iravai|twenty"],
    [30, "ముప్పై", "muppai|thirty"], [40, "నలభై", "nalabhai|forty"], [50, "యాభై", "yabhai|fifty"],
    [10, "పది", "padi|ten"], [5, "ఐదు|అయిదు", "aidu|five"]
  ];

  function table(list) {
    var map = {}, words = [];
    list.forEach(function (row) {
      (row[1] + "|" + row[2]).split("|").forEach(function (word) { map[word] = row[0]; words.push(word); });
    });
    words.sort(function (a, b) { return b.length - a.length; });
    return { map: map, any: "(\\d{1,2}|" + words.join("|") + ")" };
  }
  var H = table(HOURS), M = table(MINUTES);
  function value(t, word) { return /^\d+$/.test(word) ? parseInt(word, 10) : t.map[word]; }

  function clean(sentence) {
    return String(sentence).replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, "")
      .replace(/<\|/g, " ").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 400);
  }
  function norm(sentence) {
    return " " + clean(sentence).toLowerCase().replace(/([ap])\.\s?m\b\.?/g, "$1m")
      .replace(/(\d)\.(\d\d)/g, "$1:$2").replace(/[-,.!?;"'’]/g, " ").replace(/\s+/g, " ").trim() + " ";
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
    var m;
    if ((m = s.match(/ (\d{1,2}):(\d{2})/))) return [+m[1], +m[2]];
    if (/\bmidnight\b|అర్ధరాత్రి|అర్థరాత్రి/.test(s)) return [0, 0, true];
    if (/\b(12|twelve)? ?noon\b/.test(s)) return [12, 0, true];
    // English: half past six, quarter to eight, ten past nine
    if ((m = s.match(new RegExp(" half past " + H.any + " ")))) return [value(H, m[1]), 30];
    if ((m = s.match(new RegExp(" (?:a )?(quarter|" + M.any.slice(1, -1) + ") (?:minutes )?(past|to) " + H.any + " ")))) {
      var add = m[1] === "quarter" ? 15 : value(M, m[1]), hour = value(H, m[3]);
      return m[2] === "past" ? [hour, add] : [hour === 1 ? 12 : hour - 1, 60 - add];
    }
    // Telugu: ఏడున్నర (half past), ఏడుంబావు (quarter past), ఏడు గంటల పదిహేను నిమిషాలకి, ఏడింటికి
    if ((m = s.match(new RegExp(" " + H.any + "(?:ు|ి)?(?:న్నర|nnara)")))) return [value(H, m[1]), 30];
    if ((m = s.match(new RegExp(" " + H.any + "(?:ు|ి)?ంబావు")))) return [value(H, m[1]), 15];
    if ((m = s.match(new RegExp(" (?:పావు తక్కువ|pavu takkuva) " + H.any)))) return [value(H, m[1]) === 1 ? 12 : value(H, m[1]) - 1, 45];
    if ((m = s.match(new RegExp(" " + H.any + " ?(?:గంట|gant)[^ ]*(?: (?:మీద |mida )?" + M.any + " ?(?:నిమిష|nimish))?")))) {
      return [value(H, m[1]), m[2] ? value(M, m[2]) : 0];
    }
    if ((m = s.match(new RegExp(" " + H.any + "(?:ు|ి)?ంటికి")))) return [value(H, m[1]), 0];
    // English: five thirty, 6 am, at six, eight o clock
    if ((m = s.match(new RegExp(" " + H.any + " " + M.any + " (?:am |pm |in the |at night|tonight|today|tomorrow|$)")))) return [value(H, m[1]), value(M, m[2])];
    if ((m = s.match(new RegExp(" " + H.any + " ?(?:am|pm|o ?clock) ")))) return [value(H, m[1]), 0];
    if ((m = s.match(new RegExp(" (?:at|for|by|around) " + H.any + " " + M.any + " ")))) return [value(H, m[1]), value(M, m[2])];
    if ((m = s.match(new RegExp(" (?:at|for|by|around) " + H.any + " ")))) return [value(H, m[1]), 0];
    if ((m = s.match(new RegExp(" " + H.any + "(?:కి|కు| ki| ku) ")))) return [value(H, m[1]), 0];
    if ((m = s.match(new RegExp(" " + H.any + " (?:in the|at night|tonight|tomorrow) ?")))) return [value(H, m[1]), 0];
    return null;
  }

  // now = {hour, minute}. Returns null, or {hour, minute, dayOffset, guessed}
  function parseTime(sentence, now) {
    var s = norm(sentence), raw = rawTime(s);
    if (!raw || raw[0] > 23 || raw[1] > 59) return null;
    var hour = raw[0], minute = raw[1], part = partOfDay(s), guessed = false;
    if (!raw[2] && hour >= 1 && hour <= 12) {
      if (part === "am") hour = hour % 12;
      else if (part === "noon") hour = hour <= 6 ? hour + 12 : hour;
      else if (part === "pm") hour = hour === 12 ? 12 : hour + 12;
      else if (part === "night") hour = hour === 12 ? 0 : hour <= 4 ? hour : hour + 12;
      else guessed = true;
    }
    var later = /ఎల్లుండి|\bellundi\b|day after tomorrow/.test(s) ? 2 : /రేపు|\b(repu|tomorrow)\b/.test(s) ? 1 : 0;
    var nowMinutes = now.hour * 60 + now.minute;
    if (guessed && later === 0 && hour * 60 + minute <= nowMinutes && hour < 12 &&
        (hour + 12) * 60 + minute > nowMinutes) hour += 12; // "at six" said at 3 pm means 6 pm
    if (later === 0 && hour * 60 + minute <= nowMinutes) later = 1;
    return { hour: hour, minute: minute, dayOffset: later, guessed: guessed };
  }

  var APPS = [
    ["youtube", "YouTube", "youtube://", "youtube|యూట్యూబ్"],
    ["chatgpt", "ChatGPT", "chatgpt://", "chatgpt|చాట్జీపీటీ"],
    ["whatsapp", "WhatsApp", "whatsapp://", "whatsapp|watsapp|వాట్సాప్|వాట్సప్|వాట్సాప|వాట్సప|chats|చాట్స్"],
    ["messages", "Messages", "sms:", "messages|message|మెసేజ్"],
    ["instagram", "Instagram", "instagram://", "instagram|insta|ఇన్స్టా"],
    ["maps", "Maps", "maps://", "maps|map|మ్యాప్"],
    ["camera", "Camera", "camera://", "camera|కెమెరా|కెమెర"],
    ["photos", "Photos", "photos-redirect://", "photos|photo|gallery|ఫోటో|గ్యాలరీ"],
    ["spotify", "Spotify", "spotify://", "spotify|స్పాటిఫై|స్పాటిఫ"],
    ["music", "Music", "music://", "music|మ్యూజిక్"],
    ["telegram", "Telegram", "tg://", "telegram|టెలిగ్రామ్"],
    ["linkedin", "LinkedIn", "linkedin://", "linkedin|లింక్డ్"],
    ["facebook", "Facebook", "fb://", "facebook|ఫేస్బుక్"],
    ["snapchat", "Snapchat", "snapchat://", "snapchat|స్నాప్చాట్"],
    ["gmail", "Gmail", "googlegmail://", "gmail|జీమెయిల్"],
    ["phonepe", "PhonePe", "phonepe://", "phonepe|phonepay|ఫోన్పే"],
    ["calendar", "Calendar", "calshow://", "calendar|క్యాలెండర్"],
    ["shortcuts", "Shortcuts", "shortcuts://", "shortcuts|షార్ట్కట్స్"],
    ["settings", "Settings", "app-settings:", "settings|సెట్టింగ్"]
  ];
  function findApp(text) {
    var t = norm(text).replace(/ /g, "");
    for (var i = 0; i < APPS.length; i++) {
      var hit = APPS[i][3].split("|").some(function (w) { return t.indexOf(w) >= 0; });
      if (hit) return { id: APPS[i][0], title: APPS[i][1], url: APPS[i][2] };
    }
    return null;
  }

  // Telugu script to plain English letters, only good enough to compare names.
  var CONSONANTS = { "క": "k", "ఖ": "k", "గ": "g", "ఘ": "g", "ఙ": "n", "చ": "c", "ఛ": "c", "జ": "j", "ఝ": "j", "ఞ": "n",
    "ట": "t", "ఠ": "t", "డ": "d", "ఢ": "d", "ణ": "n", "త": "t", "థ": "t", "ద": "d", "ధ": "d", "న": "n", "ప": "p",
    "ఫ": "p", "బ": "b", "భ": "b", "మ": "m", "య": "y", "ర": "r", "ఱ": "r", "ల": "l", "ళ": "l", "వ": "v", "శ": "s", "ష": "s", "స": "s", "హ": "h" };
  var VOWELS = { "అ": "a", "ఆ": "a", "ఇ": "i", "ఈ": "i", "ఉ": "u", "ఊ": "u", "ఋ": "ru", "ఎ": "e", "ఏ": "e", "ఐ": "ai", "ఒ": "o", "ఓ": "o", "ఔ": "au" };
  var SIGNS = { "ా": "a", "ి": "i", "ీ": "i", "ు": "u", "ూ": "u", "ృ": "ru", "ె": "e", "ే": "e", "ై": "ai", "ొ": "o", "ో": "o", "ౌ": "au", "్": "" };
  function nameKey(name) {
    var out = "", s = clean(name).toLowerCase();
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (CONSONANTS[c]) out += CONSONANTS[c] + (s[i + 1] in SIGNS ? "" : "a");
      else if (c in VOWELS) out += VOWELS[c];
      else if (c in SIGNS) out += SIGNS[c];
      else if (c === "ం") out += "n";
      else if (/[a-z ]/.test(c)) out += c;
    }
    return out.replace(/ch/g, "c").replace(/ph|f/g, "p").replace(/w/g, "v").replace(/x/g, "ks").replace(/ee/g, "i")
      .replace(/oo/g, "u").replace(/([kgcjtdbs])h/g, "$1").replace(/([a-z])\1+/g, "$1").trim();
  }
  var FAMILY = [["amma", "mom", "mother", "mummy", "mum", "mama", "మమ్మీ", "మమ్మి"], ["nana", "nanna", "dad", "father", "daddy", "papa", "డాడీ", "డాడి"],
    ["aka", "akka", "sister", "sis"], ["ana", "anna", "anaya", "annayya", "brother", "bro"],
    ["celi", "chelli", "celelu"], ["tamudu", "thammudu"]].map(function (g) { return g.map(nameKey); });

  // "message Ravi I am late", "open WhatsApp and type a message to mummy", "అమ్మకి లేట్ అవుతుంది అని మెసేజ్ పెట్టు".
  // people: the saved names, needed to tell where the name ends and the message starts.
  // Returns null, or {name, text, via, chat}. An empty name or text must be asked for; chat: only open the chat.
  var WA = "(?:whats ?app|వాట్సాప్|వాట్సప్)", MSG = "(?:మెసేజ్|మెసేజి|message|msg|sms)", TO = "(?:కి|కు|ki|ku)",
    DOIT = "(?:pettu|cheyi|cheyyi|chey|pampu|pampinchu|type|raayi|పెట్టు|చెయ్యి|చేయి|పంపు|పంపించు|టైప్|రాయి)";
  function rx(source) { return new RegExp(source, "i"); }
  function messageIn(sentence, people) {
    var said = clean(sentence).replace(/^(?:(?:please|can you|could you|will you|just)\s+)+/i, ""), m, lead = false;
    function known(name) { return name && matchContacts(name, people || []).length > 0; }
    function tidy(text) {
      return text.replace(rx("^\\s*(?:(?:on|in|through|via|using)\\s+)?" + WA + "\\s*(?:lo\\b|లో)?"), "").replace(rx("\\s+(?:on|in|through|via|using)\\s+" + WA + "[.!]*\\s*$"), "")
        .replace(/^[\s,:.-]*(?:(?:saying|that says|and say|and tell (?:him|her|them)|telling (?:him|her|them)|that)(?=[\s,:]|$))?[\s,:-]*/i, "").replace(/\s+(?:అని|ani)[.!]*$/i, "").trim();
    }
    function made(name, text, more) {
      name = String(name || "").replace(/^(?:(?:to|my|మా)\s+)+/i, "").replace(/[,.!?:]+/g, " ").replace(/\s+/g, " ").trim();
      text = tidy(text || "");
      var frame = text ? clean(sentence).replace(text, " ") : clean(sentence);
      return { name: name, text: text, via: /\b(sms|imessage|text message)\b/i.test(frame) ? "sms" : "whatsapp", chat: !!more };
    }
    // The name is as many of the first words as match a saved person.
    function split(rest, mustKnow) {
      var words = rest.replace(/^(?:(?:to|for|my)\s+)+/i, "").trim().split(/\s+/).filter(Boolean), n, name;
      for (n = Math.min(4, words.length); n > 0; n--) {
        name = words.slice(0, n).join(" ").replace(/[,.!?:]+$/, "");
        if (!/[,:]/.test(name) && known(name)) return made(name, words.slice(n).join(" "));
      }
      if (mustKnow) return null;
      m = words.join(" ").match(/^(.{1,40}?)[\s,]+(?:saying|that says|and say|that)(?:[\s,:]+(.*))?$/i);
      if (m && m[1].split(" ").length <= 3) return made(m[1], m[2]);
      if (!words.length || rx("^(?:" + DOIT + "|on|in|saying|and)$").test(words[0])) return made("", "");
      if (/^(from|came|is|was|has|have|vachindi|a|the|me|it)$/i.test(words[0])) return null;
      return made(words[0], words.slice(1).join(" "));
    }
    if ((m = said.match(rx("^open (?:the |my )?(?:whats ?app )?chat (?:with|of) (.{1,40})$")) || said.match(/^open (.{1,40}?)(?:'s|’s)? chat$/i)) && known(m[1].replace(/[.!?]+$/, ""))) return made(m[1], "", true);
    var inner = said.replace(rx("^(?:(?:open|launch|go to|on|in)\\s+)?" + WA + "(?:\\s*(?:లో|ఓపెన్ చేసి|తెరిచి)|\\s+(?:lo|open chesi))?[\\s,]+(?:(?:and|then)\\s+)*(?=\\S)"), "");
    lead = inner !== said; said = inner;

    if ((m = said.match(rx("^((?:type|send|write|drop|leave)\\s+)?((?:a|an|the|one|my|new|quick)\\s+)*(?:(?:whats ?app|text)\\s+)?(?:message|msg|sms)(?![a-z])(?:\\s+(?:on|in)\\s+" + WA + ")?(.*)$")))) {
      if (!m[3].trim() && !m[1] && !lead) return null;
      return split(m[3].replace(/^[\s,:]+/, ""));
    }
    if ((m = said.match(rx("^(?:type|write|say|send)\\s+(.+)\\s+to\\s+(.{1,40}?)(\\s+(?:on|in)\\s+" + WA + ")?[.!]*$"))) && known(m[2]) && (lead || m[3] || !/^send/i.test(said))) return made(m[2], m[1]);
    if ((m = said.match(/^(?:text|tell|ping)\s+(.+)$/i))) {
      m = split(m[1], true);
      return m && (m.text || !/^tell/i.test(said)) ? m : null;
    }
    if (lead && (m = split(said, true))) return m;

    // Telugu order: the person first, the action last.
    if (/(?:ొద్దు|వద్దు|vaddu|oddu)[.!]*$/i.test(said)) return null;
    var who = "((?:\\S+\\s){0,2}\\S+?)", person = "^" + who + "\\s?" + TO + "\\s+", inWa = "(?:" + WA + "\\s*(?:lo\\s|లో\\s)?\\s*)?";
    if ((m = said.match(rx(person + inWa + "(?:(?:ఒక|oka)\\s+)?(?:" + MSG + "|" + WA + "(?=\\s+" + DOIT + "))(?:\\s+" + DOIT + "(?=[\\s,.!]|$))*[\\s,:.!]*(.*)$")))) {
      if (/^(?:పెట్ట|చేశ|చేసా|పంపా|pett|ches|pamp)\S*$/i.test(m[2])) return null; // "I sent him a message"
    } else if ((m = said.match(rx("^(.+?)\\s+(?:అని|ani)\\s+" + who + "\\s?" + TO + "\\s+" + inWa + MSG)))) m = [m[0], m[2], m[1]];
    else m = said.match(rx(person + "(.+?)\\s+(?:అని|ani)\\s+(?:.*\\s)?(?:" + MSG + "|" + WA + ")")) || said.match(rx(person + "(.+?)\\s+" + MSG + "(?:\\s+" + DOIT + ")+[.!]*$"));
    return m ? made(m[1], m[2]) : null;
  }

  // Returns the positions in `contacts` that match, best first. Exact beats first-word beats part.
  function matchContacts(name, contacts) {
    var key = nameKey(name).replace(/(ki|ku|to)$/, function (end) { return / /.test(name) ? "" : end; }).trim();
    if (!key) return [];
    var keys = [key];
    FAMILY.forEach(function (group) { if (group.indexOf(key) >= 0) keys = keys.concat(group); });
    var scored = [];
    contacts.forEach(function (contact, index) {
      var full = nameKey(contact), words = full.split(" "), best = 0;
      keys.forEach(function (k) {
        if (full === k) best = Math.max(best, 3);
        else if (words.indexOf(k) >= 0) best = Math.max(best, 2);
        else if (k.length >= 4 && words.some(function (w) { return w.indexOf(k) === 0; })) best = Math.max(best, 1);
      });
      if (best) scored.push([best, index]);
    });
    var top = scored.reduce(function (a, b) { return Math.max(a, b[0]); }, 0);
    return scored.filter(function (x) { return x[0] === top; }).map(function (x) { return x[1]; });
  }

  // For a name nobody has: the saved people who sound closest, to offer as buttons. Never used to act.
  function nearest(name, contacts, count) {
    var key = nameKey(name);
    return contacts.map(function (c, i) { return [Math.min.apply(null, nameKey(c).split(" ").map(function (w) { return distance(key, w) / Math.max(key.length, w.length, 1); })), i]; })
      .sort(function (a, b) { return a[0] - b[0]; }).slice(0, count).map(function (x) { return x[1]; });
  }

  // Is this name, or its family word in the other language, in the user's own words?
  function wasSaid(name, sentence) {
    var key = nameKey(name), said = " " + nameKey(sentence), keys = [key];
    FAMILY.forEach(function (group) { if (key.split(" ").some(function (w) { return group.indexOf(w) >= 0; })) keys = keys.concat(group); });
    return keys.some(function (k) { return k.split(" ").some(function (w) { return w.length >= 2 && said.indexOf(" " + w.slice(0, 4)) >= 0; }); });
  }

  var W = {
    alarm: /అలారం|అలారమ్|లేపు|లేపవా|\b(alarm|alaram|wake me|get me up|lepu)\b/,
    remind: /గుర్తు|రిమైండ|మర్చిపో|\b(remind\w*|gurtu\w*|don t let me forget)\b/,
    torch: /టార్చ్|టార్చి|లైట్|ఫ్లాష్|\b(torch|flash ?light|lights?|lite)\b/,
    off: /ఆఫ్|ఆపు|ఆపె|ఆపే|ఆర్పు|ఆర్పె|ఆర్పే|అక్కర్లే|వద్దు|\b(off|stop|aapu|apu|aapey\w*|aarpu|vaddu|don t need|no longer)\b/,
    on: /ఆన్|వెయ్యి|వేయి|వెలిగించు|కావాలి|\b(on|veyyi|veyi|veliginchu)\b/,
    open: /తెరువు|తెరిచి|తెరవ|తెరచి|ఓపెన్|\b(open|launch|start|take me to|show me|go to|teruvu)\b/,
    call: /కాల్|ఫోన్|మాట్లాడాలి|\b(call|phone|ring|dial|matladali|talk to|speak to)\b/,
    not: /వద్దు|\b(don t|do not|dont|never|vaddu)\b/,
    song: /పాట|సాంగ్|\b(songs?|music|pa+ta(lu)?)\b/,
    play: /ప్లే|\bplay\b/,
    put: /పెట్టు|వెయ్యి|వేయి|వినిపించు|\b(pettu|veyyi|veyi|put on|start)\b/,
    past: /నిన్న|చేశా|చేసింది|చేసారు|చేశారు|కొన్నా|\b(called|rang|yesterday|ninna|chesanu|chesindi|chesadu)\b/
  };

  var TEXT = {
    te: { cannot: "అది నేను చేయలేను.", when: "ఎన్ని గంటలకి?", who: "ఎవరికి కాల్ చేయాలి?", noapp: "ఆ యాప్ నేను తెరవలేను.",
      play: "ప్లే చేస్తున్నాను: ", on: "టార్చ్ ఆన్ చేశాను.", off: "టార్చ్ ఆఫ్ చేశాను.", okay: "సరే.", empty: "మళ్ళీ చెప్పండి." },
    en: { cannot: "I can't do that one.", when: "What time?", who: "Who should I call?", noapp: "I can't open that app.",
      play: "Playing ", on: "Torch is on.", off: "Torch is off.", okay: "Okay.", empty: "Please say that again." }
  };

  function clock(t) {
    var h = t.hour % 12 || 12, m = (t.minute < 10 ? "0" : "") + t.minute;
    return h + ":" + m + (t.hour < 12 ? " AM" : " PM");
  }
  function dayWord(t, te) {
    if (te) return ["ఈ రోజు", "రేపు", "ఎల్లుండి"][t.dayOffset];
    return ["today", "tomorrow", "the day after tomorrow"][t.dayOffset];
  }

  // sentence: what the user said. reply: the LLM's JSON text. now: {hour, minute}.
  // Always returns {do, say, confirm, lang, ...}. do is one of
  // alarm, reminder, torch, open, call (the app acts) or ask, chat, unsupported (it only speaks).
  // english: true makes every answer English, whatever language was spoken.
  function decide(sentence, reply, now, english, people) {
    var s = norm(sentence), te = !english && /[\u0c00-\u0c7f]/.test(s), t = te ? TEXT.te : TEXT.en, lang = te ? "te" : "en";
    function out(kind, say, more) {
      var r = { do: kind, say: say, confirm: false, lang: lang };
      for (var k in more || {}) r[k] = more[k];
      return r;
    }
    if (!s.trim()) return out("ask", t.empty);
    var got;
    try { got = JSON.parse(reply); } catch (e) { got = null; }
    if (!got || typeof got !== "object") return out("chat", t.empty);
    var kind = got.do;

    if (kind === "message") { // read again from the user's own words, never from a model
      var note = messageIn(sentence, people);
      return note ? out("message", "", note) : out("unsupported", t.cannot);
    }
    // Alarm and reminder are easy to mix up; the user's own word settles it.
    if (kind === "reminder" && !W.remind.test(s) && W.alarm.test(s)) kind = "alarm";
    if (kind === "alarm" && !W.alarm.test(s) && W.remind.test(s)) kind = "reminder";

    if (kind === "alarm" || kind === "reminder") {
      if (!W[kind === "alarm" ? "alarm" : "remind"].test(s)) return out("unsupported", t.cannot);
      var time = parseTime(sentence, now);
      if (!time) return out("ask", t.when);
      var when = dayWord(time, te) + " " + clock(time);
      if (kind === "alarm") {
        return out("alarm", te ? when + " కి అలారం పెట్టనా?" : "Set an alarm for " + when + "?", { time: time, confirm: true });
      }
      // Never store a reminder the model made up: most of its words must be the user's.
      var text = typeof got.text === "string" ? got.text.trim() : "", words = norm(text).trim().split(" ");
      var own = words.filter(function (w) { return s.indexOf(" " + w.slice(0, 4)) >= 0; }).length;
      if (!text || own * 2 < words.length) text = clean(sentence);
      return out("reminder", te ? when + " కి గుర్తు చేయనా: " + text + "?" : "Remind you " + when + ": " + text + "?",
        { time: time, text: text, confirm: true });
    }
    if (kind === "torch") {
      if (!W.torch.test(s)) return out("unsupported", t.cannot);
      var off = W.off.test(s), on = off ? false : W.on.test(s) ? true : got.on === true;
      return out("torch", on ? t.on : t.off, { on: on });
    }
    if ((kind === "play" || kind === "open" || kind === "call") && W.not.test(s)) return out("chat", t.okay, { done: true });
    if (kind === "play") {
      var song = wantsSong(s) ? songIn(sentence) : null;
      return song ? out("play", t.play + song.query + ".", song) : out("unsupported", t.cannot);
    }
    if (kind === "open") {
      if (!W.open.test(s) || W.past.test(s)) return out("unsupported", t.cannot);
      // The app must be in the user's words, not invented by the model.
      var app = findApp(sentence);
      if (!app) return out("unsupported", t.noapp);
      return out("open", te ? app.title + " తెరుస్తున్నాను." : "Opening " + app.title + ".", { app: app });
    }
    if (kind === "call") {
      if (!W.call.test(s) || W.past.test(s)) return out("unsupported", t.cannot);
      var name = typeof got.name === "string" ? got.name.trim() : "";
      if (!name || !wasSaid(name, sentence)) return out("ask", t.who); // never a person the LLM made up
      return out("call", te ? name + " కి కాల్ చేయనా?" : "Call " + name + "?", { name: name, confirm: true });
    }
    var said = typeof got.reply === "string" && got.reply.trim() ? got.reply.trim() : t.cannot;
    return out("chat", said);
  }

  // "play songs", "ఒక పాట పెట్టు", "open YouTube and play Arijit songs"
  function wantsSong(s) {
    return !W.off.test(s) && !W.not.test(s) && !W.past.test(s) && (W.play.test(s) || (W.song.test(s) && W.put.test(s)));
  }
  function songIn(sentence) {
    var app = findApp(sentence), site = app && (app.id === "spotify" || app.id === "music" && /apple|యాపిల్/i.test(sentence)) ? app.id : "youtube";
    var query = " " + clean(sentence).replace(/[,.!?]+/g, " ").replace(/\s+/g, " ") + " ";
    query = query.replace(/ (please|can you|open|launch|and|then|play|put on|start|pettu|veyyi|veyi|cheyi|chey|lo|in|on|from|me|for me|a|the|some|youtube|spotify|apple music)(?= )/gi, "")
      .replace(/ (యూట్యూబ్|స్పాటిఫై|ఓపెన్|తెరిచి|తెరువు|ప్లే|పెట్టు|వెయ్యి|వేయి|వినిపించు|చేసి|చెయ్యి|చేయి|లో|ఒక|కొన్ని)(లో)?(?= )/g, "").trim();
    return { site: site, query: query || "songs" };
  }

  // "Yes" to a waiting question. A new request such as "call Suresh" must never count as
  // yes to "Call Ravi?", so a sentence with an action word only counts when it is very short.
  function answers(sentence, strong, weak) {
    var s = norm(sentence), count = s.trim().split(" ").length;
    var action = [W.alarm, W.remind, W.torch, W.open, W.call, W.play].some(function (w) { return w.test(s); });
    if (strong.test(s)) return count <= (action ? 3 : 5);
    return weak.test(s) && !action && count <= 2;
  }
  function isNo(sentence) {
    return answers(sentence, /వద్దు|కాదు|క్యాన్సిల్|\b(no|nope|don t|cancel|vaddu|kadu)\b/, /ఆపు|లేదు|\b(stop|aapu|ledu)\b/);
  }
  // Without one of these words decide() never acts, so the sentence can go straight to conversation.
  function mayAct(sentence) {
    var s = norm(sentence);
    return [W.alarm, W.remind, W.torch, W.open, W.call, W.play, W.song].some(function (w) { return w.test(s); });
  }
  // The plain commands need no LLM: answer at once, and still work if the LLM cannot load.
  // Returns the same JSON text the LLM would give, or null when the sentence needs the LLM.
  function guess(sentence, people) {
    var s = norm(sentence), said = clean(sentence).replace(/[,.!?]+/g, " ").replace(/\s+/g, " ").trim(), text;
    if (/^ ?(who|what|why|how|when|where|did|does|is|are)\b/.test(s)) return null;
    if (messageIn(sentence, people)) return JSON.stringify({ do: "message" }); // first: a message may hold any word, such as "call me"
    if (W.remind.test(s)) {
      text = said.replace(/^(please )?(can you )?(remind me|set a reminder|put a reminder|reminder)( to| that| for)?/i, " ")
        .replace(/(రిమైండర్|గుర్తు)\s*(పెట్టు|చెయ్యి|చేయి|చెయ్యవా|చేయవా)?|gurtu( cheyi| chey)?/gi, " ")
        .replace(/\b(today|tonight|tomorrow|morning|afternoon|evening|at night|in the|repu|ee roju|udayam|podduna|sayantram|ratri|madhyahnam)\b/gi, " ")
        .replace(/ఈ రోజు|రేపు|ఎల్లుండి|ఉదయం|పొద్దున్న?|మధ్యాహ్నం|సాయంత్రం|రాత్రి/g, " ")
        .replace(new RegExp("\\b(?:at|by|for) (?:half past |quarter (?:past|to) )?" + H.any + "(?::\\d\\d)?(?: " + M.any + ")?(?: ?(?:am|pm|o ?clock))?(?= |$)", "gi"), " ")
        .replace(new RegExp("(^| )" + H.any + "(?::\\d\\d)?(?:న్నర|nnara)?(?: ?(?:గంట|gant)[^ ]*|కి|కు| ?(?:am|pm))(?: " + M.any + " ?(?:నిమిష|nimish)[^ ]*)?(?= |$)", "gi"), " ")
        .replace(/\s+/g, " ").trim().replace(/^to /i, "");
      return text ? JSON.stringify({ do: "reminder", text: text }) : null;
    }
    if (W.alarm.test(s)) return JSON.stringify({ do: "alarm" });
    if (W.past.test(s) || W.not.test(s) && !W.off.test(s)) return null;
    if (wantsSong(s)) return JSON.stringify({ do: "play" });
    if (W.torch.test(s) && (W.off.test(s) || W.on.test(s))) return JSON.stringify({ do: "torch", on: !W.off.test(s) });
    if (W.open.test(s) && findApp(sentence)) return JSON.stringify({ do: "open", app: findApp(sentence).title });
    if (W.call.test(s)) {
      var m = said.match(/^(?:please )?(?:can you )?(?:make a call to|call to|call|phone|dial|ring up|ring)(?: my)? (.+)$/i) ||
        said.match(/^(?:i (?:want|need|have|would like)|i d like|let me) (?:to )?(?:talk to|speak to|speak with|call|phone|ring)(?: my)? (?!you\b|u\b|some|any|him\b|her\b|them\b)(\S+)/i) ||
        said.match(/^(.+?)\s?(?:కి|కు|తో|ki|ku|tho)\s(?=.*(?:కాల్|ఫోన్|మాట్లాడ|call|phone|matlad))/i);
      if (m && m[1].split(" ").length <= 3) return JSON.stringify({ do: "call", name: m[1].replace(/ (please|now|from .*)$/i, "") });
    }
    return null;
  }

  // Every word must belong to a yes, so "ok bye" or "yeah he is coming" overheard in the room never starts a call.
  function isYes(sentence) {
    var words = norm(sentence).trim().split(" ");
    var yes = /^(yes|yeah|yep|ok|okay|sure|avunu|sare|అవును|సరే|ఓకే)$/, act = /^(cheyi|cheyyi|chey|pettu|call|do|go|చెయ్యి|చేయి|పెట్టు|కాల్)$/;
    var extra = /^(it|him|her|them|please|ahead|ప్లీజ్|now)$/;
    if (words.length > 4 || isNo(sentence)) return false;
    return words.every(function (w) { return yes.test(w) || act.test(w) || extra.test(w); }) &&
      (words.some(function (w) { return yes.test(w); }) || words.length > 1 && /^(do it|go ahead)/.test(words.join(" ")) || words.length <= 2 && /^(cheyi|cheyyi|chey|pettu|చెయ్యి|చేయి|పెట్టు)$/.test(words[words.length - 1]) && !/^(call|కాల్)$/.test(words[0]));
  }

  // The speech model writes some English words by their sound ("col mummy", "what sap").
  // For spoken sentences only, after the name is taken off.
  function respell(sentence) {
    return clean(sentence).replace(/^(col|kol|cal|kal|caal|kaal|coll|cole|korl|cawl)(?= )/i, "call")
      .replace(/(^| )(col|kol|kaal|caal|coll)(?= (cheyi|chey|cheyyi|chesey|cheyandi)\b)/gi, "$1call")
      .replace(/\b(what|whats|what s|wats|wat|watts)[' ]?s? ?(sap|sapp|app|ap)\b(?!\w)/gi, "whatsapp")
      .replace(/^((?:please )?(?:open|launch|on|in) |.* (?:on|in) (?=\S+ ?up$))(what|whats|wats|wat)[' ]?s? ?up\b/i, "$1whatsapp")
      .replace(/^(opened|opens|opening)(?= )/i, "open").replace(/^(played|plays)(?= )/i, "play")
      .replace(/^((?:.* (?:and|then) )?)(?:typed|types|typing|tight)(?= (?:a |the )?message\b)/i, "$1type")
      .replace(/\b(you|u) (tube|tub|tyub)\b/gi, "youtube").replace(/\binsta gram\b/gi, "instagram")
      .replace(/\bto morrow\b/gi, "tomorrow").replace(/\b(tarch|torj|tortch|touch light)\b/gi, "torch").replace(/\bflash lite\b/gi, "flashlight");
  }

  // Did the microphone only pick up the app's own voice? spoken: what it said lately.
  function isEcho(heard, spoken) {
    var own = norm(spoken), words = norm(heard).trim().split(" ").filter(Boolean);
    var same = words.filter(function (w) { return own.indexOf(" " + w + " ") >= 0 || w.length > 4 && own.indexOf(" " + w.slice(0, 4)) >= 0; }).length;
    return words.length === 0 || same / words.length >= 0.5;
  }
  function isStop(sentence) { return /^ (please )?(stop|stop it|quiet|enough|be quiet|shut up|ఆపు|ఆపేయ్|చాలు|aapu|chalu) $/.test(norm(sentence)); }

  // The app's name, spoken first or last: "ప్రశంస, అమ్మకి కాల్ చెయ్యి". The speech model may spell it
  // a little differently each time, so near spellings count. Names like Prashanth must not.
  function distance(a, b) {
    var row = [], i, j;
    for (j = 0; j <= b.length; j++) row[j] = j;
    for (i = 1; i <= a.length; i++) {
      var corner = row[0];
      row[0] = i;
      for (j = 1; j <= b.length; j++) {
        var above = row[j];
        row[j] = Math.min(above + 1, row[j - 1] + 1, corner + (a[i - 1] === b[j - 1] ? 0 : 1));
        corner = above;
      }
    }
    return row[b.length];
  }
  function isMyName(words) {
    var key = nameKey(words.join("")).replace(/ /g, "");
    return /^[pb].*s.*s/.test(key) && Math.min(distance(key, "prasansa"), distance(key, "prasamsa")) <= 2;
  }
  // Returns {called, rest}: was the name said, and what is left without it.
  function wake(sentence) {
    var words = clean(sentence).split(" ").filter(Boolean);
    var from = /^(hey|hi|hello|ok|okay|హే|హాయ్|హలో|ఓకే|ఏయ్)[,.!]*$/i.test(words[0] || "") ? 1 : 0;
    for (var n = 1; n <= 3 && from + n <= words.length; n++) {
      if (isMyName(words.slice(from, from + n))) {
        return { called: true, rest: words.slice(from + n).join(" ").replace(/^[\s,.!?:-]+/, "") };
      }
    }
    if (words.length > 1 && isMyName(words.slice(-1))) return { called: true, rest: words.slice(0, -1).join(" ").replace(/[\s,]+$/, "") };
    return { called: false, rest: words.join(" ") };
  }

  return { clean: clean, wake: wake, respell: respell, isEcho: isEcho, isStop: isStop, mayAct: mayAct, guess: guess, messageIn: messageIn, decide: decide, parseTime: parseTime, findApp: findApp, matchContacts: matchContacts, nearest: nearest,
    nameKey: nameKey, isYes: isYes, isNo: isNo };
})();
if (typeof module !== "undefined") module.exports = Rules;
