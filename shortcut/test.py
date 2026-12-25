"""Runs the finished shortcut file in a small copy of Apple's Shortcuts app and checks what each sentence does.
python shortcut/test.py shortcut/Prasamsa.plist web/prasamsa.txt

It cannot prove that the iPhone behaves the same way, only that the logic and the wiring are right.
"""
import json
import plistlib
import re
import sys
from urllib.parse import quote, unquote

with open(sys.argv[1], "rb") as f:
    ACTIONS = plistlib.load(f)["WFWorkflowActions"]
CONTACTS = {"Amma": ["+91 98765 43210"], "Ravi Kumar": ["098765 00001", "040 1234567"], "Suresh Office": ["9876500002"], "Suresh Home": ["9876500003"], "Sam": ["+1 415 555 0123"], "Kiran": []}


class Done(Exception):
    pass


def shown(value):
    if value is None:
        return ""
    if isinstance(value, list):
        return "\n".join(shown(v) for v in value)
    return "%g" % value if isinstance(value, float) else str(value)


class Phone:
    """What stays between two runs: the saved files, the clock and the internet."""

    def __init__(self, link=None, hour="2026-12-25-14"):
        self.files, self.link, self.hour, self.loads = {}, link, hour, 0  # link None: no internet


def run(*spoken, phone=None, sent=None):
    phone = phone or Phone()
    spoken, did, out, var = list(spoken), [], {}, {}

    def get(ref):
        kind = ref["Type"]
        if kind == "ActionOutput":
            assert ref["OutputUUID"] in out, "uses the result of an action that did not run"
            return out[ref["OutputUUID"]]
        if kind == "ExtensionInput":
            return sent
        return "NOW" if kind == "CurrentDate" else var.get(ref["VariableName"])

    def read(p):
        if not isinstance(p, dict) or "WFSerializationType" not in p:
            return p
        if p["WFSerializationType"] == "WFTextTokenAttachment":
            return get(p["Value"])
        assert p["WFSerializationType"] == "WFTextTokenString", p
        string, spots = p["Value"]["string"], p["Value"].get("attachmentsByRange", {})
        assert string.count("\ufffc") == len(spots), string
        for spot, ref in sorted(spots.items(), key=lambda s: -int(s[0][1:].split(",")[0])):
            at = int(spot[1:].split(",")[0])
            assert string[at] == "\ufffc", (spot, string)
            string = string[:at] + shown(get(ref)) + string[at + 1:]
        return string

    ends, opened = {}, {}
    for i, a in enumerate(ACTIONS):
        p = a["WFWorkflowActionParameters"]
        if "GroupingIdentifier" in p:
            ends.setdefault(p["GroupingIdentifier"], {})[p["WFControlFlowMode"]] = i
    at, steps = 0, 0
    try:
        while at < len(ACTIONS):
            steps += 1
            assert steps < 20000, "never ends"
            a = ACTIONS[at]
            name, p = a["WFWorkflowActionIdentifier"].replace("is.workflow.actions.", ""), a["WFWorkflowActionParameters"]
            result, here = None, at
            at += 1
            if name == "conditional":
                group, mode = ends[p["GroupingIdentifier"]], p["WFControlFlowMode"]
                if mode == 0:
                    value = read(p["WFInput"]["Variable"])
                    kind = p["WFCondition"]
                    if kind == 100:
                        yes = value not in (None, "", [])
                    elif kind == 2:
                        yes = float(value) > float(p["WFNumberValue"])
                    else:
                        assert kind in (4, 99), kind
                        want, have = read(p["WFConditionalActionString"]).lower(), shown(value).lower()
                        yes = want == have if kind == 4 else want in have
                    if not yes:
                        at = group.get(1, group[2]) + 1
                elif mode == 1:
                    at = group[2] + 1
                continue
            if name == "repeat.each":
                group = p["GroupingIdentifier"]
                if p["WFControlFlowMode"] == 0:
                    opened[group] = list(read(p["WFInput"]))
                if opened[group]:
                    var["Repeat Item"] = opened[group].pop(0)
                    at = ends[group][0] + 1
                else:
                    at = ends[group][2] + 1
                continue
            if name == "dictatetext":
                result = spoken.pop(0)
            elif name in ("gettext", "url"):
                result = read(p["WFTextActionText" if name == "gettext" else "WFURLActionURL"])
            elif name == "text.match":
                assert not p["WFMatchTextCaseSensitive"]
                source, pattern = read(p["text"]), read(p["WFMatchTextPattern"])
                assert source and pattern, "matches an empty text"
                m = re.search(pattern, source, re.I)
                result = [m.group(0) or " "] if m else []
            elif name == "text.replace":
                find, by, source = read(p["WFReplaceTextFind"]), read(p["WFReplaceTextReplace"]), read(p["WFInput"])
                assert find, "replaces an empty text"
                result = re.sub(find, re.sub(r"\$(\d)", r"\\g<\1>", by), source, flags=re.I) if p["WFReplaceTextRegularExpression"] else source.replace(find, by)
            elif name == "text.changecase":
                assert p["WFCaseType"] == "lowercase"
                result = read(p["text"]).lower()
            elif name == "detect.dictionary":
                result = json.loads(shown(read(p["WFInput"])))
            elif name == "getvalueforkey":
                key, source = read(p["WFDictionaryKey"]), read(p["WFInput"])
                assert "." not in key and isinstance(source, dict), key
                result = source.get(key)
            elif name == "detect.text":
                result = shown(read(p["WFInput"]))
            elif name == "documentpicker.open":
                assert p["WFFileErrorIfNotFound"] is False
                result = phone.files.get(p["WFGetFilePath"])
            elif name == "documentpicker.save":
                assert p["WFSaveFileOverwrite"] and not p["WFAskWhereToSave"]
                phone.files[p["WFFileDestinationPath"]] = shown(read(p["WFInput"]))
            elif name == "getipaddress":
                result = "203.0.113.7" if phone.link is not None else None
            elif name == "downloadurl":
                assert read(p["WFURL"]) == "https://chakradharreddy1606137.github.io/vinu/prasamsa.txt?" + phone.hour and phone.link is not None
                phone.loads += 1
                result = phone.link
            elif name == "text.split":
                result = shown(read(p["text"])).split("\n")
            elif name == "setvariable":
                var[p["WFVariableName"]] = read(p["WFInput"])
            elif name == "appendvariable":
                var[p["WFVariableName"]] = (var.get(p["WFVariableName"]) or []) + read(p["WFInput"])
            elif name == "filter.contacts" and "WFContentItemFilter" not in p:
                assert p["WFContentItemLimitEnabled"] and p["WFContentItemLimitNumber"] == 1
                did.append("contacts")
                result = list(CONTACTS)[:1]
            elif name == "filter.contacts":
                f = p["WFContentItemFilter"]["Value"]["WFActionParameterFilterTemplates"][0]
                assert (f["Property"], f["Operator"]) == ("Name", 99)
                result = [c for c in CONTACTS if read(f["Values"]["String"]).lower() in c.lower()]
            elif name == "count":
                result = len(read(p["Input"]))
            elif name == "choosefromlist":
                did.append("ask which: " + ", ".join(read(p["WFInput"])))
                result = read(p["WFInput"])[0]
            elif name == "detect.phonenumber":
                result = CONTACTS[shown(read(p["WFInput"]))]
            elif name == "getitemfromlist":
                result = read(p["WFInput"])[0]
            elif name == "urlencode":
                result = quote(read(p["WFInput"]), safe="")
            elif name == "math":
                x, y = float(read(p["WFInput"])), float(read(p["WFMathOperand"]))
                result = {"\u00f7": x / (y or 1), "\u00d7": x * y, "+": x + y, "-": x - y}[p["WFMathOperation"]]
            elif name == "getdevicedetails":
                result = 0.5
            elif name == "getbatterylevel":
                result = 87
            elif name == "format.date":
                assert read(p["WFDate"]) == "NOW"
                style = read(p["WFDateFormat"])
                result = phone.hour if style == "yyyy-MM-dd-HH" else "<" + style + ">"
            elif name == "exit":
                raise Done
            elif name == "speaktext":
                did.append("say " + read(p["WFText"]))
            elif name == "openurl":
                did.append("link " + unquote(read(p["WFInput"])))
            elif name == "openapp":
                assert p["WFAppIdentifier"] == p["WFSelectedApp"]["BundleIdentifier"]
                did.append("app " + p["WFSelectedApp"]["Name"])
            elif name == "com.apple.mobilephone.call":
                did.append("call " + read(p["WFCallContact"]))
            elif name == "timer.start":
                did.append("timer %s %s" % (shown(get(p["WFDuration"]["Value"]["Magnitude"])), p["WFDuration"]["Value"]["Unit"]))
            elif name.endswith("MTCreateAlarmIntent"):
                did.append("alarm " + read(p["dateComponents"]))
            elif name == "addnewreminder":
                did.append("reminder %s @ %s" % (read(p["WFCalendarItemTitle"]), read(p.get("WFAlertCustomTime", "-"))))
            elif name == "com.apple.mobilenotes.SharingExtension":
                did.append("note " + read(p["WFCreateNoteInput"]))
            elif name in ("setvolume", "setbrightness"):
                did.append("%s %.2f" % (name, read(p.get("WFVolume", p.get("WFBrightness")))))
            elif name == "flashlight":
                did.append("torch %d" % p["state"])
            elif name == "pausemusic":
                did.append("music " + p["WFPlayPauseBehavior"])
            elif name.endswith(".set"):
                did.append("%s %s" % (name, p["OnValue"]))
            else:
                raise AssertionError("the test does not know " + name)
            out[ACTIONS[here]["WFWorkflowActionParameters"]["UUID"]] = result
    except Done:
        pass
    return did


