import Foundation

/// Part 5: notices when you start and stop talking. Plain maths, no phone parts, so it can be tested.
struct VoiceDetector {
    enum Event: Equatable { case started, ended([Float]) }

    static let rate = 16_000
    private static let frame = 320                 // 20 ms
    private static let endSilence = 35             // 0.7 s of quiet ends the sentence
    private static let before = 20                 // keep 0.4 s from before you started
    private static let longest = 15 * 50           // 15 s

    /// True while the app itself is talking: then it takes a louder, longer sound to interrupt.
    var appIsTalking = false

    private var waiting: [Float] = []
    private var recent: [[Float]] = []
    private var speech: [Float] = []
    private var noise: Float = 0.003
    private var loud = 0
    private var quiet = 0
    private var frames = 0
    private var talking = false

    mutating func feed(_ samples: [Float]) -> [Event] {
        waiting += samples
        var events: [Event] = []
        var at = 0
        while waiting.count - at >= Self.frame {
            if let event = step(Array(waiting[at..<at + Self.frame])) { events.append(event) }
            at += Self.frame
        }
        waiting.removeFirst(at)
        return events
    }

    private mutating func step(_ frame: [Float]) -> Event? {
        let level = (frame.reduce(0) { $0 + $1 * $1 } / Float(frame.count)).squareRoot()
        let limit = max(0.008, noise * 3) * (appIsTalking && !talking ? 1.8 : 1)
        let voiced = level > limit

        guard talking else {
            // Learn the room's noise: drop quickly, rise slowly.
            noise += (level - noise) * (level < noise ? 0.2 : 0.01)
            recent.append(frame)
            if recent.count > Self.before { recent.removeFirst() }
            loud = voiced ? loud + 1 : max(0, loud - 2)
            guard loud >= (appIsTalking ? 15 : 6) else { return nil }
            talking = true
            speech = recent.flatMap { $0 }
            recent = []
            loud = 0
            quiet = 0
            frames = 0
            return .started
        }
        speech += frame
        frames += 1
        quiet = voiced ? 0 : quiet + 1
        guard quiet >= Self.endSilence || frames >= Self.longest else { return nil }
        talking = false
        defer { speech = [] }
        return .ended(speech)
    }
}
