"""Measure how often a small local LLM picks the right phone action.

Starts llama-server on this laptop only (127.0.0.1), sends every sentence, and
scores the tool call that comes back. No internet is used.

    python run_test.py --engine engine/llama-server.exe --model models/NAME.gguf

A setup is a folder in setups/ with a prompt.txt and a tools.json. cases.jsonl was
used to improve setup v2, so judge a setup by its score on cases_new.jsonl.
"""
import argparse
import json
import re
import statistics
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent


def load_cases(path):
    lines = Path(path).read_text(encoding="utf-8").splitlines()
    return [json.loads(line) for line in lines if line.strip()]


def same_time(got, want):
    match = re.fullmatch(r"\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*", str(got))
    return bool(match) and f"{int(match[1]):02d}:{match[2]}" == want


def arg_ok(key, got, want):
    if key == "time":
        return same_time(got, want)
    if isinstance(want, list):  # any one of these words must appear
        text = str(got).casefold().replace(" ", "")
        return any(word.casefold().replace(" ", "") in text for word in want)
    return type(got) is type(want) and got == want


def score(case, calls):
    """calls is a list of (tool name, args dict or None if the JSON was broken)."""
    if case["tool"] is None:
        return "ok" if not calls else "false_action"
    if not calls:
        return "no_call"
    if len(calls) > 1:
        return "extra_call"
    name, args = calls[0]
    if name != case["tool"]:
        return "wrong_tool"
    if not isinstance(args, dict):
        return "wrong_args"
    good = all(k in args and arg_ok(k, args[k], v) for k, v in case["args"].items())
    return "ok" if good else "wrong_args"


def load_setup(name):
    folder = HERE / "setups" / name
    prompt = (folder / "prompt.txt").read_text(encoding="utf-8").strip()
    return prompt, json.loads((folder / "tools.json").read_text(encoding="utf-8"))


def ask(url, prompt, tools, sentence):
    body = {
        "messages": [
            {"role": "system", "content": prompt},
            {"role": "user", "content": sentence},
        ],
        "tools": tools,
        "tool_choice": "auto",
        "temperature": 0,
        "max_tokens": 200,
        "chat_template_kwargs": {"enable_thinking": False},
    }
    request = urllib.request.Request(
        url + "/v1/chat/completions",
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json"},
    )
    start = time.perf_counter()
    with urllib.request.urlopen(request, timeout=120) as response:
        reply = json.load(response)
    seconds = time.perf_counter() - start
    message = reply["choices"][0]["message"]
    calls = []
    for call in message.get("tool_calls") or []:
        args = call["function"].get("arguments")
        if isinstance(args, str):
            try:
                args = json.loads(args)
            except json.JSONDecodeError:
                args = None
        calls.append((call["function"]["name"], args))
    speed = (reply.get("timings") or {}).get("predicted_per_second")
    return calls, message.get("content") or "", seconds, speed


def wait_ready(url, process, limit=180):
    end = time.time() + limit
    while time.time() < end:
        if process.poll() is not None:
            raise SystemExit(f"Engine stopped early (code {process.returncode}). See engine.log")
        try:
            with urllib.request.urlopen(url + "/health", timeout=2) as response:
                if response.status == 200:
                    return
        except (urllib.error.URLError, OSError):
            pass
        time.sleep(1)
    raise SystemExit("Engine did not get ready in time. See engine.log")


def run(url, prompt, tools, cases):
    ask(url, prompt, tools, "hello")  # warm up, so the first sentence is timed fairly
    rows = []
    for case in cases:
        calls, text, seconds, speed = ask(url, prompt, tools, case["say"])
        result = score(case, calls)
        rows.append({**case, "result": result, "calls": calls, "reply": text,
                     "seconds": round(seconds, 2), "tokens_per_second": speed})
        if result != "ok":
            print(f"{case['id']:>3} {result:<13}{case['say']}  ->  {calls or text[:80]!r}")
    return rows


def report(rows):
    print()
    groups = list(dict.fromkeys(row["group"] for row in rows))
    for group in groups + ["ALL"]:
        part = [r for r in rows if group in (r["group"], "ALL")]
        good = sum(r["result"] == "ok" for r in part)
        print(f"{group:<14}{good:>3} / {len(part)}")
    wrong = {}
    for row in rows:
        if row["result"] != "ok":
            wrong[row["result"]] = wrong.get(row["result"], 0) + 1
    print("mistakes:", wrong or "none")
    print(f"middle time per sentence: {statistics.median(r['seconds'] for r in rows):.2f}s")
    speeds = [r["tokens_per_second"] for r in rows if r["tokens_per_second"]]
    if speeds:
        print(f"middle speed: {statistics.median(speeds):.0f} tokens/s")


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser()
    parser.add_argument("--engine", type=Path, required=True)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--port", type=int, default=8137)
    parser.add_argument("--setups", nargs="+", default=["v2"])
    parser.add_argument("--cases", nargs="+", default=["cases.jsonl", "cases_new.jsonl"])
    parser.add_argument("--gpu-layers", default="99", help="0 = processor only")
    options = parser.parse_args()
    for path in (options.engine, options.model):
        if not path.is_file():
            raise SystemExit(f"Missing file: {path}")

    setups = {name: load_setup(name) for name in options.setups}
    lists = {name: load_cases(HERE / name) for name in options.cases}
    done = {}
    url = f"http://127.0.0.1:{options.port}"
    command = [str(options.engine.resolve()), "-m", str(options.model.resolve()),
               "--host", "127.0.0.1", "--port", str(options.port), "--jinja",
               "-c", "4096", "-ngl", options.gpu_layers]
    with open(HERE / "engine.log", "w", encoding="utf-8") as log:
        process = subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT)
        try:
            wait_ready(url, process)
            for setup, (prompt, tools) in setups.items():
                for name, cases in lists.items():
                    print(f"\n=== setup {setup}, {name}")
                    rows = run(url, prompt, tools, cases)
                    report(rows)
                    done[f"{setup} {name}"] = rows
        finally:
            process.terminate()
            process.wait(timeout=30)
    folder = HERE / "results"
    folder.mkdir(exist_ok=True)
    target = folder / f"{options.model.stem}-{time.strftime('%Y%m%d-%H%M%S')}.json"
    target.write_text(json.dumps(done, ensure_ascii=False, indent=1), encoding="utf-8")
    print("saved:", target)


if __name__ == "__main__":
    main()
