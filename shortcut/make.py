"""Writes the Prasamsa shortcut: python shortcut/make.py shortcut/Prasamsa.plist

This is only the engine, installed once. What it understands and answers comes from rules.py: the shortcut reads
https://chakradharreddy1606137.github.io/vinu/prasamsa.txt at most once an hour, after your command is done, and keeps
a copy on the phone. Without a saved copy it uses builtin.txt, which is packed inside. So a change in rules.py reaches
the iPhone by itself. Contacts, messages and what you say never leave the phone through this file.

Only when this file changes: cp web/prasamsa.txt shortcut/builtin.txt, run it, and sign again (free, no account):
curl --fail -H "Content-Type: application/octet-stream" --data-binary @shortcut/Prasamsa.plist -o shortcut/Prasamsa-signed.shortcut https://sign.shortcuty.app/api/v1/sign
sha256sum -b shortcut/Prasamsa.plist shortcut/Prasamsa-signed.shortcut > shortcut/signed.sha256
Apple keeps a copy of every signed shortcut; its page has the Add Shortcut button and is linked in web/hands.js.
"""
import plistlib
import os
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
INPUT = Ref({"Type": "ExtensionInput"})  # a sentence the home screen app sends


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

    def __init__(self, value, equals=None, contains=None, more_than=None):
        self.group = new_id()
        test = {"WFCondition": 100}  # has any value
        if equals is not None:
            test = {"WFCondition": 4, "WFConditionalActionString": equals}
        if contains is not None:
            test = {"WFCondition": 99, "WFConditionalActionString": contains}
        if more_than is not None:
            test = {"WFCondition": 2, "WFNumberValue": str(more_than)}
        do("conditional", GroupingIdentifier=self.group, WFControlFlowMode=0, WFInput={"Type": "Variable", "Variable": value.attachment()}, **test)

    def __enter__(self):
        return self

    def otherwise(self):
        do("conditional", GroupingIdentifier=self.group, WFControlFlowMode=1)

    def __exit__(self, *problem):
        do("conditional", GroupingIdentifier=self.group, WFControlFlowMode=2)


class Each:
    def __init__(self, items):
        self.group = new_id()
        do("repeat.each", GroupingIdentifier=self.group, WFControlFlowMode=0, WFInput=items)

    def __enter__(self):
        return var("Repeat Item")

    def __exit__(self, *problem):
        do("repeat.each", GroupingIdentifier=self.group, WFControlFlowMode=2)


def matches(pattern, *source):
    """The first text is the pattern. An empty source must be avoided by putting a bar in front, see filled()."""
    pattern = text(pattern) if isinstance(pattern, Ref) else pattern
    return do("text.match", WFMatchTextPattern=pattern, WFMatchTextCaseSensitive=False, text=text(*source))


def filled(value):
    """Is there anything in it? The bar keeps the text from being empty, which not every action likes."""
    return If(matches(r"^\|\s*\S", "|", value))


def replace(pattern, by, source, regex=True):
    pattern, by = (text(x) if isinstance(x, Ref) else x for x in (pattern, by))
    return do("text.replace", WFReplaceTextFind=pattern, WFReplaceTextReplace=by, WFInput=text(source), WFReplaceTextRegularExpression=regex, WFReplaceTextCaseSensitive=False)


def keep(name, value):
    do("setvariable", WFVariableName=name, WFInput=value)


def words(*parts):
    return do("gettext", WFTextActionText=text(*parts))


def value(key, source):
    return do("getvalueforkey", WFGetDictionaryValueType="Value", WFDictionaryKey=text(key), WFInput=source)


def simple(source):
    """The word as a key: small letters and digits only."""
    return replace(r"[^a-z0-9]+", "", do("text.changecase", text=text(source), WFCaseType="lowercase"))


def answer(name, about):
    keep("Say", value(name, var("Texts")))
    keep("Value", about)


def speak():
    """Says the kept sentence once."""
    with filled(var("Say")):
        line = replace("{v}", var("Value"), var("Say"), regex=False)
        with If(var("Language"), equals="te-IN") as telugu:
            do("speaktext", WFText=text(line), WFSpeakTextWait=True, WFSpeakTextLanguage="te-IN")
            telugu.otherwise()
            do("speaktext", WFText=text(line), WFSpeakTextWait=True)
    keep("Say", words(" "))


def listen():
    with If(var("Language"), equals="te-IN") as telugu:
        keep("Heard", do("dictatetext", WFSpeechLanguage="te-IN", WFDictateTextStopListening="After Pause"))
        telugu.otherwise()
        keep("Heard", do("dictatetext", WFSpeechLanguage="en-IN", WFDictateTextStopListening="After Pause"))
    return var("Heard")


