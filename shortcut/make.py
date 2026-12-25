"""Writes the Prasamsa shortcut: python shortcut/make.py shortcut/Prasamsa.plist

iPhones only open signed shortcuts. After every change, sign it again (free, no account) and save the fingerprints:
curl --fail -H "Content-Type: application/octet-stream" --data-binary @shortcut/Prasamsa.plist -o web/Prasamsa-Voice.shortcut https://sign.shortcuty.app/api/v1/sign
sha256sum -b shortcut/Prasamsa.plist web/Prasamsa-Voice.shortcut > shortcut/signed.sha256

Say the phrase (iPhone Settings > Accessibility > Vocal Shortcuts), then the command. Everything runs in
Apple's Shortcuts app on the phone: contacts, calls, apps, battery, volume, notes. Nothing is sent anywhere.
"""
import plistlib
import sys
import uuid

GAP = "\ufffc"  # stands for a variable inside a text
actions = []


def new_id(n=[0]):
    n[0] += 1  # the same id each time, so an unchanged shortcut gives an unchanged file
    return str(uuid.uuid5(uuid.NAMESPACE_URL, "prasamsa/%d" % n[0])).upper()


class Ref:
    def __init__(self, value):
        self.value = value

    def attachment(self):
        return {"Value": self.value, "WFSerializationType": "WFTextTokenAttachment"}


def var(name):
    return Ref({"Type": "Variable", "VariableName": name})


NOW = Ref({"Type": "CurrentDate"})


def text(*parts):
    string, spots = "", {}
    for part in parts:
        if isinstance(part, Ref):
            spots["{%d, 1}" % len(string)] = part.value  # only plain letters are used, so characters equal UTF-16 units
            string += GAP
        else:
            string += part
    value = {"string": string}
    if spots:
        value["attachmentsByRange"] = spots
    return {"Value": value, "WFSerializationType": "WFTextTokenString"}


def do(name, /, **settings):
    settings = {k: v.attachment() if isinstance(v, Ref) else v for k, v in settings.items()}
    settings["UUID"] = new_id()
    actions.append({"WFWorkflowActionIdentifier": name if name.startswith("com.") else "is.workflow.actions." + name,
                    "WFWorkflowActionParameters": settings})
    return Ref({"Type": "ActionOutput", "OutputUUID": settings["UUID"], "OutputName": name.split(".")[-1]})


class If:
    """with If(value): ...   and   with If(value) as test: ... test.otherwise() ..."""

    def __init__(self, value, more_than=None):
        self.group = new_id()
        extra = {"WFCondition": 100} if more_than is None else {"WFCondition": 2, "WFNumberValue": str(more_than)}
        do("conditional", GroupingIdentifier=self.group, WFControlFlowMode=0,
           WFInput={"Type": "Variable", "Variable": value.attachment()}, **extra)

    def __enter__(self):
        return self

    def otherwise(self):
        do("conditional", GroupingIdentifier=self.group, WFControlFlowMode=1)

    def __exit__(self, *problem):
        do("conditional", GroupingIdentifier=self.group, WFControlFlowMode=2)


def matches(pattern, source=None):
    return do("text.match", WFMatchTextPattern=pattern, WFMatchTextCaseSensitive=False, text=text(source or var("Said")))


def replace(pattern, by, source):
    return do("text.replace", WFReplaceTextFind=pattern, WFReplaceTextReplace=by, WFInput=text(source),
              WFReplaceTextRegularExpression=True, WFReplaceTextCaseSensitive=False)


def keep(name, value):
    do("setvariable", WFVariableName=name, WFInput=value)


def words(*parts):
    return do("gettext", WFTextActionText=text(*parts))


def say(*parts):
    do("speaktext", WFText=text(*parts), WFSpeakTextWait=True)


def stop():
    do("exit")


def listen():
    return do("dictatetext", WFSpeechLanguage="en-IN", WFDictateTextStopListening="After Pause")


def open_link(*parts):
    do("openurl", WFInput=do("url", WFURLActionURL=text(*parts)))


# ---- What you said, without the name and polite words

keep("Heard", listen())
tidy = replace(r"^\s*(?:(?:hey|hi|hello|ok|okay)[\s,.]+)?(?:pra\w*s\w*[\s,.!]+)?(?:(?:please|can you|could you|will you)\s+)*", "", var("Heard"))
tidy = replace(r"[\s.!?]+$", "", tidy)
keep("Said", replace(r"\bwhat['\u2019]?s ?app\b", "WhatsApp", tidy))

