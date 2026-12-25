import Foundation
import JavaScriptCore

struct SpokenTime: Decodable, Equatable {
    let hour: Int
    let minute: Int
    let dayOffset: Int

    func date(from now: Date = Date(), calendar: Calendar = .current) -> Date? {
        guard let day = calendar.date(byAdding: .day, value: dayOffset, to: calendar.startOfDay(for: now)) else { return nil }
        return calendar.date(bySettingHour: hour, minute: minute, second: 0, of: day)
    }
}

struct AppLink: Decodable, Equatable {
    let title: String
    let url: String
}

struct Decision: Decodable {
    enum Kind: String, Decodable { case alarm, reminder, torch, open, call, ask, chat, unsupported }
    let kind: Kind
    let say: String
    let confirm: Bool
    let lang: String
    let time: SpokenTime?
    let text: String?
    let on: Bool?
    let app: AppLink?
    let name: String?

    enum CodingKeys: String, CodingKey {
        case kind = "do", say, confirm, lang, time, text, on, app, name
    }
}

/// Runs brain/rules.js, the same file that is tested on the laptop.
@MainActor
final class Rules {
    private let js: JSContext

    init(source: String) throws {
        guard let js = JSContext() else { throw AppError("The rules could not start.") }
        self.js = js
        js.evaluateScript(source)
        guard js.exception == nil, js.objectForKeyedSubscript("Rules")?.isObject == true else {
            throw AppError("The rules file is broken.")
        }
    }

    private func call(_ name: String, _ arguments: [Any]) -> JSValue? {
        js.exception = nil
        let value = js.objectForKeyedSubscript("Rules")?.invokeMethod(name, withArguments: arguments)
        return js.exception == nil ? value : nil
    }

    func clean(_ sentence: String) -> String { call("clean", [sentence])?.toString() ?? "" }
    func isYes(_ sentence: String) -> Bool { call("isYes", [sentence])?.toBool() ?? false }
    func isNo(_ sentence: String) -> Bool { call("isNo", [sentence])?.toBool() ?? false }

    /// Was the app's name said, and what is left of the sentence without it.
    func wake(_ sentence: String) -> (called: Bool, rest: String) {
        guard let value = call("wake", [sentence]), value.isObject else { return (false, clean(sentence)) }
        return (value.forProperty("called")?.toBool() ?? false, value.forProperty("rest")?.toString() ?? "")
    }

    func matchContacts(_ name: String, _ contacts: [String]) -> [Int] {
        (call("matchContacts", [name, contacts])?.toArray() as? [NSNumber])?.map(\.intValue) ?? []
    }

    func decide(_ sentence: String, reply: String, now: Date = Date()) throws -> Decision {
        let clock = Calendar.current.dateComponents([.hour, .minute], from: now)
        let time = ["hour": clock.hour ?? 0, "minute": clock.minute ?? 0]
        guard let object = call("decide", [sentence, reply, time])?.toObject(),
              JSONSerialization.isValidJSONObject(object) else { throw AppError("The rules could not decide.") }
        return try JSONDecoder().decode(Decision.self, from: JSONSerialization.data(withJSONObject: object))
    }
}
