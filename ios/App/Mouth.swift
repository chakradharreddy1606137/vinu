import AVFoundation

/// Part 4: speaks with the voices already on the iPhone.
@MainActor
final class Mouth: NSObject, AVSpeechSynthesizerDelegate {
    private let synthesizer = AVSpeechSynthesizer()
    var onChange: ((Bool) -> Void)?

    override init() {
        super.init()
        synthesizer.delegate = self
    }

    static var hasTelugu: Bool { AVSpeechSynthesisVoice(language: "te-IN") != nil }

    func say(_ text: String) {
        stop()
        let telugu = text.unicodeScalars.contains { (0x0C00...0x0C7F).contains($0.value) }
        // With no Telugu voice installed the answer is still shown on the screen.
        guard let voice = AVSpeechSynthesisVoice(language: telugu ? "te-IN" : "en-IN")
                ?? (telugu ? nil : AVSpeechSynthesisVoice(language: "en-US")) else { return }
        let words = AVSpeechUtterance(string: text)
        words.voice = voice
        onChange?(true)
        synthesizer.speak(words)
    }

    func stop() {
        if synthesizer.isSpeaking { synthesizer.stopSpeaking(at: .immediate) }
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) { ended() }
    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) { ended() }
    nonisolated private func ended() {
        Task { @MainActor in if !self.synthesizer.isSpeaking { self.onChange?(false) } }
    }
}
