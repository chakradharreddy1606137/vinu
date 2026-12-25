"""Tests the shared Prasamsa rules JSON and the Apple Shortcut plist structure."""
import json
import os
import plistlib
import re
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RULES_FILE = os.path.join(ROOT, "web", "prasamsa.txt")
PLIST_FILE = os.path.join(ROOT, "shortcut", "Prasamsa.plist")


def match_rule(sentence, data):
    said = sentence.strip()
    for c in data["clean"]:
        said = re.sub(c["f"], c["r"], said, flags=re.IGNORECASE)
    for r in data["rules"]:
        m = re.match(r["p"], said, flags=re.IGNORECASE)
        if m:
            a = r["a"]
            b = r["b"]
            for idx in range(1, len(m.groups()) + 1):
                val = m.group(idx) or ""
                a = a.replace(f"${idx}", val)
                b = b.replace(f"${idx}", val)
            return r["do"], a.strip(), b.strip()
    return "unknown", said, ""


class TestShortcutRules(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with open(RULES_FILE, encoding="ascii") as f:
            cls.data = json.load(f)
        with open(PLIST_FILE, "rb") as f:
            cls.plist = plistlib.load(f)

    def test_rules_structure(self):
        self.assertEqual(self.data["prasamsa"], 1)
        self.assertEqual(self.data["end"], "ok")
        self.assertGreater(len(self.data["rules"]), 35)
        self.assertIn("whatsapp", self.data["apps"])
        self.assertIn("youtube", self.data["apps"])

    def test_english_and_tenglish_commands(self):
        cases = [
            ("Prasamsa, call mummy", ("call", "mummy", "")),
            ("Amma ki call chey", ("call", "Amma", "")),
            ("torch on chey", ("torch-on", "", "")),
            ("wifi bandh chey", ("wifi-off", "", "")),
            ("volume penchu", ("volume-up", "", "")),
            ("volume tagginchu", ("volume-down", "", "")),
            ("note that gate code is 4412", ("note", "gate code is 4412", "")),
            ("set a timer for 5 minutes", ("timer", "5", "minute")),
            ("open WhatsApp", ("app", "WhatsApp", "")),
            ("battery entha", ("battery", "", "")),
        ]
        for sentence, expected in cases:
            with self.subTest(sentence=sentence):
                self.assertEqual(match_rule(sentence, self.data), expected)

    def test_plist_integrity(self):
        actions = self.plist["WFWorkflowActions"]
        self.assertGreater(len(actions), 100)
        groups = {}
        for act in actions:
            params = act["WFWorkflowActionParameters"]
            if "GroupingIdentifier" in params:
                groups.setdefault(params["GroupingIdentifier"], []).append(params["WFControlFlowMode"])
        for gid, modes in groups.items():
            self.assertEqual(modes[0], 0, f"Unopened block {gid}")
            self.assertEqual(modes[-1], 2, f"Unclosed block {gid}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