def open_link(*parts):
    do("openurl", WFInput=do("url", WFURLActionURL=text(*parts)))


def encoded(source):
    return do("urlencode", WFInput=text(source), WFEncodeMode="Encode")


def saved(path):
    return do("documentpicker.open", WFGetFilePath=path, WFFileErrorIfNotFound=False)


def save(path, what):
    do("documentpicker.save", WFInput=what, WFAskWhereToSave=False, WFFileDestinationPath=path, WFSaveFileOverwrite=True)


def when(kind):
    return If(var("Do"), equals=kind)


# ---- The rules: the copy saved on the phone if it is whole, else the one packed in here

LINK = "https://chakradharreddy1606137.github.io/vinu/prasamsa.txt"
WHOLE = r'^\|\{"prasamsa":1,[\s\S]*"end":"ok"\}\s*$'
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "builtin.txt"), encoding="ascii") as f:
    keep("Text", words(f.read().strip()))
copy = saved("Prasamsa/rules.txt")
with If(copy):
    copy_text = do("detect.text", WFInput=copy)
    with If(matches(WHOLE, "|", copy_text)):
        keep("Text", copy_text)
keep("Rules", do("detect.dictionary", WFInput=var("Text")))
keep("Texts", value("texts", var("Rules")))
keep("Language", value("listen", var("Rules")))
keep("Say", words(" "))
keep("Value", words(" "))
keep("Do", words("unknown"))

# ---- Listen, tidy the words, find the first rule that fits

with If(INPUT) as sent:
    keep("Said", words(INPUT))
    sent.otherwise()
    keep("Said", listen())
with Each(value("clean", var("Rules"))) as item:
    keep("Said", replace(value("f", item), value("r", item), var("Said")))
with filled(var("Said")) as something:
    something.otherwise()
    keep("Said", words("hello"))
with Each(value("rules", var("Rules"))) as item:
    with If(var("Found")) as found:
        found.otherwise()
        pattern = value("p", item)
        with If(matches(pattern, var("Said"))):
            keep("Found", words("yes"))
            keep("Do", value("do", item))
            for name, key in (("A", "a"), ("B", "b"), ("Say", "s")):
                keep(name, replace(pattern, value(key, item), var("Said")))
with when("unknown"):
    answer("unknown", var("Said"))

# ---- People: calls, messages and WhatsApp chats

for kind in ("call", "message", "chat"):
    with when(kind):
        keep("Person needed", words("yes"))
with If(var("Person needed")):
    with If(matches(r"^\+?\d[\d\s-]{2,}$", var("A"))) as digits:
        keep("Number", replace(r"[^0-9+]", "", var("A")))
        keep("Person", var("A"))
        digits.otherwise()
        keep("Names", var("A"))
        family = value(simple(var("A")), value("names", var("Rules")))
        with If(family):
            keep("Names", family)
        with Each(do("text.split", text=var("Names"), WFTextSeparator="New Lines")) as name:
            do("appendvariable", WFVariableName="People", WFInput=do("filter.contacts", WFContentItemFilter={
                "WFSerializationType": "WFContentPredicateTableTemplate", "Value": {
                    "WFActionParameterFilterPrefix": 1, "WFContentPredicateBoundedDate": False,
                    "WFActionParameterFilterTemplates": [{"Property": "Name", "Operator": 99, "Removable": True, "Values": {"Unit": 4, "String": text(name)}}]}}))
        with If(var("People")) as anyone:
            keep("Person", var("People"))
            with If(do("count", Input=var("People"), WFCountType="Items"), more_than=1):
                keep("Person", do("choosefromlist", WFInput=var("People"), WFChooseFromListActionPrompt="Which one?"))
            phones = do("detect.phonenumber", WFInput=var("Person"))
            with If(phones) as has_number:
                keep("Number", do("getitemfromlist", WFInput=phones, WFItemSpecifier="First Item"))
                has_number.otherwise()
                answer("nonumber", var("Person"))
            anyone.otherwise()
            answer("nobody", var("A"))
    with If(var("Number")):
        keep("Value", var("Person"))
        with when("call") as calling:
            speak()
            do("com.apple.mobilephone.call", WFCallContact=var("Number"))
            calling.otherwise()
            keep("Words", var("B"))
            with when("message"):
                with filled(var("B")) as known:
                    known.otherwise()
                    keep("Later", var("Say"))
                    keep("Say", value("ask", var("Texts")))
                    speak()
                    keep("Words", listen())
                    keep("Say", var("Later"))
            # WhatsApp wants the country code and digits only. A 10-digit number is taken as Indian.
            number = replace(r"[^0-9+]", "", var("Number"))
            number = replace(r"^0?([6-9][0-9]{9})$", "91$1", number)
            number = replace(r"^(?:\+|00)", "", number)
            speak()
            open_link("whatsapp://send?phone=", number, "&text=", encoded(var("Words")))