# ---- Messages. The person and the words are kept, then both calls and messages look the person up in one place.

LEAD = r"^(?:open whatsapp,? (?:(?:and|then) )?)?(?:(?:type|send|write) )?(?:(?:a|an|the) )?(?:(?:whatsapp|text) )?(?:message|text|whatsapp(?! call\b)) (?:(?:on|in) whatsapp )?(?:to )?(?:my )?(?!(?:open|from|to|my|on|in)\b)"
SAYING = r"[,:]? (?:(?:on|in) whatsapp )?(?:saying|that says|and say|and tell (?:him|her)|telling (?:him|her)|that)[,:]? "
TO_LAST = r"^(?:send|type|write|say) (?!(?:a |the )?(?:whatsapp |text )?message\b)(.+) to (?:my )?(.+?) (?:on|in) whatsapp$"
TELL = r"^tell (?:my )?(?!me\b)(.+?) (?:that|saying) (.+)$"
WITH_TEXT = LEAD + r"([^\s,]+)[,:]? (?:(?:on|in) whatsapp )?(?!(?:on|in) whatsapp$)(.+)$"
NO_TEXT = LEAD + r"(.+?)(?: (?:on|in) whatsapp)?$"


def message(pattern, who, what):
    with If(matches(pattern)):
        keep("Who", replace(pattern, who, var("Said")))
        if what:
            keep("Words", replace(pattern, what, var("Said")))
        else:
            say("What should I type?")
            keep("Words", listen())
        keep("Writing", words("yes"))


def unless(name, body):
    with If(var(name)) as known:
        known.otherwise()
        body()


message(TO_LAST, "$2", "$1")
unless("Who", lambda: message(LEAD + r"(.+?)" + SAYING + r"(.+)$", "$1", "$2"))
unless("Who", lambda: message(TELL, "$1", "$2"))
unless("Who", lambda: message(WITH_TEXT, "$1", "$2"))
unless("Who", lambda: message(NO_TEXT, "$1", None))

# ---- Calls

CALL = r"^(?:(?:make a call to|call to|call|phone|ring|dial) (?:my )?(.+?)(?: (?:please|now))?|(.+?) ?(?:ki|ku) (?:call|phone)\b.*|i (?:want|need) to (?:talk|speak) to (?:my )?(.+))$"


def call():
    with If(matches(CALL)):
        keep("Who", replace(CALL, "$1$2$3", var("Said")))


# WhatsApp has no link that starts a call, so its chat opens and the call button is one tap away.
WA_CALL = r"^(?:whatsapp call|(?:video )?call|phone|ring) (?:to )?(?:my )?(.+?) (?:on|in|from) whatsapp$|^whatsapp call (?:to )?(?:my )?(.+)$"


def whatsapp_call():
    with If(matches(WA_CALL)):
        keep("Who", replace(WA_CALL, "$1$2", var("Said")))
        keep("Writing", words("yes"))
        keep("Tap", words("yes"))


unless("Who", whatsapp_call)
unless("Who", call)

FAMILY = [(r"^(?:amma|mummy|mommy|mom|mother|mum)$", "amma\nmummy\nmom\nmother"), (r"^(?:nanna|daddy|dad|father|papa)$", "nanna\ndaddy\ndad\nfather"),
          (r"^(?:anna|annayya|brother|bro)$", "anna\nbrother"), (r"^(?:akka|sister|sis)$", "akka\nsister")]
