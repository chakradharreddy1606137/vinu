import Foundation

// Runs the app's own LLM.swift with the real model on a Mac. Arguments: model file, brain folder.
let brain = URL(fileURLWithPath: CommandLine.arguments[2])
func text(_ name: String) throws -> String { try String(contentsOf: brain.appendingPathComponent(name), encoding: .utf8) }
var began = Date()
let llm = try LLM(modelPath: CommandLine.arguments[1], promptStart: text("prompt_start.txt"),
                  promptEnd: text("prompt_end.txt"), grammar: text("grammar.gbnf"))
print("READY in \(String(format: "%.1f", -began.timeIntervalSinceNow)) s")
let expected = [
    ("call ravi", #"{"do":"call","name":"Ravi"}"#),
    ("రేపు పొద్దున ఆరు గంటలకి అలారం పెట్టు", #"{"do":"alarm"}"#),
    ("torch వెలిగించు", #"{"do":"torch","on":true}"#),
    ("call ravi", #"{"do":"call","name":"Ravi"}"#) // the same again: nothing is left over from before
]
var bad = 0
for (sentence, want) in expected {
    began = Date()
    let got = try await llm.answer(sentence)
    print(got == want ? "OK  " : "BAD ", sentence, "->", got, String(format: "%.2f s", -began.timeIntervalSinceNow))
    if got != want { bad += 1 }
}
llm.paused = true
do { _ = try await llm.answer("call ravi"); print("BAD  did not stop"); bad += 1 } catch { print("OK   stops when the app is hidden") }
exit(bad == 0 ? 0 : 1)
