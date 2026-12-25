"""Runs the finished shortcut file in a small copy of Apple's Shortcuts app and checks what each sentence does.
python shortcut/test.py shortcut/Prasamsa.plist

It cannot prove that the iPhone behaves the same way, only that the logic and the wiring are right.
"""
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


def run(*spoken):
    spoken, did, out, var = list(spoken), [], {}, {}

    def get(ref):
        kind = ref["Type"]
        if kind == "ActionOutput":
            assert ref["OutputUUID"] in out, "uses the result of an action that did not run"
            return out[ref["OutputUUID"]]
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
                    yes = value not in (None, "", []) if p["WFCondition"] == 100 else float(value) > float(p["WFNumberValue"])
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
                m = re.search(p["WFMatchTextPattern"], read(p["text"]), re.I)
                result = [m.group(0) or " "] if m else []
            elif name == "text.replace":
                result = re.sub(p["WFReplaceTextFind"], re.sub(r"\$(\d)", r"\\g<\1>", p["WFReplaceTextReplace"]), read(p["WFInput"]), flags=re.I)
            elif name == "text.split":
                result = shown(read(p["text"])).split("\n")
            elif name == "setvariable":
                var[p["WFVariableName"]] = read(p["WFInput"])
            elif name == "appendvariable":
                var[p["WFVariableName"]] = (var.get(p["WFVariableName"]) or []) + read(p["WFInput"])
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
                x, y = float(read(p["WFInput"])), float(p["WFMathOperand"])
                result = {"\u00f7": x / y, "+": x + y, "-": x - y}[p["WFMathOperation"]]
            elif name == "getdevicedetails":
                result = 0.5
            elif name == "getbatterylevel":
                result = 87
            elif name == "format.date":
                assert read(p["WFDate"]) == "NOW"
                result = "<" + p["WFDateFormat"] + ">"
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
                did.append("timer %s %s" % (get(p["WFDuration"]["Value"]["Magnitude"]), p["WFDuration"]["Value"]["Unit"]))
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
    (["call Ravi on WhatsApp"], ["say Opening WhatsApp for Ravi Kumar.", "say Tap the call button.", WA + "919876500001&text="]), (["WhatsApp call mummy"], ["say Opening WhatsApp for Amma.", "say Tap the call button.", WA + "919876543210&text="]),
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
    (["set a timer for half an hour"], ["timer 30 min", "say Timer started for 30 minutes."]), (["set a timer"], ["say For how long? Say it like this: set a timer for 5 minutes."]),
    (["set an alarm for 6 AM"], ["alarm 6 AM", "say Alarm set for 6 AM."]), (["wake me up at 5:30"], ["alarm 5:30", "say Alarm set for 5:30."]),
    (["remind me to buy milk at 6 PM"], ["reminder buy milk @ at 6 PM", "say Okay. I will remind you to buy milk at 6 PM."]), (["remind me tomorrow at 9 AM to call Ravi"], ["reminder call Ravi @ tomorrow at 9 AM", "say Okay. I will remind you to call Ravi tomorrow at 9 AM."]),
    (["remind me to pay the bill"], ["reminder pay the bill @ -", "say Added to your reminders."]), (["make a note that the key is under the mat"], ["note the key is under the mat", "say Noted."]), (["open notes"], ["app Notes"]),
    (["what's the time"], ["say It is <h:mm a>."]), (["what time is it"], ["say It is <h:mm a>."]), (["what is today's date"], ["say Today is <EEEE, d MMMM>."]),
    (["Prasamsa, what are you doing?"], ["say Just waiting for you. Tell me what you need."]), (["em chestunnav"], ["say Just waiting for you. Tell me what you need."]), (["how are you"], ["say I am doing great. How are you?"]),
    (["who are you"], ["say I am Prasamsa, your own assistant, living on this iPhone."]), (["thank you"], ["say You are welcome."]), (["Hello"], ["say Hello. What can I do for you?"]),
    (["who won the match"], ["say I can't do that one yet. You said: who won the match."]), (["did you call Ravi"], ["say I can't do that one yet. You said: did you call Ravi."]), (["don't call Ravi"], ["say I can't do that one yet. You said: don't call Ravi."]),
]
bad = 0
for case in CASES:
    said, want = case[0] + list(case[2:]), case[1]
    try:
        got = run(*said)
    except Exception as e:
        got = [type(e).__name__ + ": " + str(e)]
    if got != want:
        bad += 1
        print("WRONG %r\n   want %s\n   got  %s" % (case[0][0], want, got))
print("shortcut: %d of %d sentences right" % (len(CASES) - bad, len(CASES)))
sys.exit(bool(bad))
