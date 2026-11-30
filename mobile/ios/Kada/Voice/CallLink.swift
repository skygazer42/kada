// Codync CallLink transcript/serial ordering adapted to the original Kada paired API; Apache-2.0.
import Foundation
import KadaKit
import Observation

@MainActor @Observable final class CallLink {
    private(set) var call = UUID().uuidString.lowercased()
    private(set) var expiresAt: Int64 = 0
    private(set) var cursor: Int64?
    private(set) var transcribeModel = ""
    private(set) var display: [CallLine] = []
    private(set) var problem: String?
    private let client: PortalClient
    private let taskId: String
    private let store = DeviceStore()
    private let journalPrefix: String
    @ObservationIgnored private var lines: [CallLine] = []
    @ObservationIgnored private var waiting: [CallLine] = []
    @ObservationIgnored private var spoken: [CallLine] = []
    @ObservationIgnored private var pending: [String: PendingTool] = [:]
    @ObservationIgnored private var open = false
    @ObservationIgnored private var hearing = false
    @ObservationIgnored private var ready = false
    @ObservationIgnored private var closed = false
    @ObservationIgnored private var prepared: Data?
    @ObservationIgnored private var queue: Task<Void, Never>?
    private struct PendingTool: Codable, Sendable {
        var name: String
        var arguments: Data
        var body: Data
        var lineIds: [String]
    }
    private struct Journal: Codable {
        var version: Int
        var call: String
        var waiting: [CallLine]
        var spoken: [CallLine]
        var pending: [String: PendingTool]
    }
    init(client: PortalClient, taskId: String, hostId: String) {
        self.client = client; self.taskId = taskId
        journalPrefix = "voice:\(hostId):\(taskId):"
    }
    private func path(_ action: String) -> String { "/remote/api/voice-calls/\(taskId)/\(call)/\(action)" }
    func prepare() async throws -> [String: Any] {
        guard !closed else { throw CancellationError() }
        guard let current = try await client.request("/remote/api/voice-calls/\(taskId)/current") as? [String: Any] else { throw VoiceError("原通话状态不可用。") }
        try Task.checkCancellation(); guard !closed else { throw CancellationError() }
        guard current["busy"] as? Bool != true else { throw VoiceError("原助手正在另一设备通话，请先结束原通话。") }
        if let own = current["current"] as? [String: Any], let id = own["id"] as? String { call = id }
        let original = try store.draft(journalPrefix + call)
        if !original.isEmpty {
            let journal = try JSONDecoder().decode(Journal.self, from: Data(original.utf8))
            guard journal.version == 1, journal.call == call else { throw VoiceError("原通话待续记录不匹配，请保留记录并查看原助手会话。") }
            waiting = journal.waiting; spoken = journal.spoken; pending = journal.pending
        }
        ready = true
        let value = try await session()
        try Task.checkCancellation(); guard !closed else { throw CancellationError() }
        prepared = try JSONSerialization.data(withJSONObject: value)
        try persist()
        return value
    }
    private func session() async throws -> [String: Any] {
        guard !closed else { throw CancellationError() }
        guard let value = try await client.request(path("start"), method: "POST", value: [:]) as? [String: Any],
              let expiry = value["expiresAt"] as? NSNumber, let transcribe = value["transcribeModel"] as? String else { throw VoiceError("原电脑未提供完整语音配置。") }
        expiresAt = expiry.int64Value
        transcribeModel = transcribe
        if cursor == nil { cursor = (value["cursor"] as? NSNumber)?.int64Value }
        return value
    }
    func start(_ mode: String, provider: VoiceProvider? = nil, model chosen: String? = nil, voice: String? = nil, googleSearch: Bool = false) async throws -> CallSession {
        guard !closed, mode == "realtime" else { throw VoiceError("原通话已停止。") }
        let data: Data
        if let first = prepared { prepared = nil; data = first }
        else { let value = try await session(); data = try JSONSerialization.data(withJSONObject: value) }
        guard !closed, let value = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              value["provider"] as? String == provider?.rawValue, value["model"] as? String == chosen, value["voice"] as? String == voice else { throw VoiceError("原电脑的语音配置已变化，请结束后重新选择通话。") }
        return try CallSession(json: data)
    }
    func tool(_ name: String, arguments: Data, id: String) async -> Data {
        let deadline = ContinuousClock.now + .seconds(2)
        while hearing, !closed, ContinuousClock.now < deadline { try? await Task.sleep(for: .milliseconds(100)) }
        return await serial { [self] in
            do {
                guard !closed else { throw VoiceError("原通话已停止，未受理新的语音任务。") }
                guard let args = try JSONSerialization.jsonObject(with: arguments) as? [String: Any] else { throw VoiceError("原语音工具参数不完整。") }
                let canonical = try JSONSerialization.data(withJSONObject: args, options: [.sortedKeys, .withoutEscapingSlashes])
                let intent: PendingTool
                if let old = pending[id] {
                    guard old.name == name, old.arguments == canonical else { throw VoiceError("原语音请求 ID 已有其他内容。") }
                    intent = old
                } else {
                    try queueFresh(withOpen: true)
                    try await sendWaiting()
                    let selected = name == "send_to_bot" ? spoken.map(\.id) : []
                    var body: [String: Any] = ["id": id, "name": name, "arguments": args, "lines": []]
                    if name == "send_to_bot" { body["lineIds"] = selected }
                    intent = PendingTool(name: name, arguments: canonical,
                        body: try JSONSerialization.data(withJSONObject: body, options: [.sortedKeys, .withoutEscapingSlashes]), lineIds: selected)
                    pending[id] = intent
                    if name == "send_to_bot" { spoken.removeAll() }
                }
                try persist()
                let response = try await client.bytes(path("tools"), method: "POST", body: intent.body)
                guard (200..<300).contains(response.status) else { throw VoiceError("原电脑拒绝或尚未确认此语音请求（HTTP \(response.status)）。") }
                pending[id] = nil; try persist(); return response.data
            } catch {
                problem = "原语音请求结果尚未确认，已保留原请求；请查看原助手会话。"
                return (try? JSONSerialization.data(withJSONObject: ["error": problem!])) ?? Data("{}".utf8)
            }
        }.value
    }
    func add(_ from: String, _ piece: String) {
        guard !closed, !piece.isEmpty else { return }
        if from == "user" { hearing = false }
        if open, let last = lines.indices.last, lines[last].from == from {
            lines[last].text += piece
            if let shown = display.firstIndex(where: { $0.id == lines[last].id }) { display[shown].text = lines[last].text }
        } else {
            endTurn()
            let line = CallLine(from: from, text: piece, at: Int64(Date.now.timeIntervalSince1970 * 1000), id: UUID().uuidString.lowercased())
            lines.append(line); display.append(line)
            if display.count > 200 { display.removeFirst(display.count - 200) }
            open = true
        }
    }
    func transcribing(_ on: Bool) { hearing = on }
    func endTurn() {
        open = false
        serial { [self] in
            guard !closed else { return }
            do { try queueFresh(withOpen: false); try await sendWaiting() }
            catch { problem = "部分通话文字尚未同步，原记录保留在本机。" }
        }
    }
    func reply(_ text: String) -> String { "[原助手的实际回复] " + SpokenText.from(text) }
    func notice(_ text: String) -> String { "[Notice] " + text }
    static let progressTag = "[Progress]"
    func progress(_ text: String) -> String { Self.progressTag + " " + text }
    func state(after: Int64?) async throws -> [String: Any] {
        guard let value = try await client.request(path("state") + (after.map { "?after=\($0)" } ?? "")) as? [String: Any] else { throw VoiceError("原通话状态不可用。") }
        return value
    }
    func end() async {
        stopAccepting()
        await serial { [self] in
            do { try queueFresh(withOpen: true); try await sendWaiting() }
            catch { problem = "未同步文字和未知派活仍保留在本机；结束音频不代表原工作完成。" }
            do { _ = try await client.request(path("end"), method: "POST", value: ["lines": []]) }
            catch { problem = "通话音频已停止，原结束记录尚未确认；原待续记录仍保留。" }
            await client.close()
        }.value
    }
    func stopAccepting() { closed = true; prepared = nil }
    private func queueFresh(withOpen: Bool) throws {
        guard ready else { throw VoiceError("原通话待续记录尚未载入，未覆盖原记录。") }
        let count = max(0, open && !withOpen ? lines.count - 1 : lines.count)
        if withOpen { open = false }
        let fresh = Array(lines.prefix(count)); lines.removeFirst(count)
        waiting.append(contentsOf: fresh); spoken.append(contentsOf: fresh.filter { $0.from == "user" })
        try persist()
    }
    private func sendWaiting() async throws {
        while !waiting.isEmpty {
            let batch = Array(waiting.prefix(40))
            _ = try await client.request(path("lines"), method: "POST", value: ["lines": batch.map(\.object)])
            waiting.removeFirst(batch.count); try persist()
        }
    }
    private func persist() throws {
        guard ready else { throw VoiceError("原通话记录尚未载入。") }
        let data = try JSONEncoder().encode(Journal(version: 1, call: call, waiting: waiting, spoken: spoken, pending: pending))
        try store.draft(journalPrefix + call, text: String(decoding: data, as: UTF8.self))
    }
    @discardableResult private func serial<T: Sendable>(_ operation: @escaping @MainActor () async -> T) -> Task<T, Never> {
        let previous = queue
        let task = Task { @MainActor in await previous?.value; return await operation() }
        queue = Task { _ = await task.value }
        return task
    }
}
