import AVFoundation
import Contacts
import EventKit
import UIKit
import UserNotifications
#if canImport(AlarmKit)
import AlarmKit
import SwiftUI
#endif

struct Person: Identifiable, Equatable {
    let id: String
    let name: String
    let number: String
}

/// Part 6: does the five actions. Each one asks iOS for permission the first time it is used.
@MainActor
final class Hands {
    func setAlarm(at date: Date) async throws {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            try await AlarmClock.set(date)
            return
        }
        #endif
        try await notify(at: date) // before iOS 26 apps cannot set real alarms
    }

    private func notify(at date: Date) async throws {
        let center = UNUserNotificationCenter.current()
        guard try await center.requestAuthorization(options: [.alert, .sound]) else {
            throw AppError("Please allow notifications in Settings, then try again.")
        }
        let content = UNMutableNotificationContent()
        content.title = "Alarm"
        content.sound = .default
        let parts = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: date)
        try await center.add(UNNotificationRequest(identifier: UUID().uuidString, content: content,
            trigger: UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)))
    }

    func addReminder(_ text: String, at date: Date) async throws {
        let store = EKEventStore()
        guard try await store.requestFullAccessToReminders() else {
            throw AppError("Please allow Reminders in Settings, then try again.")
        }
        guard let list = store.defaultCalendarForNewReminders() else {
            throw AppError("Open the Reminders app once to make a list.")
        }
        let reminder = EKReminder(eventStore: store)
        reminder.title = text
        reminder.calendar = list
        reminder.dueDateComponents = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: date)
        reminder.addAlarm(EKAlarm(absoluteDate: date))
        try store.save(reminder, commit: true)
    }

    func setTorch(_ on: Bool) throws {
        guard let light = AVCaptureDevice.default(for: .video), light.hasTorch, light.isTorchAvailable else {
            throw AppError("The torch is not available right now.")
        }
        try light.lockForConfiguration()
        defer { light.unlockForConfiguration() }
        light.torchMode = on ? .on : .off
    }

    func open(_ app: AppLink) async throws {
        guard let url = URL(string: app.url), await UIApplication.shared.open(url) else {
            throw AppError("\(app.title) is not on this phone, or iOS did not let me open it.")
        }
    }

    func find(_ name: String, using rules: Rules) async throws -> [Person] {
        let store = CNContactStore()
        guard try await store.requestAccess(for: .contacts) else {
            throw AppError("Please allow Contacts in Settings, then try again.")
        }
        let people = try await Task.detached { () -> [Person] in
            let keys = [CNContactGivenNameKey, CNContactFamilyNameKey, CNContactNicknameKey,
                        CNContactOrganizationNameKey, CNContactPhoneNumbersKey] as [CNKeyDescriptor]
            var found: [Person] = []
            try store.enumerateContacts(with: CNContactFetchRequest(keysToFetch: keys)) { contact, _ in
                let full = [contact.givenName, contact.familyName, contact.nickname].filter { !$0.isEmpty }.joined(separator: " ")
                let label = full.isEmpty ? contact.organizationName : full
                guard !label.isEmpty else { return }
                for (index, phone) in contact.phoneNumbers.enumerated() {
                    found.append(Person(id: "\(contact.identifier)-\(index)", name: label, number: phone.value.stringValue))
                }
            }
            return found
        }.value
        return rules.matchContacts(name, people.map(\.name)).compactMap { people.indices.contains($0) ? people[$0] : nil }
    }

    /// Plain digits only, without an extension such as "ext 56" or ",56".
    nonisolated static func dialable(_ number: String) -> String {
        let main = number.prefix { !",;xX#*".contains($0) }
        return main.filter { ("0"..."9").contains($0) || $0 == "+" }
    }

    func call(_ person: Person) async throws {
        let digits = Self.dialable(person.number)
        guard !digits.isEmpty, let url = URL(string: "tel:\(digits)"), await UIApplication.shared.open(url) else {
            throw AppError("The call could not start.")
        }
    }
}

#if canImport(AlarmKit)
@available(iOS 26.0, *)
private enum AlarmClock {
    struct Info: AlarmMetadata {}

    static func set(_ date: Date) async throws {
        guard try await AlarmManager.shared.requestAuthorization() == .authorized else {
            throw AppError("Please allow alarms in Settings, then try again.")
        }
        let stop = AlarmButton(text: "Stop", textColor: .white, systemImageName: "stop.circle")
        let look = AlarmPresentation(alert: AlarmPresentation.Alert(title: "Alarm", stopButton: stop))
        let attributes = AlarmAttributes<Info>(presentation: look, metadata: Info(), tintColor: .orange)
        _ = try await AlarmManager.shared.schedule(id: UUID(),
            configuration: .alarm(schedule: .fixed(date), attributes: attributes))
    }
}
#endif
