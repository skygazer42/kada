import Foundation
import CryptoKit

public actor PortalClient {
    nonisolated public let host: PortalHost
    private let identity: DeviceIdentity
    nonisolated public let relayFirst: Bool
    private var relay: PortalRelay?
    public init(host: PortalHost, identity: DeviceIdentity, relayFirst: Bool = false) { self.host = host; self.identity = identity; self.relayFirst = relayFirst }
    public func request(_ path: String, method: String = "GET", value: [String: Any]? = nil) async throws -> Any {
        let reply = try await bytes(path, method: method, body: value.map { try JSONSerialization.data(withJSONObject: $0) })
        let result = try JSONSerialization.jsonObject(with: reply.data)
        guard (200..<300).contains(reply.status) else { throw PortalError((result as? [String: Any])?["error"] as? String ?? "原电脑拒绝请求（\(reply.status)）。", status: reply.status) }; return result
    }
    public func bytes(_ path: String, method: String = "GET", body: Data? = nil, type: String = "application/json", filename: String? = nil) async throws -> (data: Data, status: Int, headers: [String: String]) {
        guard path.hasPrefix("/remote/api/"), !path.hasPrefix("//"), !path.contains("#"), let url = URL(string: path, relativeTo: host.origin), url.host == host.origin.host else { throw PortalError("请求超出原配对接口。") }
        if relayFirst { if relay == nil { relay = PortalRelay(host: host, identity: identity) }; return try await relay!.request(path, method: method, body: body, type: type, filename: filename) }
        var request = URLRequest(url: url); request.httpMethod = method; request.httpBody = body; request.timeoutInterval = 65
        request.setValue("Bearer " + host.token, forHTTPHeaderField: "Authorization"); request.setValue(host.origin.absoluteString, forHTTPHeaderField: "Origin"); request.setValue(type, forHTTPHeaderField: "Content-Type")
        if let filename { request.setValue(filename.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed), forHTTPHeaderField: "X-Kada-Filename"); if let body { request.setValue(SHA256.hash(data: body).map { String(format: "%02x", $0) }.joined(), forHTTPHeaderField: "X-Kada-SHA256") } }
        let (stream, response) = try await URLSession.kada.bytes(for: request); guard let response = response as? HTTPURLResponse else { throw PortalError("原电脑响应不可用。") }
        var data = Data(); for try await byte in stream { guard data.count < 28 * 1024 * 1024 else { throw PortalError("返回文件超过上限。") }; data.append(byte) }
        let headers = response.allHeaderFields.reduce(into: [String: String]()) { if let key = $1.key as? String, let value = $1.value as? String { $0[key.lowercased()] = value } }
        return (data, response.statusCode, headers)
    }
    public func session() async throws -> [String: Any] { try await request("/remote/api/session") as? [String: Any] ?? [:] }
    public func conversations() async throws -> [[String: Any]] { try await request("/remote/api/conversations") as? [[String: Any]] ?? [] }
    public func history(_ conversation: String) async throws -> [String: Any] { try await request(Self.route(conversation)) as? [String: Any] ?? [:] }
    public func send(_ conversation: String, text: String, requestID: String, attachments: [String],pasted:[String]=[]) async throws { var body:[String:Any]=["messageId":requestID,"text":text,"attachmentIds":attachments];if !pasted.isEmpty{body["pasted"]=pasted};_ = try await request(Self.route(conversation) + "/messages", method: "POST", value:body) }
    public func confirm(_ conversation: String, revision: Int, digest: String) async throws { _ = try await request(Self.route(conversation) + "/confirm", method: "POST", value: ["revision": revision, "digest": digest]) }
    public func answer(_ conversation: String, questionID: String, text: String, requestID: String) async throws { _ = try await request(Self.route(conversation) + "/question-answers", method: "POST", value: ["questionId": questionID, "requestId": requestID, "answer": text]) }
    public func answerChild(_ conversation: String, childID: Int, questionID: String, text: String, requestID: String) async throws { _ = try await request(Self.route(conversation) + "/child-answers", method: "POST", value: ["childId": childID, "questionId": questionID, "requestId": requestID, "answer": text]) }
    public func control(_ conversation: String, action: String, version: String) async throws { _ = try await request(Self.route(conversation) + "/control", method: "POST", value: ["action": action, "version": version]) }
    public func registerPush(_ token: String, environment: String, bundleID: String) async throws {
        guard let status = try await request("/remote/api/native-push") as? [String: Any], let origin = status["relayOrigin"] as? String, let relay = URL(string: origin), relay.scheme == "https", relay.user == nil, relay.password == nil, relay.query == nil, relay.fragment == nil else { throw PortalError("原推送中继地址不可用。") }
        var registration = URLRequest(url: relay.appendingPathComponent("register")); registration.httpMethod = "POST"; registration.setValue("application/json", forHTTPHeaderField: "Content-Type"); registration.timeoutInterval = 20
        registration.httpBody = try JSONSerialization.data(withJSONObject: ["provider": "apns", "token": token, "env": environment, "kind": "alert", "bundleId": bundleID])
        let (data, response) = try await URLSession.kada.data(for: registration)
        guard (response as? HTTPURLResponse)?.statusCode == 200, let body = try JSONSerialization.jsonObject(with: data) as? [String: Any], let ticket = body["ticket"] as? String else { throw PortalError("原生推送登记被拒绝。") }
        _ = try await request("/remote/api/native-push", method: "POST", value: ["ticket": ticket])
    }
    public func upload(_ conversation: String, file: URL) async throws -> String {
        let bytes = try Data(contentsOf: file); guard bytes.count <= 5 * 1024 * 1024 else { throw PortalError("附件不能超过 5 MiB。") }
        let reply = try await self.bytes(Self.route(conversation) + "/uploads", method: "POST", body: bytes, type: "application/octet-stream", filename: file.lastPathComponent)
        guard (200..<300).contains(reply.status), let value = try JSONSerialization.jsonObject(with: reply.data) as? [String: Any], let id = value["id"] as? String else { throw PortalError("附件上传被拒绝。") }; return id
    }
    public func download(_ artifact: [String: Any]) async throws -> URL {
        guard let path = artifact["href"] as? String, let expected = artifact["sha256"] as? String else { throw PortalError("原文件身份不可用。") }
        let reply = try await bytes(path), hash = SHA256.hash(data: reply.data).map { String(format: "%02x", $0) }.joined()
        guard reply.status == 200, hash == expected, reply.headers["x-kada-sha256"] == expected else { throw PortalError("原交付文件的摘要已变化。") }
        let name = (artifact["name"] as? String ?? "result.bin").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "\\", with: "_")
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString); try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let file = directory.appendingPathComponent(name); try reply.data.write(to: file, options: [.atomic, .completeFileProtectionUnlessOpen]); return file
    }
    public func close() async { await relay?.close(); relay = nil }
    public func fork() -> PortalClient { PortalClient(host: host, identity: identity, relayFirst: relayFirst) }
    nonisolated public static var realtimeSession: URLSession { URLSession.kada }
    nonisolated public static func route(_ conversation: String) -> String { conversation.hasPrefix("assistant:") ? "/remote/api/assistant-threads/" + String(conversation.dropFirst(10)) : "/remote/api/conversations/" + conversation }
}