WA = "link whatsapp://send?phone="
CASES = [  # what is said (then what is said when it asks), what must happen
    (["Prasamsa open YouTube"], ["app YouTube"]), (["Open WhatsApp."], ["app WhatsApp"]), (["Open what's app"], ["app WhatsApp"]), (["open my camera"], ["app Camera"]),
    (["launch the Instagram app"], ["app Instagram"]), (["youtube open cheyi"], ["app YouTube"]), (["open Google Maps"], ["app Google Maps"]), (["open maps"], ["app Maps"]), (["open phone"], ["app Phone"]),
    (["open Phone Pe"], ["app PhonePe"]), (["open chats"], ["app WhatsApp"]), (["open settings"], ["app Settings"]), (["open foobar"], ["say I don't know the app foobar yet."]),
    (["Call mummy"], ["say Calling Amma.", "call +91 98765 43210"]), (["call my mom please"], ["say Calling Amma.", "call +91 98765 43210"]), (["Amma ki call cheyi"], ["say Calling Amma.", "call +91 98765 43210"]),
    (["Hey Prasamsa, call Ravi."], ["say Calling Ravi Kumar.", "call 098765 00001"]), (["call ravi kumar"], ["say Calling Ravi Kumar.", "call 098765 00001"]), (["I want to talk to Ravi"], ["say Calling Ravi Kumar.", "call 098765 00001"]),
    (["call Suresh"], ["ask which: Suresh Office, Suresh Home", "say Calling Suresh Office.", "call 9876500002"]), (["call Deepak"], ["say I can't find Deepak in your contacts."]),
    (["call Kiran"], ["say Kiran has no phone number."]), (["call 98765 12345"], ["say Calling 98765 12345.", "call 9876512345"]),
    (["message mummy I'll be late"], ["say Opening WhatsApp for Amma.", WA + "919876543210&text=I'll be late"]),
    (["Open WhatsApp and type a message to mummy saying I will be late"], ["say Opening WhatsApp for Amma.", WA + "919876543210&text=I will be late"]),
    (["open WhatsApp and type message to Ravi"], ["say What should I type?", "say Opening WhatsApp for Ravi Kumar.", WA + "919876500001&text=I am on the way & coming"], "I am on the way & coming"),
    (["message Ravi on WhatsApp"], ["say What should I type?", "say Opening WhatsApp for Ravi Kumar.", WA + "919876500001&text=hi"], "hi"),
    (["send a WhatsApp message to Ravi Kumar that call me when you are free"], ["say Opening WhatsApp for Ravi Kumar.", WA + "919876500001&text=call me when you are free"]),
    (["send good morning to Ravi on WhatsApp"], ["say Opening WhatsApp for Ravi Kumar.", WA + "919876500001&text=good morning"]),
    (["send a message to Ravi on WhatsApp"], ["say What should I type?", "say Opening WhatsApp for Ravi Kumar.", WA + "919876500001&text=ok"], "ok"),
    (["tell mummy that open the door"], ["say Opening WhatsApp for Amma.", WA + "919876543210&text=open the door"]), (["send a text message to Sam hello"], ["say Opening WhatsApp for Sam.", WA + "14155550123&text=hello"]),
    (["WhatsApp mummy I reached"], ["say Opening WhatsApp for Amma.", WA + "919876543210&text=I reached"]), (["message Deepak hello"], ["say I can't find Deepak in your contacts."]),
    (["call Ravi on WhatsApp"], ["say Opening WhatsApp for Ravi Kumar. Tap the call button.", WA + "919876500001&text="]), (["WhatsApp call mummy"], ["say Opening WhatsApp for Amma. Tap the call button.", WA + "919876543210&text="]),
    (["message to my mom I am coming"], ["say Opening WhatsApp for Amma.", WA + "919876543210&text=I am coming"]), (["message to"], ["say I can't do that one yet. You said: message to."]),
    (["what is the time in London"], ["say I can't do that one yet. You said: what is the time in London."]),
    (["open YouTube and play Arijit Singh songs"], ["link youtube://www.youtube.com/results?search_query=Arijit Singh songs"]), (["play songs"], ["link youtube://www.youtube.com/results?search_query=songs"]),
    (["play Telugu songs on Spotify"], ["link spotify:search:Telugu songs"]), (["play music"], ["music Play"]), (["pause the music"], ["music Pause"]), (["stop"], ["music Pause"]),
    (["what is my battery percentage"], ["say Your battery is at 87 percent."]), (["how much charge is left"], ["say Your battery is at 87 percent."]),
    (["set volume to 50%"], ["setvolume 0.50", "say Volume is at 50 percent."]), (["volume 100"], ["setvolume 1.00", "say Volume is at 100 percent."]), (["volume up"], ["setvolume 0.70", "say Volume up."]),
    (["reduce the volume"], ["setvolume 0.30", "say Volume down."]), (["full volume"], ["setvolume 1.00", "say Full volume."]), (["mute"], ["setvolume 0.00"]),
    (["brightness 30"], ["setbrightness 0.30", "say Brightness is at 30 percent."]), (["increase the brightness"], ["setbrightness 0.70", "say Brightness up."]),
    (["torch on"], ["torch 1"]), (["turn off the flashlight"], ["torch 0"]), (["switch on the light"], ["torch 1"]), (["turn off Wi-Fi"], ["wifi.set False", "say Wi-Fi is off."]),
    (["Bluetooth on"], ["bluetooth.set True", "say Bluetooth is on."]), (["turn on low power mode"], ["lowpowermode.set True", "say Low power mode is on."]), (["battery saver on"], ["lowpowermode.set True", "say Low power mode is on."]),
    (["set a timer for 5 minutes"], ["timer 5 min", "say Timer started for 5 minutes."]), (["start a timer for ten minutes"], ["timer 10 min", "say Timer started for 10 minutes."]), (["30 second timer"], ["timer 30 sec", "say Timer started for 30 seconds."]),
    (["set a timer for half an hour"], ["timer 30 min", "say Timer started for 30 minutes."]), (["set a timer for an hour"], ["timer 1 hr", "say Timer started for 1 hour."]),
    (["set a timer for 1 hour 30 minutes"], ["timer 90 min", "say Timer started for 1 hour and 30 minutes."]), (["set a 2 hour and 15 minute timer"], ["timer 135 min", "say Timer started for 2 hours and 15 minutes."]),
    (["timer for an hour and a half"], ["timer 90 min", "say Timer started for one and a half hours."]), (["set a timer"], ["say For how long? Say it like this: set a timer for 5 minutes."]),
    (["set an alarm for 6 AM"], ["alarm 6 AM", "say Alarm set for 6 AM."]), (["wake me up at 5:30"], ["alarm 5:30", "say Alarm set for 5:30."]),
    (["remind me to buy milk at 6 PM"], ["reminder buy milk @ at 6 PM", "say Okay. I will remind you to buy milk at 6 PM."]), (["remind me tomorrow at 9 AM to call Ravi"], ["reminder call Ravi @ tomorrow at 9 AM", "say Okay. I will remind you to call Ravi tomorrow at 9 AM."]),
    (["remind me to pay the bill"], ["reminder pay the bill @ -", "say Added to your reminders."]), (["make a note that the key is under the mat"], ["note the key is under the mat", "say Noted."]), (["open notes"], ["app Notes"]),
    (["what's the time"], ["say It is <h:mm a>."]), (["what time is it"], ["say It is <h:mm a>."]), (["what is today's date"], ["say Today is <EEEE, d MMMM>."]),
    (["Prasamsa, what are you doing?"], ["say Just waiting for you. Tell me what you need."]), (["em chestunnav"], ["say Just waiting for you. Tell me what you need."]), (["how are you"], ["say I am doing great. How are you?"]),
    (["who are you"], ["say I am Prasamsa, your own assistant, living on this iPhone."]), (["thank you"], ["say You are welcome."]), (["Hello"], ["say Hello. What can I do for you?"]),
    (["who won the match"], ["say I can't do that one yet. You said: who won the match."]), (["did you call Ravi"], ["say I can't do that one yet. You said: did you call Ravi."]), (["don't call Ravi"], ["say I can't do that one yet. You said: don't call Ravi."]),
]
bad = 0