# ---- Apps. Ids of the other companies' apps were checked in Apple's India App Store on 2026-12-25.

APPS = [("YouTube Music", "com.google.ios.youtubemusic"), ("YouTube", "com.google.ios.youtube"), ("WhatsApp", "net.whatsapp.WhatsApp"), ("Instagram", "com.burbn.instagram"),
        ("Telegram", "ph.telegra.Telegraph"), ("Facebook", "com.facebook.Facebook"), ("Messenger", "com.facebook.Messenger"), ("Snapchat", "com.toyopagroup.picaboo"),
        ("X", "com.atebits.Tweetie2"), ("LinkedIn", "com.linkedin.LinkedIn"), ("Gmail", "com.google.Gmail"), ("Google Maps", "com.google.Maps"),
        ("Chrome", "com.google.chrome.ios"), ("Google Photos", "com.google.photos"), ("Google Pay", "com.google.paisa"), ("Google", "com.google.GoogleMobile"),
        ("Spotify", "com.spotify.client"), ("Netflix", "com.netflix.Netflix"), ("JioHotstar", "in.startv.hotstar"), ("Amazon", "com.amazon.AmazonIN"),
        ("Flipkart", "com.appflipkart.flipkart"), ("PhonePe", "com.phonepe.PhonePeApp"), ("Paytm", "com.one97.paytm"), ("Swiggy", "bundl.swiggy"),
        ("Zomato", "com.zomato.zomato"), ("Uber", "com.ubercab.UberClient"), ("Ola", "olacabs.OlaCabs"), ("MyJio", "com.jio.myjio"),
        ("ChatGPT", "com.openai.chat"), ("Claude", "com.anthropic.claude"), ("GitHub", "com.github.stormbreaker.prod"), ("Phone", "com.apple.mobilephone"),
        ("Messages", "com.apple.MobileSMS"), ("Contacts", "com.apple.MobileAddressBook"), ("FaceTime", "com.apple.facetime"), ("Camera", "com.apple.camera"),
        ("Photos", "com.apple.mobileslideshow"), ("Music", "com.apple.Music"), ("Maps", "com.apple.Maps"), ("Safari", "com.apple.mobilesafari"),
        ("Settings", "com.apple.Preferences"), ("Calendar", "com.apple.mobilecal"), ("Clock", "com.apple.mobiletimer"), ("Notes", "com.apple.mobilenotes"),
        ("Reminders", "com.apple.reminders"), ("Mail", "com.apple.mobilemail"), ("App Store", "com.apple.AppStore"), ("Calculator", "com.apple.calculator"),
        ("Files", "com.apple.DocumentsApp"), ("Weather", "com.apple.weather"), ("Shortcuts", "com.apple.shortcuts")]
with when("app"):
    app = value(simple(var("A")), value("apps", var("Rules")))
    with If(app) as known:
        keep("App", app)
        with If(var("App"), contains="://") as by_link:
            open_link(var("App"))
            by_link.otherwise()
            for name, bundle in APPS:
                with If(var("App"), equals=name):
                    chosen = {"BundleIdentifier": bundle, "Name": name}
                    if bundle.startswith("com.apple."):
                        chosen["TeamIdentifier"] = "0000000000"
                    do("openapp", WFAppIdentifier=bundle, WFSelectedApp=chosen)
        known.otherwise()
        answer("noapp", var("A"))

# ---- "Set up": touches each thing once, so that iPhone asks for all access now and not later

with when("setup"):
    do("filter.contacts", WFContentItemSortProperty="Name", WFContentItemSortOrder="A to Z", WFContentItemLimitEnabled=True, WFContentItemLimitNumber=1)
    keep("Value", do("getbatterylevel"))

# ---- Everything else

with when("search"):
    open_link(var("B"), encoded(var("A")))
with when("link"):
    open_link(var("A"))
with when("pause"):
    do("pausemusic", WFPlayPauseBehavior="Pause")
with when("play"):
    do("pausemusic", WFPlayPauseBehavior="Play")
for kind, action in (("wifi", "wifi.set"), ("bluetooth", "bluetooth.set"), ("data", "cellulardata.set"), ("airplane", "airplanemode.set"), ("lowpower", "lowpowermode.set")):
    for state, on in (("-on", True), ("-off", False)):
        with when(kind + state):
            do(action, OnValue=on)
with when("torch-on"):
    do("flashlight", operation="set", state=1)
with when("torch-off"):
    do("flashlight", operation="set", state=0)
