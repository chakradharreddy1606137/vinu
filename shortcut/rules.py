"""What Prasamsa understands and answers. Edit this file, run it, publish: iPhones pick it up by themselves.
python shortcut/rules.py web/prasamsa.txt

A rule: p = what was said, do = what happens, a and b = the parts it needs, s = what is said ({v} is the result).
The first rule that fits is used. The kinds of "do" are fixed in make.py; only a new kind needs a new install.
"""
import json
import sys

VERSION = 1
rules = []


def rule(pattern, do, a="", b="", s=""):
    # Wrapped so that it always covers the whole sentence: then a, b and s come out without leftovers.
    rules.append({"p": r"^[\s\S]*?(?:%s)[\s\S]*$" % pattern, "do": do, "a": a, "b": b, "s": s})


rule(r"^(?:update|update yourself|check for updates?|any updates?)$", "update")
rule(r"^(?:set ?up|allow everything)$", "setup", s="Thank you. I can use your contacts and your phone now.")

# ---- Calls and messages
rule(r"^(?:open )?(?:the |my )?(?:whatsapp )?chat (?:with|of) (?:my )?(.+)$", "chat", "$1", s="Opening WhatsApp for {v}.")
rule(r"^(?:whatsapp call|(?:video )?call|phone|ring) (?:to )?(?:my )?(.+?) (?:on|in|from) whatsapp$|^whatsapp call (?:to )?(?:my )?(.+)$", "chat", "$1$2", s="Opening WhatsApp for {v}. Tap the call button.")
LEAD = r"^(?:open whatsapp,? (?:(?:and|then) )?)?(?:(?:type|send|write) )?(?:(?:a|an|the) )?(?:(?:whatsapp|text) )?(?:message|text|whatsapp(?! call\b)) (?:(?:on|in) whatsapp )?(?:to )?(?:my )?(?!(?:open|from|to|my|on|in)\b)"
SAYING = r"[,:]? (?:(?:on|in) whatsapp )?(?:saying|that says|and say|and tell (?:him|her)|telling (?:him|her)|that)[,:]? "
OPENING = "Opening WhatsApp for {v}."
rule(r"^(?:send|type|write|say) (?!(?:a |the )?(?:whatsapp |text )?message\b)(.+) to (?:my )?(.+?) (?:on|in) whatsapp$", "message", "$2", "$1", OPENING)
rule(LEAD + r"(.+?)" + SAYING + r"(.+)$", "message", "$1", "$2", OPENING)
rule(r"^tell (?:my )?(?!me\b)(.+?) (?:that|saying) (.+)$", "message", "$1", "$2", OPENING)
rule(LEAD + r"([^\s,]+)[,:]? (?:(?:on|in) whatsapp )?(?!(?:on|in) whatsapp$)(.+)$", "message", "$1", "$2", OPENING)
rule(LEAD + r"(.+?)(?: (?:on|in) whatsapp)?$", "message", "$1", s=OPENING)
rule(r"^(?:(?:make a call to|call to|call|phone|ring|dial) (?:my )?(.+?)(?: (?:please|now))?|(.+?) ?(?:ki|ku) (?:call|phone)\b.*|i (?:want|need) to (?:talk|speak) to (?:my )?(.+))$", "call", "$1$2$3", s="Calling {v}.")

# ---- Music
rule(r"^(?:pause|stop)(?: the| this)?(?: music| songs?| video)?$", "pause")
rule(r"^(?:play|resume|continue)(?: the)? music$|^resume$", "play")
SONG = r"^(?:(?:open|start) (?:youtube|spotify) (?:and )?)?play (?:me )?(?:a |the |some )?(.+?)"
rule(r"^(?=.*\bspotify\b)" + SONG[1:] + r"(?: (?:on|in) (?:youtube|spotify))?$", "search", "$1", "spotify:search:")
rule(SONG + r"(?: (?:on|in) youtube)?$", "search", "$1", "youtube://www.youtube.com/results?search_query=")

# ---- Switches
for word, do, name in [(r"(?:wi-?fi|wi fi)", "wifi", "Wi-Fi is"), ("bluetooth", "bluetooth", "Bluetooth is"), (r"(?:mobile|cellular) data", "data", "Mobile data is"),
                       (r"(?:airplane|aeroplane|flight) mode", "airplane", "Airplane mode is"), (r"(?:low power|power saving|battery saver)(?: mode)?", "lowpower", "Low power mode is"), (r"(?:torch|flash ?light|light)", "torch", "")]:
    rule(r"\boff\b.*\b%s\b|\b%s\b.*\boff\b|\b(?:disable|stop)\b.*\b%s\b" % (word, word, word), do + "-off", s=name and name + " off.")
    rule(r"\bon\b.*\b%s\b|\b%s\b.*\bon\b|\benable\b.*\b%s\b" % (word, word, word), do + "-on", s=name and name + " on.")

