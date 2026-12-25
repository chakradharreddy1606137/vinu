import CryptoKit
import Foundation

/// Keeps the 1.28 GB LLM file. This is the only place in the app that ever uses the internet, only
/// when you press Download, and only to fetch this one file. You can also copy the file into the
/// app's folder from a computer and never go online at all.
@MainActor
final class ModelStore: NSObject, ObservableObject, URLSessionDownloadDelegate {
    enum State: Equatable { case checking, missing, downloading(Double), ready, failed(String) }

    nonisolated static let fileName = "Qwen3.5-2B-Q4_K_M.gguf"
    nonisolated static let size: Int64 = 1_280_835_840
    nonisolated static let sha256 = "aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223"
    private static let source = URL(string: "https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/f6d5376be1edb4d416d56da11e5397a961aca8ae/Qwen3.5-2B-Q4_K_M.gguf")!
    nonisolated private static let checkedKey = "checkedModel"

    @Published private(set) var state: State = .checking
    var onReady: (() -> Void)?
    private var session: URLSession?

    /// Where a computer can drop the file. Other programs can change it, so it is never loaded from here.
    nonisolated private static var dropped: URL {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent(fileName)
    }
    /// Private to the app. The file is moved here first and checked here, then always loaded from here.
    nonisolated static var file: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent(fileName)
    }

    nonisolated private static func adopt(_ source: URL) throws {
        UserDefaults.standard.removeObject(forKey: checkedKey) // a new file is always checked again
        let files = FileManager.default
        try files.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        if files.fileExists(atPath: file.path) { try files.removeItem(at: file) }
        try files.moveItem(at: source, to: file)
        var target = file, values = URLResourceValues()
        values.isExcludedFromBackup = true
        try target.setResourceValues(values)
    }

    func check() async {
        if Self.sizeOnDisk(Self.dropped) == Self.size {
            do { try Self.adopt(Self.dropped) } catch { state = .failed(error.localizedDescription); return }
        }
        guard Self.sizeOnDisk(Self.file) == Self.size else {
            UserDefaults.standard.removeObject(forKey: Self.checkedKey)
            state = .missing
            return
        }
        if UserDefaults.standard.string(forKey: Self.checkedKey) != Self.sha256 {
            state = .checking
            guard await Self.isGenuine(Self.file) else {
                state = .failed("The LLM file is damaged. Please get it again.")
                try? FileManager.default.removeItem(at: Self.file)
                return
            }
            UserDefaults.standard.set(Self.sha256, forKey: Self.checkedKey)
        }
        state = .ready
        onReady?()
    }

    func download() {
        if case .downloading = state { return }
        state = .downloading(0)
        let settings = URLSessionConfiguration.ephemeral
        settings.waitsForConnectivity = true
        let session = URLSession(configuration: settings, delegate: self, delegateQueue: nil)
        self.session = session
        session.downloadTask(with: Self.source).resume()
    }

    nonisolated private static func sizeOnDisk(_ url: URL) -> Int64? {
        (try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? NSNumber)?.int64Value
    }

    nonisolated private static func isGenuine(_ url: URL) async -> Bool {
        await Task.detached {
            guard let handle = try? FileHandle(forReadingFrom: url) else { return false }
            defer { try? handle.close() }
            var hash = SHA256()
            while true {
                let more: Bool = autoreleasepool {
                    guard let part = try? handle.read(upToCount: 4 << 20), !part.isEmpty else { return false }
                    hash.update(data: part)
                    return true
                }
                if !more { break }
            }
            return hash.finalize().map { String(format: "%02x", $0) }.joined() == sha256
        }.value
    }

    nonisolated func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData: Int64,
                                totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64) {
        let part = min(1, Double(totalBytesWritten) / Double(Self.size))
        Task { @MainActor in if case .downloading = self.state { self.state = .downloading(part) } }
    }

    nonisolated func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        // The file at `location` is deleted when this returns, so move it now.
        var problem: String?
        do {
            guard (downloadTask.response as? HTTPURLResponse)?.statusCode == 200,
                  Self.sizeOnDisk(location) == Self.size else { throw AppError("The download was not complete. Try again.") }
            try Self.adopt(location)
        } catch { problem = error.localizedDescription }
        let message = problem
        Task { @MainActor in
            if let message { self.state = .failed(message) } else { await self.check() }
        }
    }

    nonisolated func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        session.finishTasksAndInvalidate()
        guard let message = error?.localizedDescription else { return }
        Task { @MainActor in self.state = .failed(message) }
    }
}
