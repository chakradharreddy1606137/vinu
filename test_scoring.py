"""Checks the scorer itself with a fake model. Run: python test_scoring.py"""
import json
import threading
import unittest
from collections import Counter
from http.server import BaseHTTPRequestHandler, HTTPServer

import run_test as rt

CASES = rt.load_cases(rt.HERE / "cases.jsonl")
NEW = rt.load_cases(rt.HERE / "cases_new.jsonl")
SETUPS = {p.name: rt.load_setup(p.name) for p in sorted((rt.HERE / "setups").iterdir())}
PROMPT, TOOLS = SETUPS["v2"]


def perfect_args(case):
    return {k: v[0] if isinstance(v, list) else v for k, v in case["args"].items()}


class Cases(unittest.TestCase):
    def test_lists_do_not_overlap(self):
        self.assertEqual([c["id"] for c in CASES], list(range(1, 51)))
        self.assertEqual([c["id"] for c in NEW], list(range(1, 31)))
        self.assertEqual(len({c["say"] for c in CASES + NEW}), 80)

    def test_no_test_sentence_is_in_a_prompt(self):
        for prompt, tools in SETUPS.values():
            given = prompt + json.dumps(tools, ensure_ascii=False)
            self.assertEqual([c["say"] for c in CASES + NEW if c["say"] in given], [])

    def test_cases_match_the_tools_of_every_setup(self):
        for name, (_, tools) in SETUPS.items():
            params = {t["function"]["name"]: t["function"]["parameters"] for t in tools}
            self.assertEqual(len(params), 5, name)
            for case in CASES + NEW:
                if case["tool"]:
                    self.assertEqual(set(case["args"]), set(params[case["tool"]]["required"]), case)
            self.assertEqual({c["tool"] for c in CASES if c["tool"]}, set(params))


class Scoring(unittest.TestCase):
    alarm = {"tool": "set_alarm", "args": {"time": "06:00"}}
    torch = {"tool": "set_torch", "args": {"on": True}}
    chat = {"tool": None}

    def test_results(self):
        for case, calls, want in [
            (self.alarm, [("set_alarm", {"time": "6:00"})], "ok"),
            (self.alarm, [("set_alarm", {"time": "18:00"})], "wrong_args"),
            (self.alarm, [("set_alarm", {"time": "6 am"})], "wrong_args"),
            (self.alarm, [("set_alarm", {})], "wrong_args"),
            (self.alarm, [("set_alarm", None)], "wrong_args"),
            (self.alarm, [("add_reminder", {"time": "06:00"})], "wrong_tool"),
            (self.alarm, [], "no_call"),
            (self.alarm, [("set_alarm", {"time": "06:00"})] * 2, "extra_call"),
            (self.torch, [("set_torch", {"on": True})], "ok"),
            (self.torch, [("set_torch", {"on": "true"})], "wrong_args"),
            (self.torch, [("set_torch", {"on": 1})], "wrong_args"),
            (self.chat, [], "ok"),
            (self.chat, [("set_torch", {"on": True})], "false_action"),
        ]:
            with self.subTest(calls=calls):
                self.assertEqual(rt.score(case, calls), want)


class FakeModel(unittest.TestCase):
    """The whole path over HTTP, with a model that is always right or always silent."""

    def go(self, right):
        by_text = {c["say"]: c for c in CASES}

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                case = by_text[body["messages"][-1]["content"]]
                message = {"role": "assistant", "content": "ok"}
                if right and case["tool"]:
                    message["tool_calls"] = [{"type": "function", "function": {
                        "name": case["tool"], "arguments": json.dumps(perfect_args(case))}}]
                data = json.dumps({"choices": [{"message": message}]}).encode()
                self.send_response(200)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def log_message(self, *args):
                pass

        server = HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            rows = [rt.score(c, rt.ask(f"http://127.0.0.1:{server.server_port}", PROMPT, TOOLS, c["say"])[0])
                    for c in CASES]
        finally:
            server.shutdown()
            server.server_close()
        return Counter(rows)

    def test_perfect_model_gets_fifty(self):
        self.assertEqual(self.go(True), {"ok": 50})

    def test_silent_model_only_passes_the_no_action_cases(self):
        self.assertEqual(self.go(False), {"ok": 10, "no_call": 40})


if __name__ == "__main__":
    unittest.main()