with If(var("Who")):
    NUMBER = r"^\+?\d[\d\s-]{2,}$"
    with If(matches(NUMBER, var("Who"))) as digits:
        keep("Number", replace(r"[^0-9+]", "", var("Who")))
        keep("Person", var("Who"))
        digits.otherwise()
        keep("Names", var("Who"))
        for pattern, names in FAMILY:  # "call mummy" also finds a contact saved as Amma or Mom
            with If(matches(pattern, var("Who"))):
                keep("Names", words(names))
        group = new_id()
        do("repeat.each", GroupingIdentifier=group, WFControlFlowMode=0, WFInput=do("text.split", text=var("Names"), WFTextSeparator="New Lines"))
        found = do("filter.contacts", WFContentItemFilter={"WFSerializationType": "WFContentPredicateTableTemplate", "Value": {
            "WFActionParameterFilterPrefix": 1, "WFContentPredicateBoundedDate": False,
            "WFActionParameterFilterTemplates": [{"Property": "Name", "Operator": 99, "Removable": True,
                                                  "Values": {"Unit": 4, "String": text(var("Repeat Item"))}}]}})
        do("appendvariable", WFVariableName="People", WFInput=found)
        do("repeat.each", GroupingIdentifier=group, WFControlFlowMode=2)
        with If(var("People")) as anyone:
            anyone.otherwise()
            say("I can't find ", var("Who"), " in your contacts.")
            stop()
        keep("Person", var("People"))
        with If(do("count", Input=var("People"), WFCountType="Items"), more_than=1):
            keep("Person", do("choosefromlist", WFInput=var("People"), WFChooseFromListActionPrompt="Which one?"))
        phones = do("detect.phonenumber", WFInput=var("Person"))
        with If(phones) as has_number:
            has_number.otherwise()
            say(var("Person"), " has no phone number.")
            stop()
        keep("Number", do("getitemfromlist", WFInput=phones, WFItemSpecifier="First Item"))
    with If(var("Writing")) as writing:
        # WhatsApp wants the country code and digits only. A 10-digit number is taken as Indian.
        number = replace(r"[^0-9+]", "", var("Number"))
        number = replace(r"^0?([6-9][0-9]{9})$", "91$1", number)
        number = replace(r"^(?:\+|00)", "", number)
        say("Opening WhatsApp for ", var("Person"), ".")
        with If(var("Tap")):
            say("Tap the call button.")
        open_link("whatsapp://send?phone=", number, "&text=", do("urlencode", WFInput=text(var("Words")), WFEncodeMode="Encode"))
        writing.otherwise()
        say("Calling ", var("Person"), ".")
        do("com.apple.mobilephone.call", WFCallContact=var("Number"))
    stop()


# ---- Everything else: the first rule that fits acts, then the shortcut ends

def rule(pattern, body):
    with If(matches(pattern)):
        body()
        stop()


def pause(kind, line):
    def body():
        do("pausemusic", WFPlayPauseBehavior=kind)
        if line:
            say(line)
    return body


rule(r"^(?:pause|stop)(?: the| this)?(?: music| songs?| video)?$", pause("Pause", None))
rule(r"^(?:play|resume|continue)(?: the)? music$|^resume$", pause("Play", None))
SONG = r"^(?:(?:open|start) (?:youtube|spotify) (?:and )?)?play (?:me )?(?:a |the |some )?(.+?)(?: (?:on|in) (?:youtube|spotify))?$"


def play():
    query = do("urlencode", WFInput=text(replace(SONG, "$1", var("Said"))), WFEncodeMode="Encode")
    with If(matches(r"\bspotify\b")) as spotify:
        open_link("spotify:search:", query)
        spotify.otherwise()
        open_link("youtube://www.youtube.com/results?search_query=", query)


rule(SONG, play)

SWITCHES = [(r"(?:wi-?fi|wi fi)", "wifi.set", "Wi-Fi"), (r"bluetooth", "bluetooth.set", "Bluetooth"),
            (r"(?:mobile|cellular) data", "cellulardata.set", "Mobile data"), (r"(?:airplane|aeroplane|flight) mode", "airplanemode.set", "Airplane mode"),
            (r"(?:low power|power saving|battery saver)(?: mode)?", "lowpowermode.set", "Low power mode")]


def on_off(what, pattern, on, off):
    rule(r"\boff\b.*\b%s\b|\b%s\b.*\boff\b|\b(?:disable|stop)\b.*\b%s\b" % (pattern, pattern, pattern), off)
    rule(r"\bon\b.*\b%s\b|\b%s\b.*\bon\b|\benable\b.*\b%s\b" % (pattern, pattern, pattern), on)


for pattern, action, name in SWITCHES:
    on_off(name, pattern, lambda a=action, n=name: (do(a, OnValue=True), say(n, " is on.")), lambda a=action, n=name: (do(a, OnValue=False), say(n, " is off.")))
on_off("Torch", r"(?:torch|flash ?light|light)", lambda: do("flashlight", operation="set", state=1), lambda: do("flashlight", operation="set", state=0))