rule(r"^(?:mute|silent|be silent)$|\bmute\b.*\b(?:phone|volume|sound)\b|\bvolume\b.*\b(?:off|zero|mute)\b", "volume", "0")
for name in ("Volume", "Brightness"):
    low = name.lower()
    at = r"\b%s\b" % low
    rule(at + r".*\b(100|\d{1,2})\b", low, "$1", s=name + " is at $1 percent.")
    rule(at + r".*\b(?:full|max|maximum|highest)\b|\b(?:full|max|maximum)\b.*" + at, low, "100", s="Full " + low + ".")
    rule(at + r".*\b(?:up|more|high|higher|increase)\b|\b(?:up|increase|raise|more)\b.*" + at, low + "-up", s=name + " up.")
    rule(at + r".*\b(?:down|less|low|lower|decrease|reduce)\b|\b(?:down|decrease|reduce|lower|less)\b.*" + at, low + "-down", s=name + " down.")
rule(r"\b(?:battery|charge|charging)\b", "battery", s="Your battery is at {v} percent.")

# ---- Time
TIMER = r"^(?=.*\btimer\b).*?\b"
numbers = {"one": "1", "two": "2", "three": "3", "four": "4", "five": "5", "six": "6", "seven": "7", "eight": "8", "nine": "9", "ten": "10", "fifteen": "15",
           "twenty": "20", "thirty": "30", "forty": "40", "fortyfive": "45", "fifty": "50", "sixty": "60"}
rule(TIMER + r"(?:one and a half hours?|(?:an|one|1) hour and a half)\b", "timer", "90", "minute", "Timer started for one and a half hours.")
rule(TIMER + r"half an hour\b", "timer", "30", "minute", "Timer started for 30 minutes.")
rule(TIMER + r"(?:an|one|1) hour (?:and )?(\d+) minutes?\b", "timer-more", "1", "$1", "Timer started for 1 hour and $1 minutes.")
rule(TIMER + r"(\d+) hours? (?:and )?(\d+) minutes?\b", "timer-more", "$1", "$2", "Timer started for $1 hours and $2 minutes.")
rule(TIMER + r"(?:an?|one|1)[ -]?(hour|minute|second)\b", "timer", "1", "$1", "Timer started for 1 $1.")
rule(TIMER + r"(\d+|%s|forty[ -]five)[ -]?(hour|minute|second)" % "|".join(n for n in numbers if n != "fortyfive"), "timer", "$1", "$2", "Timer started for {v} $2s.")
rule(r"\btimer\b", "say", s="For how long? Say it like this: set a timer for 5 minutes.")
rule(r"^.*?\b(?:alarm|wake me(?: up)?)\b,?(?: (?:for|at|by|to))? (.+)$", "alarm", "$1", s="Alarm set for $1.")
WHEN = r"(?:(?:today|tomorrow|tonight|on|at|in|this|next)\b.*)"
REMIND = r"^(?:remind me|set a reminder|add a reminder)"
rule(REMIND + r" (%s?) (?:to|that|about) (.+)$" % WHEN, "reminder", "$2", "$1", "Okay. I will remind you to $2 $1.")
rule(REMIND + r"(?: (?:to|that|about|for))? (.+?) (%s)$" % WHEN, "reminder", "$1", "$2", "Okay. I will remind you to $1 $2.")
rule(REMIND + r"(?: (?:to|that|about|for))? (.+)$", "reminder", "$1", s="Added to your reminders.")
rule(r"^(?:(?:make|take|create|write|add|new) )?(?:(?:a|the) )?note(?: down)?[,:]?(?: (?:that|saying|to))? (.+)$", "note", "$1", s="Noted.")
rule(r"\bwhat(?:['\u2019]?s| is)? (?:the )?time\b(?! in\b)|\btime (?:is it|now)\b|^time$", "clock", "h:mm a", s="It is {v}.")
rule(r"\bwhat(?:['\u2019]?s| is)? (?:the |today['\u2019]?s )?(?:date|day)\b|\bwhat day\b|^date$", "clock", "EEEE, d MMMM", s="Today is {v}.")

# ---- Apps
rule(r"^(?:(?:open|launch|start|go to|show me|show) (?:the |my )?(.+?)(?: app)?|(.+?) open (?:chey|cheyi|cheyyi|cheyyandi))$", "app", "$1$2")

