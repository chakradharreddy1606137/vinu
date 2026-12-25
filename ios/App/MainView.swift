import SwiftUI

/// Part 7: the screen.
struct MainView: View {
    @EnvironmentObject private var assistant: Assistant
    @State private var typed = ""

    var body: some View {
        NavigationStack {
            Group {
                if assistant.status == .needsModel { ModelView(store: assistant.store) } else { talk }
            }
            .navigationTitle("Prasamsa")
            .navigationBarTitleDisplayMode(.inline)
        }
    }

    private var talk: some View {
        VStack(spacing: 12) {
            ScrollViewReader { scroll in
                ScrollView {
                    LazyVStack(spacing: 10) {
                        if assistant.lines.isEmpty { examples }
                        ForEach(assistant.lines) { line in
                            Text(line.text)
                                .padding(.horizontal, 14).padding(.vertical, 10)
                                .background(line.mine ? Color.accentColor.opacity(0.2) : Color(.secondarySystemBackground),
                                            in: RoundedRectangle(cornerRadius: 16))
                                .frame(maxWidth: .infinity, alignment: line.mine ? .trailing : .leading)
                                .id(line.id)
                        }
                    }
                    .padding()
                }
                .onChange(of: assistant.lines.count) { _, _ in
                    if let last = assistant.lines.last { withAnimation { scroll.scrollTo(last.id, anchor: .bottom) } }
                }
            }
            if assistant.waiting != nil {
                HStack {
                    Button("No", role: .cancel) { assistant.cancel() }.buttonStyle(.bordered)
                    Button("Yes, do it") { assistant.yes() }.buttonStyle(.borderedProminent)
                }
                .controlSize(.large)
            }
            ForEach(assistant.people) { person in
                Button("\(person.name)  \(person.number)") { assistant.call(person) }.buttonStyle(.bordered)
            }
            Text(label).font(.subheadline).foregroundStyle(.secondary).multilineTextAlignment(.center)
            if case .failed = assistant.status {
                Button("Try again") { assistant.retry() }.buttonStyle(.borderedProminent)
            }
            Button {
                assistant.micOn ? assistant.stopListening() : assistant.startListening()
            } label: {
                Image(systemName: assistant.micOn ? "stop.fill" : "mic.fill")
                    .font(.system(size: 30))
                    .frame(width: 84, height: 84)
                    .foregroundStyle(.white)
                    .background(assistant.micOn ? Color.red : Color.accentColor, in: Circle())
            }
            .accessibilityLabel(assistant.micOn ? "Stop listening" : "Start listening")
            .disabled(!ready)
            HStack {
                TextField("Or type here", text: $typed).textFieldStyle(.roundedBorder).onSubmit(send)
                Button("Send", action: send).disabled(!ready || typed.trimmingCharacters(in: .whitespaces).isEmpty)
            }
            .padding([.horizontal, .bottom])
        }
    }

    private var examples: some View {
        VStack(spacing: 8) {
            Text("Try saying").font(.headline)
            Text("ప్రశంస, అమ్మకి కాల్ చెయ్యి")
            Text("Prasamsa, open WhatsApp")
            Text("రేపు పొద్దున ఆరు గంటలకి అలారం పెట్టు")
            Text("Remind me at 6 pm to buy milk")
            Text("టార్చ్ ఆన్ చెయ్యి")
        }
        .foregroundStyle(.secondary)
        .padding(.top, 60)
    }

    private var ready: Bool {
        switch assistant.status {
        case .loading, .needsModel, .failed: return false
        default: return true
        }
    }

    private var label: String {
        switch assistant.status {
        case .loading: return "Waking up the brain. This takes a little while."
        case .needsModel: return ""
        case .idle: return "Tap to talk"
        case .listening: return "Say \u{201C}Prasamsa\u{201D}, then what you want"
        case .hearing: return "I hear you"
        case .thinking: return "Thinking"
        case .failed(let why): return why
        }
    }

    private func send() {
        let text = typed
        guard ready, !text.trimmingCharacters(in: .whitespaces).isEmpty else { return }
        typed = ""
        assistant.send(text)
    }
}

private struct ModelView: View {
    @ObservedObject var store: ModelStore

    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: "brain").font(.system(size: 48))
            Text("One file is needed").font(.title2.bold())
            Text("The brain is 1.28 GB. Get it once, on Wi-Fi. After that Prasamsa never needs the internet.")
                .multilineTextAlignment(.center).foregroundStyle(.secondary)
            switch store.state {
            case .checking: ProgressView("Checking the file")
            case .downloading(let part): ProgressView(value: part) { Text("\(Int(part * 100))%") }
                Text("Keep the app open.").font(.footnote).foregroundStyle(.secondary)
            case .ready: ProgressView("Starting")
            case .missing: buttons
            case .failed(let why): Text(why).foregroundStyle(.red); buttons
            }
        }
        .padding(32)
    }

    @ViewBuilder private var buttons: some View {
        Button("Download from Hugging Face") { store.download() }.buttonStyle(.borderedProminent)
        Button("I copied it from my computer") { Task { await store.check() } }
    }
}
