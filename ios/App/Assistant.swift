import AVFoundation
import SwiftUI
import UIKit

/// Joins the seven parts: ears -> brain -> rules -> your yes -> hands -> mouth.
@MainActor
final class Assistant: ObservableObject {
    static let shared = Assistant()

    enum Status: Equatable { case loading, needsModel, idle, listening, hearing, thinking, failed(String) }
    struct Line: Identifiable {
        let id = UUID()
        let mine: Bool
        let text: String
    }

    @Published private(set) var status: Status = .loading
    @Published private(set) var lines: [Line] = []
    @Published private(set) var waiting: Decision?      // shown with Yes / No buttons
    @Published private(set) var people: [Person] = []   // shown when several contacts match
    @Published private(set) var micOn = false
    private var callee: Person?   // the real contact the "Call ...?" question is about
    private var when: Date?       // fixed when we ask, so a yes after midnight does not move it
    let store = ModelStore()

    private var rules: Rules?
    private var llm: LLM?
    private var ears: SpeechToText?
    private let mouth = Mouth()
    private let hands = Hands()
    private let microphone = Microphone()
    private var detector = VoiceDetector()
    private var unfinished: String?   // the sentence we asked "What time?" about
    private var busy = false
    /// After the name, a tap or an answer you can carry on without saying the name again until this moment.
    private var openUntil = Date.distantPast
    private var speechBegan = Date.distantPast
    private static let openFor: TimeInterval = 10
    private var preparing: Task<Void, Never>?

    private init() {
        store.onReady = { [weak self] in Task { await self?.load() } }
        mouth.onChange = { [weak self] talking in
            self?.detector.appIsTalking = talking
            if !talking { self?.keepOpen() }
        }
    }

    // MARK: Start

    func prepare() async {
        if let preparing { return await preparing.value }
        let task = Task {
            await store.check()
            if store.state == .ready { await load() } else { status = .needsModel }
        }
        preparing = task
        await task.value
    }

    /// Everyone who asks while it is loading waits for the same load.
    private var loadingTask: Task<Void, Never>?
    private func load() async {
        if let loadingTask { return await loadingTask.value }
        let task = Task { await loadNow() }
        loadingTask = task
        await task.value
        if llm == nil { loadingTask = nil }
    }

    private func loadNow() async {
        status = .loading
        do {
            func file(_ name: String, _ type: String) throws -> URL {
                guard let url = Bundle.main.url(forResource: name, withExtension: type) else { throw AppError("\(name) is missing from the app.") }
                return url
            }
            func text(_ name: String, _ type: String) throws -> String { try String(contentsOf: file(name, type), encoding: .utf8) }
            rules = try Rules(source: text("rules", "js"))
            let start = try text("prompt_start", "txt"), end = try text("prompt_end", "txt")
            let grammar = try text("grammar", "gbnf"), speech = try file("shruti-telugu", "cact"), path = ModelStore.file.path
            (llm, ears) = try await Task.detached(priority: .userInitiated) {
                (try LLM(modelPath: path, promptStart: start, promptEnd: end, grammar: grammar), try SpeechToText(modelURL: speech))
            }.value
            status = .idle
            if !Mouth.hasTelugu {
                add("Tip: for spoken Telugu, add a Telugu voice in Settings > Accessibility > Spoken Content > Voices.")
            }
        } catch { status = .failed(error.localizedDescription) }
    }

    // MARK: Listening and interrupting

    func startListening() {
        guard !micOn, llm != nil else { return }
        Task {
            guard await AVAudioApplication.requestRecordPermission() else {
                add("Please allow the microphone in Settings.")
                return
            }
            guard !micOn else { return }
            do {
                detector = VoiceDetector()
                try microphone.start({ samples in
                    // The main queue keeps the pieces of sound in order.
                    DispatchQueue.main.async { MainActor.assumeIsolated { Assistant.shared.hear(samples) } }
                }, onStopped: {
                    MainActor.assumeIsolated {
                        Assistant.shared.stopListening()
                        Assistant.shared.add("The microphone was interrupted. Tap to talk again.")
                    }
                })
                micOn = true
                keepOpen()
                UIApplication.shared.isIdleTimerDisabled = true // stay awake, so the name is always heard
                status = .listening
            } catch { add(error.localizedDescription) }
        }
    }

    private func keepOpen() { openUntil = Date().addingTimeInterval(Self.openFor) }

    func setBackground(_ hidden: Bool) {
        llm?.paused = hidden
        if hidden { stopListening() }
    }

    func retry() {
        Task { await load() }
    }

    func stopListening() {
        guard micOn else { return }
        microphone.stop()
        mouth.stop()
        micOn = false
        UIApplication.shared.isIdleTimerDisabled = false
        if !busy, llm != nil { status = .idle }
    }

