import AppIntents
import SwiftUI

@main
struct PrasamsaApp: App {
    @StateObject private var assistant = Assistant.shared
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            MainView()
                .environmentObject(assistant)
                .task { await assistant.prepare() }
        }
        .onChange(of: phase) { _, new in
            // iOS does not let an app use the graphics chip or keep listening in the background.
            assistant.setBackground(new == .background)
        }
    }
}

/// Lets the Action Button open the app and start listening:
/// Settings > Action Button > Shortcut > Talk to Prasamsa.
struct TalkIntent: AppIntent {
    static let title: LocalizedStringResource = "Talk to Prasamsa"
    static let openAppWhenRun = true

    @MainActor
    func perform() async throws -> some IntentResult {
        await Assistant.shared.prepare()
        Assistant.shared.startListening()
        return .result()
    }
}

struct PrasamsaShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: TalkIntent(), phrases: ["Talk to \(.applicationName)"],
                    shortTitle: "Talk", systemImageName: "mic.fill")
    }
}
