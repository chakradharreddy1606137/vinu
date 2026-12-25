// Compares what the app would do with what the sentence asked for.
const KINDS = { set_alarm: "alarm", add_reminder: "reminder", set_torch: "torch", open_app: "open", call_contact: "call" };

export function wanted(c) {
  if (c.want) return c.want;
  if (!c.tool) return { do: "none" };
  return { ...c.args, do: KINDS[c.tool] };
}
const has = (text, words) => [words].flat().some((w) => String(text).toLowerCase().includes(w.toLowerCase()));
export function check(R, want, got) {
  const acts = ["alarm", "reminder", "torch", "open", "call"].includes(got.do);
  if (want.do === "none" || want.do === "unsupported") return acts ? "false_action" : "ok";
  if (!acts) return "no_action";
  if (got.do !== want.do) return "wrong_action";
  if (want.time) {
    const t = got.time, hhmm = `${String(t.hour).padStart(2, "0")}:${String(t.minute).padStart(2, "0")}`;
    if (hhmm !== want.time) return "wrong_time";
    if (want.day && t.dayOffset !== (want.day === "tomorrow" ? 1 : 0)) return "wrong_day";
  }
  if (want.text && !has(got.text, want.text)) return "wrong_text";
  if ("on" in want && got.on !== want.on) return "wrong_on_off";
  if (want.app && !has(got.app.id, want.app)) return "wrong_app";
  if (want.name && ![want.name].flat().some((n) => R.matchContacts(got.name, [n]).length)) return "wrong_name";
  return "ok";
}
