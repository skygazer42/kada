// Codync native call/audio contracts extracted for the Kada paired portal; Apache-2.0.
import Foundation
import Observation
import KadaKit

enum VoiceProvider: String, Sendable { case openAI = "openai", gemini }
enum VoiceFailureKind: String, Sendable { case microphone, connection, provider }
enum CallSearchUse: Sendable { case enabled, answered }
enum VoicePhase: Equatable {
    case starting, listening, speaking, reconnecting, interrupted, ended
    case failed(String, VoiceFailureKind)
    var isFailed: Bool { if case .failed = self { true } else { false } }
    var isActive: Bool { self == .listening || self == .speaking }
    var isConnecting: Bool { self == .starting || self == .reconnecting }
    var holdsCall: Bool { isActive || self == .reconnecting || self == .interrupted }
}
@MainActor enum Reconnect { static var delays: [Double] = [1, 2, 4] }
@MainActor protocol VoiceEngine: AnyObject, Observable {
    var phase: VoicePhase { get }
    var level: Float { get }
    var muted: Bool { get set }
    var provider: VoiceProvider? { get }
    var searchResult: CallSearchResult? { get }
    var onActivityChanged: ((Bool) -> Void)? { get set }
    func start() async
    func end()
    func interrupt()
    func speak(reply: String)
    func announce(_ notice: String)
    func progress(_ text: String)
    func resume()
}
extension VoiceEngine {
    var searchResult: CallSearchResult? { nil }
    func progress(_ text: String) {}
    func resume() {}
}
struct VoiceError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}
struct CallSession: Sendable {
    let credential: String?
    let googleSearch: Bool
    let instructions: String
    let tools: Data
    init(json: Data) throws {
        guard let value = try JSONSerialization.jsonObject(with: json) as? [String: Any], let instructions = value["instructions"] as? String else { throw VoiceError("原电脑未提供通话指令。") }
        credential = value["credential"] as? String
        googleSearch = value["googleSearch"] as? Bool ?? false
        self.instructions = instructions
        tools = try JSONSerialization.data(withJSONObject: value["tools"] as? [Any] ?? [])
    }
}
struct CallLine: Codable, Hashable, Sendable, Identifiable {
    var from: String
    var text: String
    var at: Int64
    var id: String
    var object: [String: Any] { ["from": from, "text": text, "at": at, "id": id] }
}