def level(word, action, key, detail):
    def put(value, line):
        do(action, **{key: value})
        say(*line)

    def to_number():
        n = replace(r"^.*?\b(100|\d{1,2})\b.*$", "$1", var("Said"))
        put(do("math", WFInput=n, WFMathOperation="\u00f7", WFMathOperand=100), (word, " is at ", n, " percent."))

    def step(sign, line):
        def body():
            now = do("getdevicedetails", WFDeviceDetail=detail)
            put(do("math", WFInput=now, WFMathOperation=sign, WFMathOperand=0.2), (line,))
        return body

    at = r"\b%s\b" % word.lower()
    rule(at + r".*\b(?:100|\d{1,2})\b", to_number)
    rule(at + r".*\b(?:full|max|maximum|highest)\b|\b(?:full|max|maximum)\b.*" + at, lambda: put(1, ("Full " + word.lower() + ".",)))
    rule(at + r".*\b(?:up|more|high|higher|increase)\b|\b(?:up|increase|raise|more)\b.*" + at, step("+", word + " up."))
    rule(at + r".*\b(?:down|less|low|lower|decrease|reduce)\b|\b(?:down|decrease|reduce|lower|less)\b.*" + at, step("-", word + " down."))


rule(r"^(?:mute|silent|be silent)$|\bmute\b.*\b(?:phone|volume|sound)\b|\bvolume\b.*\b(?:off|zero|mute)\b", lambda: do("setvolume", WFVolume=0))
level("Volume", "setvolume", "WFVolume", "Current Volume")
level("Brightness", "setbrightness", "WFBrightness", "Current Brightness")
rule(r"\b(?:battery|charge|charging)\b", lambda: say("Your battery is at ", do("getbatterylevel"), " percent."))

COUNT = [("half an hour", "30 minutes"), ("an hour", "1 hour"), ("a minute", "1 minute"), ("one", "1"), ("two", "2"), ("three", "3"), ("four", "4"), ("five", "5"), ("six", "6"),
         ("seven", "7"), ("eight", "8"), ("nine", "9"), ("ten", "10"), ("fifteen", "15"), ("twenty", "20"), ("thirty", "30")]


def timer():
    said = var("Said")
    for word, digit in COUNT:
        said = replace(r"\b%s\b" % word, digit, said)
    keep("Said", said)
    for unit, short in (("hour", "hr"), ("minute", "min"), ("second", "sec")):
        pattern = r"^.*?(\d+) ?-?%s.*$" % unit
        with If(matches(pattern)):
            n = replace(pattern, "$1", var("Said"))
            do("timer.start", WFDuration={"Value": {"Magnitude": n.value, "Unit": short}, "WFSerializationType": "WFQuantityFieldValue"})
            say("Timer started for ", n, " " + unit + "s.")
            stop()
    say("For how long? Say it like this: set a timer for 5 minutes.")


rule(r"\btimer\b", timer)

ALARM = r"^.*?\b(?:alarm|wake me(?: up)?)\b,?(?: (?:for|at|by|to))? (.+)$"


def alarm():
    at = replace(ALARM, "$1", var("Said"))
    do("com.apple.mobiletimer-framework.MobileTimerIntents.MTCreateAlarmIntent", name=text("Prasamsa"), dateComponents=text(at), allowsSnooze=True, OpenWhenRun=False,
       AppIntentDescriptor={"TeamIdentifier": "0000000000", "BundleIdentifier": "com.apple.clock", "Name": "Clock", "AppIntentIdentifier": "CreateAlarmIntent"})
    say("Alarm set for ", at, ".")


rule(ALARM, alarm)
WHEN = r"(?:(?:today|tomorrow|tonight|on|at|in|this|next)\b.*)"
REMIND = r"^(?:remind me|set a reminder|add a reminder)(?: (?:to|that|about|for))? (.+?) (%s)$" % WHEN
REMIND_FIRST = r"^(?:remind me|set a reminder|add a reminder) (%s?) (?:to|that|about) (.+)$" % WHEN
REMIND_PLAIN = r"^(?:remind me|set a reminder|add a reminder)(?: (?:to|that|about|for))? (.+)$"


