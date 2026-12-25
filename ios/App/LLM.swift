import Foundation
import llama

struct AppError: LocalizedError {
    let errorDescription: String?
    init(_ text: String) { errorDescription = text }
}

/// Part 1 and 2: the brain (Qwen 3.5 2B) running in the llama.cpp engine.
/// Every call runs on one private queue, because the engine is not thread safe.
final class LLM: @unchecked Sendable {
    private let queue = DispatchQueue(label: "vinu.llm", qos: .userInitiated)
    private let model: OpaquePointer
    private let context: OpaquePointer
    private let vocab: OpaquePointer
    private let batch: OpaquePointer
    private let grammar: String
    private let promptEnd: String
    /// The engine's memory right after reading the fixed instructions. Restoring it for each
    /// sentence is much faster than reading the instructions again.
    private var saved: [UInt8] = []
    private var savedLength: Int32 = 0

    private let lock = NSLock()
    private var isPaused = false
    /// iOS refuses graphics work from an app in the background, so an answer in progress must stop.
    var paused: Bool {
        get { lock.withLock { isPaused } }
        set { lock.withLock { isPaused = newValue } }
    }

    private static let contextSize: UInt32 = 2048
    private static let batchSize = 512

    /// Slow (seconds). Call it away from the main thread.
    init(modelPath: String, promptStart: String, promptEnd: String, grammar: String) throws {
        llama_backend_init()
        var modelSettings = llama_model_default_params()
        #if targetEnvironment(simulator)
        modelSettings.n_gpu_layers = 0
        #else
        modelSettings.n_gpu_layers = 99
        #endif
        guard let model = llama_model_load_from_file(modelPath, modelSettings) else {
            throw AppError("The LLM file could not be loaded.")
        }
        var settings = llama_context_default_params()
        settings.n_ctx = Self.contextSize
        settings.n_batch = UInt32(Self.batchSize)
        settings.n_threads = 4
        settings.n_threads_batch = 4
        guard let context = llama_init_from_model(model, settings) else {
            llama_model_free(model)
            throw AppError("Not enough memory for the LLM. Close other apps and try again.")
        }
        guard let vocab = llama_model_get_vocab(model), let batch = llama_batch_ext_init(context) else {
            llama_free(context)
            llama_model_free(model)
            throw AppError("The LLM could not start.")
        }
        self.model = model
        self.context = context
        self.vocab = vocab
        self.batch = batch
        self.grammar = grammar
        self.promptEnd = promptEnd

        savedLength = try feed(tokens(promptStart), at: 0, wantAnswer: false)
        saved = [UInt8](repeating: 0, count: llama_state_seq_get_size(context, 0))
        let written = llama_state_seq_get_data(context, &saved, saved.count, 0)
        guard written > 0 else { throw AppError("The LLM could not save its instructions.") }
        saved.removeLast(saved.count - written)
    }

    deinit {
        llama_batch_ext_free(batch)
        llama_free(context)
        llama_model_free(model)
    }

    /// Returns the JSON text for one sentence. The sentence must already be cleaned by Rules.
    func answer(_ sentence: String) async throws -> String {
        try await withCheckedThrowingContinuation { done in
            queue.async { done.resume(with: Result { try self.run(sentence) }) }
        }
    }

    private func run(_ sentence: String) throws -> String {
        llama_memory_clear(llama_get_memory(context), true)
        guard llama_state_seq_set_data(context, saved, saved.count, 0) > 0 else {
            throw AppError("The LLM lost its instructions. Restart the app.")
        }
        var position = try feed(tokens(sentence + promptEnd), at: savedLength, wantAnswer: true)

        guard let chain = llama_sampler_chain_init(llama_sampler_chain_default_params()) else {
            throw AppError("The LLM could not answer.")
        }
        defer { llama_sampler_free(chain) }
        guard let rules = llama_sampler_init_grammar(vocab, grammar, "root") else {
            throw AppError("The answer format file is broken.")
        }
        llama_sampler_chain_add(chain, rules)
        llama_sampler_chain_add(chain, llama_sampler_init_greedy())

        var bytes: [UInt8] = []
        for _ in 0..<200 {
            let token = llama_sampler_sample(chain, context, -1)
            if llama_vocab_is_eog(vocab, token) { break }
            var piece = [CChar](repeating: 0, count: 256)
            let count = llama_token_to_piece(vocab, token, &piece, Int32(piece.count), 0, false)
            // A Telugu letter can be split over two tokens, so join bytes first, decode last.
            if count > 0 { bytes += piece[0..<Int(count)].map { UInt8(bitPattern: $0) } }
            position = try feed([token], at: position, wantAnswer: true)
        }
        return String(decoding: bytes, as: UTF8.self)
    }

    private func tokens(_ text: String) throws -> [llama_token] {
        let length = Int32(text.utf8.count)
        var list = [llama_token](repeating: 0, count: Int(length) + 8)
        let count = llama_tokenize(vocab, text, length, &list, Int32(list.count), false, true)
        guard count > 0 else { throw AppError("The sentence could not be read.") }
        return Array(list[0..<Int(count)])
    }

    private func feed(_ list: [llama_token], at first: Int32, wantAnswer: Bool) throws -> Int32 {
        var position = first
        guard Int(first) + list.count < Int(Self.contextSize) else { throw AppError("That sentence is too long.") }
        for from in stride(from: 0, to: list.count, by: Self.batchSize) {
            guard !paused else { throw AppError("Stopped, because the app was closed.") }
            llama_batch_ext_clear(batch)
            for index in from..<min(from + Self.batchSize, list.count) {
                let slot = llama_batch_ext_add_token(batch, 0, list[index])
                guard slot >= 0, llama_batch_ext_set_pos(batch, slot, &position) else {
                    throw AppError("The LLM could not take the sentence.")
                }
                if wantAnswer, index == list.count - 1 {
                    _ = llama_batch_ext_set_output_logits(batch, slot, true)
                }
                position += 1
            }
            guard llama_process(context, LLAMA_PROCESS_TYPE_DECODE, batch) == 0 else {
                throw AppError("The LLM stopped. Restart the app.")
            }
        }
        return position
    }
}