for kind, action, key, detail in (("volume", "setvolume", "WFVolume", "Current Volume"), ("brightness", "setbrightness", "WFBrightness", "Current Brightness")):
    with when(kind):
        do(action, **{key: do("math", WFInput=var("A"), WFMathOperation="\u00f7", WFMathOperand=100)})
    for step, sign in (("-up", "+"), ("-down", "-")):
        with when(kind + step):
            do(action, **{key: do("math", WFInput=do("getdevicedetails", WFDeviceDetail=detail), WFMathOperation=sign, WFMathOperand=0.2)})
with when("battery"):
    keep("Value", do("getbatterylevel"))
with when("clock"):
    keep("Value", do("format.date", WFDate=text(NOW), WFDateFormatStyle="Custom", WFDateFormat=text(var("A"))))


def start_timer(amount, unit):
    do("timer.start", WFDuration={"Value": {"Magnitude": amount.value, "Unit": unit}, "WFSerializationType": "WFQuantityFieldValue"})


with when("timer"):
    keep("Value", var("A"))
    digit = value(simple(var("A")), value("numbers", var("Rules")))
    with If(digit):
        keep("Value", digit)
    for unit, short in (("hour", "hr"), ("minute", "min"), ("second", "sec")):
        with If(var("B"), contains=unit):
            start_timer(var("Value"), short)
with when("timer-more"):
    hours = do("math", WFInput=var("A"), WFMathOperation="\u00d7", WFMathOperand=60)
    start_timer(do("math", WFInput=hours, WFMathOperation="+", WFMathOperand=var("B")), "min")
with when("alarm"):
    do("com.apple.mobiletimer-framework.MobileTimerIntents.MTCreateAlarmIntent", name=text("Prasamsa"), dateComponents=text(var("A")), allowsSnooze=True, OpenWhenRun=False,
       AppIntentDescriptor={"TeamIdentifier": "0000000000", "BundleIdentifier": "com.apple.clock", "Name": "Clock", "AppIntentIdentifier": "CreateAlarmIntent"})
with when("reminder"):
    with filled(var("B")) as timed:
        do("addnewreminder", WFCalendarItemTitle=text(var("A")), WFAlertEnabled="Alert", WFAlertCondition="At Time", WFAlertCustomTime=text(var("B")))
        timed.otherwise()
        do("addnewreminder", WFCalendarItemTitle=text(var("A")))
with when("note"):
    do("com.apple.mobilenotes.SharingExtension", WFCreateNoteInput=text(var("A")), OpenWhenRun=False,
       AppIntentDescriptor={"TeamIdentifier": "0000000000", "BundleIdentifier": "com.apple.mobilenotes", "Name": "Notes", "AppIntentIdentifier": "CreateNoteLinkAction"})
speak()

# ---- New rules from the link, after the command is done: once an hour, or now when you say "update yourself"

hour = do("format.date", WFDate=text(NOW), WFDateFormatStyle="Custom", WFDateFormat="yyyy-MM-dd-HH")
keep("Last", words("never"))
last = saved("Prasamsa/checked.txt")
with If(last):
    keep("Last", do("detect.text", WFInput=last))
with when("update"):
    keep("Last", words("never"))
with If(var("Last"), contains=text(hour)) as checked:
    checked.otherwise()
    save("Prasamsa/checked.txt", words(hour))  # first, so that being offline can disturb you at most once an hour
    answer("offline", words(" "))
    with If(do("getipaddress", WFIPAddressSourceOption="External", WFIPAddressTypeOption="IPv4")):
        fresh = do("detect.text", WFInput=do("downloadurl", WFURL=text(LINK, "?", hour), WFHTTPMethod="GET"))
        with If(matches(WHOLE, "|", fresh)):
            save("Prasamsa/rules.txt", fresh)
            answer("updated", value("version", do("detect.dictionary", WFInput=fresh)))
    with when("update"):
        speak()

shortcut = {
    "WFWorkflowActions": actions, "WFWorkflowClientVersion": "3218.0.4.100", "WFWorkflowMinimumClientVersion": 900, "WFWorkflowMinimumClientVersionString": "900",
    "WFWorkflowIcon": {"WFWorkflowIconGlyphNumber": 59511, "WFWorkflowIconStartColor": 4292940544}, "WFWorkflowImportQuestions": [],
    "WFWorkflowInputContentItemClasses": ["WFStringContentItem"], "WFWorkflowOutputContentItemClasses": [], "WFWorkflowTypes": [], "WFWorkflowHasOutputFallback": False, "WFWorkflowHasShortcutInputVariables": True,
}
if __name__ == "__main__":
    with open(sys.argv[1], "wb") as f:
        plistlib.dump(shortcut, f)
    print("%s: %d actions, %d apps" % (sys.argv[1], len(actions), len(APPS)))
