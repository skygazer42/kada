import Foundation
import CryptoKit

/** Codync signed relay transport and FrameSealer/FrameOpener carry Kada portal RPC. */
actor PortalRelay {
    let host: PortalHost
    let identity: DeviceIdentity
    var socket: URLSessionWebSocketTask?
    var handshake: RelayCrypto.Handshake?
    var sealer: RelayCrypto.FrameSealer?
    var opener: RelayCrypto.FrameOpener?
    var calls: [Int: CheckedContinuation<[String: Any], Error>] = [:]
    var nextID = 0
    var opening: Task<Void, Error>?
    var writer: Task<Void, Error>?
    var heartbeat: Task<Void, Never>?
    init(host: PortalHost, identity: DeviceIdentity) { self.host = host; self.identity = identity }
    private func connect() async throws {
        if sealer != nil { return }; if let opening { try await opening.value; return }
        let task = Task { try await self.open() }; opening = task
        do { try await task.value; opening = nil } catch { opening = nil; throw error }
    }
    private func open() async throws {
        guard let relay = host.computer.cloud, var url = URLComponents(url: relay, resolvingAgainstBaseURL: false) else { throw PortalError("原电脑未配置中继。") }
        let path = "/v1/relay/device/\(host.id)?v=1", timestamp = Int64(Date().timeIntervalSince1970 * 1000), nonce = Data.random(16).base64URL
        let authority = (relay.host ?? "").lowercased() + (relay.port.map { ":\($0)" } ?? "")
        let input = RelayCrypto.requestSigInput(method: "GET", authority: authority, pathAndQuery: path, ts: timestamp, nonce: nonce, body: Data())
        url.scheme = "wss"; url.path = "/v1/relay/device/" + host.id; url.query = "v=1"
        var request = URLRequest(url: url.url!); request.setValue("v=1,kid=\(identity.publicKey),ts=\(timestamp),nonce=\(nonce),sig=\(try identity.sign(input).base64URL)", forHTTPHeaderField: "Codync-Sig")
        let current = URLSession.kada.webSocketTask(with: request); socket = current; current.resume()
        handshake = try RelayCrypto.Handshake(computer: host.computer, deviceKey: identity.signing.publicKey.rawRepresentation)
        var connected = false
        while !connected {
            let wire = try await current.receive(); guard case let .string(text) = wire, let value = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else { throw PortalError("中继握手无效。") }
            if value["t"] as? String == "presence" {
                guard value["online"] as? Bool == true else { throw PortalError("原电脑离线。") }
                let hello: [String: Any] = ["t": "hello", "v": 1, "dk": identity.publicKey, "ek": handshake!.ekD.base64URL, "n": handshake!.n.base64URL, "sig": try identity.sign(handshake!.signInput).base64URL]
                try await send(hello)
            } else if value["t"] as? String == "welcome" {
                guard let ek = value["ek"] as? String, let sig = value["sig"] as? String, let raw = Data(base64URL: ek), let signature = Data(base64URL: sig) else { throw PortalError("原电脑身份不可用。") }
                let keys = try handshake!.finish(ekH: raw, sig: signature); sealer = .init(key: keys.d2h); opener = .init(key: keys.h2d, limit: 40 * 1024 * 1024); connected = true
            } else if value["t"] as? String == "reject" { throw PortalError("原电脑已撤回此设备授权。") }
        }
        Task { await self.listen(current) }
        heartbeat?.cancel()
        heartbeat = Task { while !Task.isCancelled { try? await Task.sleep(for: .seconds(30)); if Task.isCancelled { return }; do { try await current.send(.string("{\"t\":\"ping\"}")) } catch { return } } }
    }
    private func send(_ value: [String: Any]) async throws { guard let socket else { throw PortalError("中继连接已结束。") }; let data = try JSONSerialization.data(withJSONObject: value); try await socket.send(.string(String(decoding: data, as: UTF8.self))) }
    private func listen(_ current: URLSessionWebSocketTask) async {
        do { while socket === current {
            let wire = try await current.receive(); guard case let .string(text) = wire, text.utf8.count <= 1024 * 1024, let value = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else { throw PortalError("中继帧无效。") }
            guard value["t"] as? String == "f" else { continue }
            guard let counter = value["c"] as? UInt64, let data = value["d"] as? String, let bytes = Data(base64URL: data) else { throw PortalError("原加密帧无效。") }
            if let message = try opener!.open(c: counter, d: bytes), let reply = try JSONSerialization.jsonObject(with: message) as? [String: Any], let id = reply["id"] as? Int { calls.removeValue(forKey: id)?.resume(returning: reply) }
        } } catch { for call in calls.values { call.resume(throwing: error) }; calls.removeAll(); socket = nil; sealer = nil; opener = nil }
    }
    func request(_ path: String, method: String, body: Data?, type: String, filename: String?) async throws -> (data: Data, status: Int, headers: [String: String]) {
        try await connect(); nextID += 1; let id = nextID
        var headers = ["Content-Type": type]; if let filename { headers["X-Kada-Filename"] = filename.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed); if let body { headers["X-Kada-SHA256"] = SHA256.hash(data: body).map { String(format: "%02x", $0) }.joined() } }
        var params: [String: Any] = ["method": method, "path": path, "token": host.token, "headers": headers]; if let body { params["body"] = body.base64EncodedString() }
        let input = try JSONSerialization.data(withJSONObject: ["t": "req", "id": id, "method": "portal", "params": params])
        let frames = try sealer!.seal(input)
        let reply = try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<[String: Any], Error>) in
            calls[id] = continuation
            let previous = writer
            writer = Task { do { try await previous?.value; for frame in frames { try await send(["t": "f", "c": frame.c, "d": frame.d.base64URL]) } } catch { calls.removeValue(forKey: id)?.resume(throwing: error); throw error } }
            Task { try? await Task.sleep(for: .seconds(65)); calls.removeValue(forKey: id)?.resume(throwing: PortalError("原中继请求超时，已提交动作可能已执行，请读取原回执。")) }
        }
        if let error = reply["error"] as? [String: Any] { throw PortalError(error["message"] as? String ?? "原电脑拒绝请求。") }
        guard let value = reply["result"] as? [String: Any], let code = value["status"] as? Int, let encoded = value["body"] as? String, let data = Data(base64Encoded: encoded) else { throw PortalError("原响应无效。") }
        return (data, code, value["headers"] as? [String: String] ?? [:])
    }
    func close() { heartbeat?.cancel(); heartbeat = nil; writer?.cancel(); writer = nil; socket?.cancel(with: .normalClosure, reason: nil); socket = nil; sealer = nil; opener = nil; for value in calls.values { value.resume(throwing: PortalError("连接已结束。")) }; calls.removeAll() }
}