    private func hear(_ samples: [Float]) {
        guard micOn else { return }
        for event in detector.feed(samples) {
            switch event {
            case .started:
                speechBegan = Date()
                mouth.stop() // you started talking, so the app goes quiet at once
                if !busy { status = .hearing }
            case .ended(let speech):
                Task { await understand(speech) }
            }
        }
    }

    private func understand(_ speech: [Float]) async {
        guard let ears, !busy else { return }
        status = .thinking
        do {
            let began = speechBegan
            let text = try await ears.text(from: speech)
            guard let heard = rules?.wake(text) else { return }
            // Talk that is not meant for the app is dropped here: not shown, not kept.
            if heard.called || waiting != nil || began < openUntil {
                if heard.rest.isEmpty {
                    if heard.called { reply("చెప్పండి, వింటున్నాను.") }
                } else { await handle(heard.rest) }
            }
        } catch { add(error.localizedDescription) }
        rest()
    }

    private func rest() { if !busy { status = micOn ? .listening : .idle } }

    // MARK: One sentence, spoken or typed

    func send(_ text: String) {
        Task { await handle(text); rest() }
    }

    private func handle(_ raw: String) async {
        guard let rules, let llm, !busy else { return }
        let sentence = rules.wake(raw).rest
        guard !sentence.isEmpty else { return }
        busy = true
        defer { busy = false }
        status = .thinking
        add(sentence, mine: true)

        if let asked = waiting {
            if rules.isNo(sentence) { return cancel() }
            if rules.isYes(sentence) { return await act(asked) }
            waiting = nil // you said something new
        }
        people = []
        do {
            var full = sentence
            var decision = try rules.decide(full, reply: await llm.answer(full))
            if let before = unfinished, decision.kind == .chat || decision.kind == .unsupported || decision.kind == .ask {
                full = rules.clean(before + " " + sentence) // "set an alarm" + "six in the morning"
                decision = try rules.decide(full, reply: await llm.answer(full))
            }
            unfinished = decision.kind == .ask ? full : nil
            if decision.kind == .call {
                try await askToCall(decision, using: rules)
            } else if decision.confirm {
                waiting = decision
                when = decision.time?.date()
                reply(decision.say)
            } else {
                await act(decision)
            }
        } catch { reply(error.localizedDescription) }
    }

    /// Finds the contact first, so the question names the person who will really be called.
    private func askToCall(_ decision: Decision, using rules: Rules) async throws {
        let telugu = decision.lang == "te", name = decision.name ?? ""
        let found = try await hands.find(name, using: rules)
        if found.isEmpty {
            reply(telugu ? "\(name) కాంటాక్ట్స్ లో లేరు." : "I can't find \(name) in your contacts.")
        } else if found.count == 1 {
            callee = found[0]
            waiting = decision
            add(found[0].number)
            reply(telugu ? "\(found[0].name) కి కాల్ చేయనా?" : "Call \(found[0].name)?")
        } else {
            people = Array(found.prefix(6))
            reply(telugu ? "ఎవరికి? ఒకరిని ఎంచుకోండి." : "Which one? Please choose.")
        }
    }

    func yes() {
        guard let asked = waiting, !busy else { return }
        busy = true
        Task { await act(asked); busy = false; rest() }
    }

    func cancel() {
        let telugu = waiting?.lang == "te"
        waiting = nil
        people = []
        reply(telugu ? "సరే, వదిలేశాను." : "Okay, cancelled.")
    }

    func call(_ person: Person) {
        people = []
        Task { do { try await hands.call(person) } catch { reply(error.localizedDescription) } }
    }

    private func act(_ decision: Decision) async {
        waiting = nil
        let telugu = decision.lang == "te"
        do {
            switch decision.kind {
            case .alarm, .reminder:
                guard let date = when, date > Date() else { throw AppError("That time has already passed.") }
                if decision.kind == .alarm { try await hands.setAlarm(at: date) }
                else { try await hands.addReminder(decision.text ?? "", at: date) }
                reply(telugu ? "సరే, పెట్టాను." : "Done.")
            case .torch:
                try hands.setTorch(decision.on ?? false)
                reply(decision.say)
            case .open:
                guard let app = decision.app else { return }
                try await hands.open(app)
            case .call:
                guard let person = callee else { return }
                callee = nil
                try await hands.call(person)
            case .ask, .chat, .unsupported:
                reply(decision.say)
            }
        } catch { reply(error.localizedDescription) }
    }

    private func reply(_ text: String) {
        add(text)
        mouth.say(text)
    }

    private func add(_ text: String, mine: Bool = false) {
        lines.append(Line(mine: mine, text: text))
        if lines.count > 100 { lines.removeFirst() } // kept in memory only, never saved
    }
}