def reminder(pattern, what, when):
    def body():
        title = replace(pattern, what, var("Said"))
        if when:
            at = replace(pattern, when, var("Said"))
            do("addnewreminder", WFCalendarItemTitle=text(title), WFAlertEnabled="Alert", WFAlertCondition="At Time", WFAlertCustomTime=text(at))
            say("Okay. I will remind you to ", title, " ", at, ".")
        else:
            do("addnewreminder", WFCalendarItemTitle=text(title))
            say("Added to your reminders.")
    return body


rule(REMIND_FIRST, reminder(REMIND_FIRST, "$2", "$1"))
rule(REMIND, reminder(REMIND, "$1", "$2"))
rule(REMIND_PLAIN, reminder(REMIND_PLAIN, "$1", None))

NOTE = r"^(?:(?:make|take|create|write|add|new) )?(?:(?:a|the) )?note(?: down)?[,:]?(?: (?:that|saying|to))? (.+)$"


def note():
    do("com.apple.mobilenotes.SharingExtension", WFCreateNoteInput=text(replace(NOTE, "$1", var("Said"))), OpenWhenRun=False,
       AppIntentDescriptor={"TeamIdentifier": "0000000000", "BundleIdentifier": "com.apple.mobilenotes", "Name": "Notes", "AppIntentIdentifier": "CreateNoteLinkAction"})
    say("Noted.")


rule(NOTE, note)


def clock(style, *line):
    return lambda: say(line[0], do("format.date", WFDate=text(NOW), WFDateFormatStyle="Custom", WFDateFormat=style), ".")


rule(r"\bwhat(?:['\u2019]?s| is)? (?:the )?time\b(?! in\b)|\btime (?:is it|now)\b|^time$", clock("h:mm a", "It is "))
rule(r"\bwhat(?:['\u2019]?s| is)? (?:the |today['\u2019]?s )?(?:date|day)\b|\bwhat day\b|^date$", clock("EEEE, d MMMM", "Today is "))

# ---- Apps. Ids of the other companies' apps were checked in Apple's India App Store on 2026-12-25.

APPS = [("YouTube Music", "youtube music", "com.google.ios.youtubemusic"), ("YouTube", "you ?tube", "com.google.ios.youtube"), ("WhatsApp", "whatsapp|chats?", "net.whatsapp.WhatsApp"),
        ("Instagram", "instagram|insta", "com.burbn.instagram"), ("Telegram", "telegram", "ph.telegra.Telegraph"), ("Facebook", "facebook", "com.facebook.Facebook"),
        ("Messenger", "messenger", "com.facebook.Messenger"), ("Snapchat", "snap ?chat", "com.toyopagroup.picaboo"), ("X", "x|twitter", "com.atebits.Tweetie2"),
        ("LinkedIn", "linked ?in", "com.linkedin.LinkedIn"), ("Gmail", "g ?mail", "com.google.Gmail"), ("Google Maps", "google maps?", "com.google.Maps"), ("Chrome", "(?:google )?chrome", "com.google.chrome.ios"),
        ("Google Photos", "google photos?", "com.google.photos"), ("Google Pay", "google pay|g ?pay", "com.google.paisa"), ("Google", "google", "com.google.GoogleMobile"),
        ("Spotify", "spotify", "com.spotify.client"), ("Netflix", "netflix", "com.netflix.Netflix"), ("JioHotstar", "(?:jio ?|disney ?)?hot ?star", "in.startv.hotstar"),
        ("Amazon", "amazon", "com.amazon.AmazonIN"), ("Flipkart", "flip ?kart", "com.appflipkart.flipkart"), ("PhonePe", "phone ?pe|phone ?pay", "com.phonepe.PhonePeApp"), ("Paytm", "pay ?tm", "com.one97.paytm"),
        ("Swiggy", "swiggy", "bundl.swiggy"), ("Zomato", "zomato", "com.zomato.zomato"), ("Uber", "uber", "com.ubercab.UberClient"), ("Ola", "ola", "olacabs.OlaCabs"), ("MyJio", "(?:my )?jio", "com.jio.myjio"),
        ("ChatGPT", "chat ?gpt", "com.openai.chat"), ("Claude", "claude|cloud", "com.anthropic.claude"), ("GitHub", "git ?hub", "com.github.stormbreaker.prod"),
        ("Phone", "phone|dialer", "com.apple.mobilephone"), ("Messages", "messages?|sms", "com.apple.MobileSMS"), ("Contacts", "contacts?", "com.apple.MobileAddressBook"), ("FaceTime", "face ?time", "com.apple.facetime"),
        ("Camera", "camera", "com.apple.camera"), ("Photos", "photos?|gallery", "com.apple.mobileslideshow"), ("Music", "(?:apple )?music", "com.apple.Music"), ("Maps", "(?:apple )?maps?", "com.apple.Maps"),
        ("Safari", "safari|browser", "com.apple.mobilesafari"), ("Settings", "settings?", "com.apple.Preferences"), ("Calendar", "calendar", "com.apple.mobilecal"), ("Clock", "clock", "com.apple.mobiletimer"),
        ("Notes", "notes?", "com.apple.mobilenotes"), ("Reminders", "reminders?", "com.apple.reminders"), ("Mail", "mail|email", "com.apple.mobilemail"), ("App Store", "app ?store", "com.apple.AppStore"),
        ("Calculator", "calculator", "com.apple.calculator"), ("Files", "files?", "com.apple.DocumentsApp"), ("Weather", "weather", "com.apple.weather"), ("Shortcuts", "shortcuts?", "com.apple.shortcuts")]