# ---- Small talk
for pattern, answer in [
    (r"what are you doing|em chest\w*|what['\u2019]?s up$", "Just waiting for you. Tell me what you need."), (r"how are you|ela unn?av\w*|bagunn?av\w*", "I am doing great. How are you?"),
    (r"who are you|what['\u2019]?s your name|your name", "I am Prasamsa, your own assistant, living on this iPhone."), (r"who (?:made|built|created) you", "You did."),
    (r"what can you do|help me|^help$", "I can call people, write WhatsApp messages, open apps, play songs, change the volume, set timers, alarms and reminders, take notes, and tell you the battery, time and date."),
    (r"thank(?:s| you)|thanks", "You are welcome."), (r"good morning", "Good morning. Have a lovely day."), (r"good night", "Good night. Sleep well."), (r"good (?:evening|afternoon)", "Good to hear you. What shall I do?"),
    (r"i love you", "That is sweet. I am always here for you."), (r"i(?: a|['\u2019])m (?:fine|good|great|okay|ok)", "Glad to hear that."), (r"i(?: a|['\u2019])m (?:sad|tired|bored|not well)", "I am sorry. Shall I play some songs? Just say, play songs."),
    (r"\bjoke\b", "Why did the phone wear glasses? It lost its contacts."), (r"^(?:hello|hi|hey)$", "Hello. What can I do for you?"), (r"^(?:bye|goodbye|see you|cancel|nothing|never mind)$", "Okay. Call me any time.")]:
    rule(pattern, "say", s=answer)

# Spoken name without spaces -> an app known to the shortcut, or a link such as "myapp://" for any other app.
apps = {}
for name, spoken in [
    ("YouTube Music", ""), ("YouTube", ""), ("WhatsApp", "chat chats"), ("Instagram", "insta"), ("Telegram", ""), ("Facebook", ""), ("Messenger", ""), ("Snapchat", "snap"), ("X", "twitter"), ("LinkedIn", ""), ("Gmail", ""),
    ("Google Maps", "googlemap"), ("Chrome", "googlechrome"), ("Google Photos", "googlephoto"), ("Google Pay", "gpay"), ("Google", ""), ("Spotify", ""), ("Netflix", ""), ("JioHotstar", "hotstar disneyhotstar"), ("Amazon", ""), ("Flipkart", ""),
    ("PhonePe", "phonepay"), ("Paytm", ""), ("Swiggy", ""), ("Zomato", ""), ("Uber", ""), ("Ola", ""), ("MyJio", "jio"), ("ChatGPT", ""), ("Claude", "cloud"), ("GitHub", ""), ("Phone", "dialer"), ("Messages", "message sms"), ("Contacts", "contact"),
    ("FaceTime", ""), ("Camera", ""), ("Photos", "photo gallery"), ("Music", "applemusic"), ("Maps", "map applemaps"), ("Safari", "browser"), ("Settings", "setting"), ("Calendar", ""), ("Clock", ""), ("Notes", "note"), ("Reminders", "reminder"),
    ("Mail", "email"), ("App Store", ""), ("Calculator", ""), ("Files", "file"), ("Weather", ""), ("Shortcuts", "shortcut")]:
    for word in [name.lower().replace(" ", "")] + spoken.split():
        assert word not in apps, word
        apps[word] = name

names = {}  # "call mummy" also finds a contact saved as Amma or Mom
for spoken, saved in [("amma mummy mommy mom mother mum", "amma mummy mom mother"), ("nanna daddy dad father papa", "nanna daddy dad father"), ("anna annayya brother bro", "anna brother"), ("akka sister sis", "akka sister")]:
    for word in spoken.split():
        names[word] = saved.replace(" ", "\n")

data = {
    "prasamsa": 1, "version": VERSION, "listen": "en-IN",
    "clean": [{"f": r"^\s*(?:(?:hey|hi|hello|ok|okay)[\s,.]+)?(?:pra\w*s\w*[\s,.!]+)?(?:(?:please|can you|could you|will you)\s+)*", "r": ""}, {"f": r"[\s.!?]+$", "r": ""}, {"f": r"\bwhat['\u2019]?s ?app\b", "r": "WhatsApp"}],
    "rules": rules, "apps": apps, "names": names, "numbers": numbers,
    "texts": {"ask": "What should I type?", "nobody": "I can't find {v} in your contacts.", "nonumber": "{v} has no phone number.", "noapp": "I don't know the app {v} yet.", "unknown": "I can't do that one yet. You said: {v}.",
              "updated": "I am up to date. This is version {v}.", "offline": "I can't reach the internet now. I will update later."},
    "end": "ok",
}
if __name__ == "__main__":
    with open(sys.argv[1], "w", encoding="ascii", newline="\n") as f:
        json.dump(data, f, separators=(",", ":"))
        f.write("\n")
    print("%s: version %d, %d rules, %d app names" % (sys.argv[1], VERSION, len(rules), len(apps)))