def check(name, got, want):
    global bad
    if got != want:
        bad += 1
        print("WRONG %s\n   want %s\n   got  %s" % (name, want, got))


with open(sys.argv[2], encoding="ascii") as f:
    LIVE = f.read()
with open("shortcut/builtin.txt", encoding="ascii") as f:
    SAME = f.read() == LIVE  # the packed copy stays as it was signed, so later it knows fewer sentences
for where, phone in ((("built in", None),) if SAME else ()) + (("saved from the link", Phone()),):
    if phone:
        phone.files = {"Prasamsa/rules.txt": LIVE, "Prasamsa/checked.txt": phone.hour}
    for case in CASES:
        try:
            got = run(*case[0], *case[2:], phone=phone)
        except Exception as e:
            got = [type(e).__name__ + ": " + str(e)]
        check("%s: %s" % (where, case[0][0]), got, case[1])

# A change on the link reaches the phone by itself, and no bad download can replace good rules.
new = json.loads(LIVE)
new["version"] = 99
new["apps"]["truecaller"] = "truecaller://"
new["rules"].insert(0, {"p": r"^[\s\S]*?(?:favourite colou?r)[\s\S]*$", "do": "say", "a": "", "b": "", "s": "Purple."})
NEW = json.dumps(new, separators=(",", ":")) + "\n"
UNKNOWN, HELLO = ["say I don't know the app Truecaller yet."], ["say Hello. What can I do for you?"]
phone = Phone(NEW)
check("the first run still uses the old rules", run("open Truecaller", phone=phone), UNKNOWN)
check("they were loaded once", (phone.loads, phone.files.get("Prasamsa/rules.txt")), (1, NEW))
check("the second run knows the new app", run("open Truecaller", phone=phone), ["link truecaller://"])
check("a new answer", run("what is your favourite color", phone=phone), ["say Purple."])
check("not loaded again in the same hour", phone.loads, 1)
phone.link = None
check("new rules work with no internet", run("open Truecaller", phone=phone), ["link truecaller://"])
phone.hour = "2026-12-25-15"
check("a new hour with no internet stays quiet", (run("hello", phone=phone), phone.loads), (HELLO, 1))
check("update with no internet", run("Prasamsa, update yourself", phone=phone), ["say I can't reach the internet now. I will update later."])
phone.link = NEW
check("update when asked, in the same hour", (run("update yourself", phone=phone), phone.loads), (["say I am up to date. This is version 99."], 2))
for name, page in (("a login page", "<html>Sign in</html>"), ("a cut download", NEW[:-40]), ("an empty download", "")):
    phone.link, phone.hour = page, phone.hour[:-2] + "%02d" % (int(phone.hour[-2:]) + 1)
    check(name + " is not kept", (run("hello", phone=phone), phone.files["Prasamsa/rules.txt"] == NEW), (HELLO, True))
