import AVFoundation
import XCTest

final class VoiceDetectorTests: XCTestCase {
    private func sound(_ seconds: Double, _ level: Float) -> [Float] {
        (0..<Int(seconds * 16_000)).map { level * sin(Float($0) * 0.2) }
    }

    func testOneSentenceStartsAndEnds() {
        var detector = VoiceDetector()
        XCTAssertEqual(detector.feed(sound(1, 0.001)), [])
        XCTAssertEqual(detector.feed(sound(1, 0.2)), [.started])
        let events = detector.feed(sound(1, 0.001))
        guard case .ended(let speech)? = events.first, events.count == 1 else { return XCTFail("no end: \(events.count)") }
        XCTAssertGreaterThan(speech.count, 16_000) // nothing cut from the front
    }

    func testAClickIsIgnored() {
        var detector = VoiceDetector()
        XCTAssertEqual(detector.feed(sound(1, 0.001) + sound(0.04, 0.3) + sound(1, 0.001)), [])
    }

    func testInterruptingNeedsALongerSound() {
        var detector = VoiceDetector()
        detector.appIsTalking = true
        XCTAssertEqual(detector.feed(sound(1, 0.001) + sound(0.2, 0.2) + sound(0.5, 0.001)), [])
        XCTAssertEqual(detector.feed(sound(0.6, 0.2)), [.started])
    }

    func testVeryLongSpeechIsCut() {
        var detector = VoiceDetector()
        let events = detector.feed(sound(1, 0.001) + sound(16, 0.2))
        XCTAssertTrue(events.contains { if case .ended = $0 { return true } else { return false } })
    }
}

@MainActor
final class RulesTests: XCTestCase {
    private func rules() throws -> Rules {
        let url = try XCTUnwrap(Bundle(for: VoiceDetectorTests.self).url(forResource: "rules", withExtension: "js"))
        return try Rules(source: String(contentsOf: url, encoding: .utf8))
    }

    func testDecisionCrossesFromJavaScript() throws {
        let now = Calendar.current.date(bySettingHour: 9, minute: 0, second: 0, of: Date())!
        let alarm = try rules().decide("రేపు పొద్దున ఆరు గంటలకి అలారం పెట్టు", reply: #"{"do":"alarm"}"#, now: now)
        XCTAssertEqual(alarm.kind, .alarm)
        XCTAssertTrue(alarm.confirm)
        XCTAssertEqual(alarm.time, SpokenTime(hour: 6, minute: 0, dayOffset: 1))
        let torch = try rules().decide("torch on", reply: #"{"do":"torch","on":true}"#, now: now)
        XCTAssertEqual(torch.on, true)
        XCTAssertEqual(try rules().decide("turn off the wifi", reply: #"{"do":"torch","on":false}"#).kind, .unsupported)
    }

    func testTheNameWakesIt() throws {
        let heard = try rules().wake("Prasamsa, call mummy")
        XCTAssertTrue(heard.called)
        XCTAssertEqual(heard.rest, "call mummy")
        XCTAssertFalse(try rules().wake("call prashanth").called)
    }

    func testContactsAndYes() throws {
        XCTAssertEqual(try rules().matchContacts("రవి", ["Suresh", "Ravi Kumar"]), [1])
        XCTAssertTrue(try rules().isYes("అవును"))
        XCTAssertFalse(try rules().isYes("call suresh"))
    }

    func testOnlyTheMainNumberIsDialled() {
        XCTAssertEqual(Hands.dialable("+91 98765-43210"), "+919876543210")
        XCTAssertEqual(Hands.dialable("040 1234 ext 56"), "0401234")
        XCTAssertEqual(Hands.dialable("1234,56"), "1234")
    }

    func testTimeBecomesADate() throws {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = try XCTUnwrap(TimeZone(identifier: "Asia/Kolkata"))
        let now = try XCTUnwrap(calendar.date(from: DateComponents(year: 2026, month: 12, day: 31, hour: 22)))
        let date = try XCTUnwrap(SpokenTime(hour: 6, minute: 30, dayOffset: 1).date(from: now, calendar: calendar))
        XCTAssertEqual(calendar.dateComponents([.year, .month, .day, .hour, .minute], from: date),
                       DateComponents(year: 2027, month: 1, day: 1, hour: 6, minute: 30))
    }
}

final class SpeechTests: XCTestCase {
    /// The build makes this clip with the Mac's own voice, just before the tests.
    func testARealSentenceIsHeard() async throws {
        let text = try await hear(XCTUnwrap(clip("clip")))
        XCTAssertTrue(text.lowercased().contains("milk"), text)
    }

    func testATeluguSentenceIsHeard() async throws {
        guard let url = clip("clip_te") else { throw XCTSkip("this Mac has no Telugu voice") }
        let text = try await hear(url)
        XCTAssertTrue(text.contains("అలార") || text.lowercased().contains("alarm"), text)
    }

    /// Shows how the speech model spells the name, and that the rules still recognise it.
    @MainActor
    func testTheNameIsHeard() async throws {
        let source = try XCTUnwrap(Bundle(for: VoiceDetectorTests.self).url(forResource: "rules", withExtension: "js"))
        let rules = try Rules(source: String(contentsOf: source, encoding: .utf8))
        var missed: [String] = []
        for name in ["te1", "te2", "te3", "en1", "en2", "en3"] {
            guard let url = clip("name_" + name) else { continue }
            let text = try await hear(url), result = rules.wake(text)
            print("HEARD NAME \(name): called=\(result.called) rest=\(result.rest)")
            if !result.called { missed.append(name + ": " + text) }
        }
        XCTAssertEqual(missed, [])
    }

    private func clip(_ name: String) -> URL? { Bundle(for: VoiceDetectorTests.self).url(forResource: name, withExtension: "wav") }

    private func hear(_ url: URL) async throws -> String {
        let file = try AVAudioFile(forReading: url)
        XCTAssertEqual(file.processingFormat.sampleRate, 16_000)
        let buffer = try XCTUnwrap(AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length)))
        try file.read(into: buffer)
        let samples = Array(UnsafeBufferPointer(start: buffer.floatChannelData![0], count: Int(buffer.frameLength)))
        let model = try XCTUnwrap(Bundle(for: VoiceDetectorTests.self).url(forResource: "shruti-telugu", withExtension: "cact"))
        let ears = try SpeechToText(modelURL: model), began = Date()
        let text = try await ears.text(from: samples)
        print("HEARD:", text, "| took", -began.timeIntervalSinceNow, "s for", Double(samples.count) / 16_000, "s of sound")
        return text
    }

    func testSpeechFileLoadsAndReadsAudio() async throws {
        let url = try XCTUnwrap(Bundle(for: VoiceDetectorTests.self).url(forResource: "shruti-telugu", withExtension: "cact"))
        let ears = try SpeechToText(modelURL: url)
        let silence = try await ears.text(from: [Float](repeating: 0, count: 16_000))
        XCTAssertLessThan(silence.count, 40)
    }
}
