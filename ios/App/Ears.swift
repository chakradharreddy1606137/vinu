import AVFoundation

/// Part 3: turns recorded speech into text with Shruti Telugu, fully on the phone.
final class SpeechToText: @unchecked Sendable {
    private let queue = DispatchQueue(label: "prasamsa.stt", qos: .userInitiated)
    private let model: UnsafeMutableBufferPointer<UInt8>   // the engine reads from this, so it must stay alive

    init(modelURL: URL) throws {
        let data = try Data(contentsOf: modelURL)
        model = .allocate(capacity: data.count)
        _ = model.initialize(from: data)
        guard cactus_load(model.baseAddress, UInt64(data.count)) >= 0 else {
            model.deallocate()
            throw AppError("The speech file could not be loaded: " + Self.lastError())
        }
        cactus_set_threads(2)
    }

    private static func lastError() -> String { cactus_last_error().map { String(cString: $0) } ?? "unknown" }

    func text(from samples: [Float]) async throws -> String {
        try await withCheckedThrowingContinuation { done in
            queue.async { done.resume(with: Result { try self.run(samples) }) }
        }
    }

    private func run(_ samples: [Float]) throws -> String {
        var out = [CChar](repeating: 0, count: 1 << 17)
        guard cactus_transcribe(samples, Int32(samples.count), nil, nil, 0, &out, Int32(out.count)) >= 0 else {
            throw AppError("I could not hear that: " + Self.lastError())
        }
        struct Reply: Decodable { let text: String }
        let raw = String(cString: out)
        guard let reply = try? JSONDecoder().decode(Reply.self, from: Data(raw.utf8)) else {
            throw AppError("The speech engine gave an answer I could not read.")
        }
        return reply.text
    }
}

/// The microphone, with the iPhone's echo cancellation on so the app does not hear itself.
final class Microphone {
    private let engine = AVAudioEngine()
    private var watchers: [NSObjectProtocol] = []

    /// onStopped runs on the main queue when iOS takes the microphone away, for example for a phone call.
    func start(_ onSamples: @escaping @Sendable ([Float]) -> Void, onStopped: @escaping @Sendable () -> Void) throws {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.defaultToSpeaker, .allowBluetoothHFP])
        try session.setActive(true)

        let input = engine.inputNode
        try input.setVoiceProcessingEnabled(true)
        let source = input.outputFormat(forBus: 0)
        guard source.sampleRate > 0,
              let mono = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: source.sampleRate, channels: 1, interleaved: false),
              let target = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: Double(VoiceDetector.rate), channels: 1, interleaved: false),
              let converter = AVAudioConverter(from: mono, to: target) else { throw AppError("The microphone could not start.") }

        input.installTap(onBus: 0, bufferSize: 2048, format: source) { buffer, _ in
            guard let channel = buffer.floatChannelData?[0],
                  let first = AVAudioPCMBuffer(pcmFormat: mono, frameCapacity: buffer.frameLength) else { return }
            first.frameLength = buffer.frameLength
            first.floatChannelData![0].update(from: channel, count: Int(buffer.frameLength))
            let room = AVAudioFrameCount(Double(buffer.frameLength) * target.sampleRate / mono.sampleRate) + 32
            guard let small = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: room) else { return }
            var given = false
            var failure: NSError?
            converter.convert(to: small, error: &failure) { _, status in
                status.pointee = given ? .noDataNow : .haveData
                defer { given = true }
                return given ? nil : first
            }
            guard failure == nil, small.frameLength > 0 else { return }
            onSamples(Array(UnsafeBufferPointer(start: small.floatChannelData![0], count: Int(small.frameLength))))
        }
        engine.prepare()
        do { try engine.start() } catch {
            input.removeTap(onBus: 0)
            throw error
        }
        let center = NotificationCenter.default
        watchers = [
            center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { note in
                let kind = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
                if kind == AVAudioSession.InterruptionType.began.rawValue { onStopped() }
            },
            center.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { [weak engine] _ in
                if engine?.isRunning == false { onStopped() } // for example, Bluetooth was connected
            }
        ]
    }

    func stop() {
        watchers.forEach(NotificationCenter.default.removeObserver)
        watchers = []
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}