phone.files["Prasamsa/rules.txt"] = NEW[:500]
check("a damaged saved copy: the built-in rules", run("open YouTube", phone=phone), ["app YouTube"])

# The home screen app sends a sentence: nothing is listened to.
check("sent: set up", run(sent="set up", phone=Phone(LIVE)), ["contacts", "say Thank you. I can use your contacts and your phone now."])
check("sent: settings", run(sent="open settings"), ["app Settings"])
check("sent: call", run(sent="call mummy"), ["say Calling Amma.", "call +91 98765 43210"])
check("sent: message", run(sent="message Ravi saying I'll be late & sorry"), ["say Opening WhatsApp for Ravi Kumar.", WA + "919876500001&text=I'll be late & sorry"])
check("sent: chat", run(sent="open chat with Ravi"), ["say Opening WhatsApp for Ravi Kumar.", WA + "919876500001&text="])
check("sent: reminder", run(sent="remind me at 2027-01-01 18:00 to meet Sam at the office"), ["reminder meet Sam at the office @ at 2027-01-01 18:00", "say Okay. I will remind you to meet Sam at the office at 2027-01-01 18:00."])
check("sent: alarm", run(sent="alarm at 06:05"), ["alarm 06:05", "say Alarm set for 06:05."])

# Whatever the rules file says, every kind of action and every app name in it must exist in the engine.
kinds = {a["WFWorkflowActionParameters"].get("WFConditionalActionString") for a in ACTIONS if a["WFWorkflowActionParameters"].get("WFCondition") == 4}
have = {a["WFWorkflowActionParameters"]["WFSelectedApp"]["Name"] for a in ACTIONS if a["WFWorkflowActionIdentifier"].endswith("openapp")}
check("kinds of action", {r["do"] for r in json.loads(LIVE)["rules"]} - {"say"} - kinds, set())
check("app names", {a for a in json.loads(LIVE)["apps"].values() if "://" not in a} ^ have, set())
print("shortcut: %d sentences, twice, and the updates: %s" % (len(CASES), "%d wrong" % bad if bad else "all right"))
sys.exit(bool(bad))