OPEN = r"^(?:(?:open|launch|start|go to|show me|show) (?:the |my )?(.+?)(?: app)?|(.+?) open (?:chey|cheyi|cheyyi|cheyyandi))$"


def open_app():
    keep("App", replace(OPEN, "$1$2", var("Said")))
    for name, pattern, bundle in APPS:
        with If(matches("^(?:%s)$" % pattern, var("App"))):
            chosen = {"BundleIdentifier": bundle, "Name": name}
            if bundle.startswith("com.apple."):
                chosen["TeamIdentifier"] = "0000000000"
            do("openapp", WFAppIdentifier=bundle, WFSelectedApp=chosen)
            stop()
    say("I don't know the app ", var("App"), " yet.")


rule(OPEN, open_app)

# ---- Small talk

TALK = [(r"what are you doing|em chest\w*|what['\u2019]?s up$", "Just waiting for you. Tell me what you need."), (r"how are you|ela unn?av\w*|bagunn?av\w*", "I am doing great. How are you?"),
        (r"who are you|what['\u2019]?s your name|your name", "I am Prasamsa, your own assistant, living on this iPhone."), (r"who (?:made|built|created) you", "You did."),
        (r"what can you do|help me|^help$", "I can call people, write WhatsApp messages, open apps, play songs, change the volume, set timers, alarms and reminders, take notes, and tell you the battery, time and date."),
        (r"thank(?:s| you)|thanks", "You are welcome."), (r"good morning", "Good morning. Have a lovely day."), (r"good night", "Good night. Sleep well."), (r"good (?:evening|afternoon)", "Good to hear you. What shall I do?"),
        (r"i love you", "That is sweet. I am always here for you."), (r"i(?: a|['\u2019])m (?:fine|good|great|okay|ok)", "Glad to hear that."), (r"i(?: a|['\u2019])m (?:sad|tired|bored|not well)", "I am sorry. Shall I play some songs? Just say, play songs."),
        (r"\bjoke\b", "Why did the phone wear glasses? It lost its contacts."), (r"^(?:hello|hi|hey)$|^$", "Hello. What can I do for you?"), (r"^(?:bye|goodbye|see you|cancel|nothing|never mind)$", "Okay. Call me any time.")]
for pattern, answer in TALK:
    rule(pattern, lambda a=answer: say(a))
say("I can't do that one yet. You said: ", var("Said"), ".")

shortcut = {
    "WFWorkflowActions": actions, "WFWorkflowClientVersion": "3218.0.4.100", "WFWorkflowMinimumClientVersion": 900, "WFWorkflowMinimumClientVersionString": "900",
    "WFWorkflowIcon": {"WFWorkflowIconGlyphNumber": 59511, "WFWorkflowIconStartColor": 4292940544}, "WFWorkflowImportQuestions": [],
    "WFWorkflowInputContentItemClasses": [], "WFWorkflowOutputContentItemClasses": [], "WFWorkflowTypes": [], "WFWorkflowHasOutputFallback": False, "WFWorkflowHasShortcutInputVariables": False,
}
if __name__ == "__main__":
    with open(sys.argv[1], "wb") as f:
        plistlib.dump(shortcut, f)
    print("%s: %d actions, %d apps" % (sys.argv[1], len(actions), len(APPS)))
