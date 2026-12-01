import Foundation
import CryptoKit
import Security

public typealias ComputerID = String
public struct Computer: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    public var name: String
    public var signKey: String
    public var boxKey: String
    public var urls: [String]
    public var cloud: URL?
}
public struct PortalHost: Codable, Hashable, Identifiable, Sendable {
    public var computer: Computer
    public var origin: URL
    public var token: String
    public var accountId: String
    public var deviceId: String
    public var id: String { computer.id }
}
public struct DeviceIdentity: Sendable {
    let signing: Curve25519.Signing.PrivateKey
    let push: Curve25519.KeyAgreement.PrivateKey
    public var publicKey: String { signing.publicKey.rawRepresentation.base64URL }
    public var pushKey: String { push.publicKey.rawRepresentation.base64URL }
    public static func load() throws -> Self {
        let signing: Curve25519.Signing.PrivateKey = try Keychain.createOrRead(service: "app.kada.mobile.signing", account: "device") { Curve25519.Signing.PrivateKey() }
        let push: Curve25519.KeyAgreement.PrivateKey = try Keychain.createOrRead(service: "app.kada.mobile.push", account: "device") { Curve25519.KeyAgreement.PrivateKey() }
        return .init(signing: signing, push: push)
    }
    func sign(_ data: Data) throws -> Data { try signing.signature(for: data) }
}
extension Keychain {
    static func createOrRead<K: RawKey>(service: String, account: String, _ make: () -> K) throws -> K {
        if let data = try read(service: service, account: account) { return try K(rawRepresentation: data) }
        return try create(service: service, account: account, make)
    }
}
public enum Pairing {
    public struct Offer { public let computer: Computer; public let origin: URL; let offer: String; let code: String }
    public static func directURLs(_ values: [String]) -> [String] {
        var seen = Set<String>()
        return Array(values.filter { value in guard let url = URL(string: value), url.scheme == "https", url.host != nil, url.user == nil, url.password == nil, url.query == nil, url.fragment == nil else { return false }; return seen.insert(value).inserted }.prefix(16))
    }
    public static func parse(_ text: String) throws -> Offer {
        guard let url = URLComponents(string: text.trimmingCharacters(in: .whitespacesAndNewlines)), url.scheme == "kada", url.host == "pair", let items = url.queryItems else { throw PortalError("请使用 Kada 电脑生成的原生配对链接。") }
        var fields: [String: String] = [:]
        for item in items { guard fields[item.name] == nil else { throw PortalError("配对字段重复。") }; fields[item.name] = item.value ?? "" }
        guard fields["v"] == "1", let originText = fields["origin"], directURLs([originText]).count == 1, let origin = URL(string: originText), let id = fields["id"], let signKey = fields["sk"], let box = fields["bk"], let raw = Data(base64URL: signKey), raw.count == 32, Data(base64URL: box)?.count == 32, RelayCrypto.computerId(signKey: raw) == id, let offer = fields["offer"], UUID(uuidString: offer) != nil, let code = fields["code"], Data(base64URL: code)?.count == 32 else { throw PortalError("配对链接损坏或版本不匹配。") }
        let relay = fields["relay"].flatMap(URL.init(string:)); if let relay, relay.scheme != "https" || relay.user != nil || relay.password != nil || relay.query != nil || relay.fragment != nil || !["", "/"].contains(relay.path) { throw PortalError("中继地址必须使用 HTTPS origin。") }
        return .init(computer: .init(id: id, name: fields["name"] ?? "Computer", signKey: signKey, boxKey: box, urls: [originText], cloud: relay), origin: origin, offer: offer, code: code)
    }
    public static func redeem(_ text: String, identity: DeviceIdentity) async throws -> PortalHost {
        let offer = try parse(text), signed = try JSONSerialization.data(withJSONObject: ["kada/mobile-pair/v1", offer.offer, offer.code, identity.publicKey], options: [.withoutEscapingSlashes])
        let body: [String: Any] = ["offer": offer.offer, "code": offer.code, "deviceKey": identity.publicKey, "signature": try identity.sign(signed).base64URL]
        var request = URLRequest(url: offer.origin.appendingPathComponent("native/pair")); request.httpMethod = "POST"; request.setValue("application/json", forHTTPHeaderField: "Content-Type"); request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, response) = try await URLSession.kada.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200, let value = try JSONSerialization.jsonObject(with: data) as? [String: Any], value["id"] as? String == offer.computer.id, value["signKey"] as? String == offer.computer.signKey, let token = value["token"] as? String, let account = value["accountId"] as? String, let device = value["deviceId"] as? String else { throw PortalError("配对被拒绝、过期或原电脑身份已变化。") }
        return .init(computer: offer.computer, origin: offer.origin, token: token, accountId: account, deviceId: device)
    }
}
public struct PortalError: LocalizedError { public var message: String; public var status: Int?; public init(_ value: String, status: Int? = nil) { message = value; self.status = status }; public var errorDescription: String? { message } }
final class NoRedirect: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}
extension URLSession { static let kada = URLSession(configuration: .ephemeral, delegate: NoRedirect(), delegateQueue: nil) }

/** Codync's stable per-install Keychain storage, adapted to original Kada pairing and drafts. */
public final class DeviceStore {
    public init() {}
    private func read(_ name: String) throws -> Data? { try Keychain.read(service: "app.kada.mobile.private", account: name) }
    private func write(_ value: Data, _ name: String) throws {
        let query: [CFString: Any] = [kSecClass: kSecClassGenericPassword, kSecAttrService: "app.kada.mobile.private", kSecAttrAccount: name, kSecAttrSynchronizable: false]
        let status = SecItemUpdate(query as CFDictionary, [kSecValueData: value] as CFDictionary)
        if status == errSecItemNotFound { try Keychain.add(value, service: "app.kada.mobile.private", account: name) }
        else if status != errSecSuccess { throw PortalError("无法保存此设备的原配对或草稿（\(status)）。") }
    }
    public func hosts() throws -> [PortalHost] { guard let bytes = try read("hosts") else { return [] }; return try JSONDecoder().decode([PortalHost].self, from: bytes) }
    public func save(_ host: PortalHost) throws { try write(JSONEncoder().encode(hosts().filter { $0.id != host.id } + [host]), "hosts") }
    public func remove(_ id: String) throws { try write(JSONEncoder().encode(hosts().filter { $0.id != id }), "hosts") }
    public func draft(_ key: String) throws -> String { try read("draft:" + key).flatMap { String(data: $0, encoding: .utf8) } ?? "" }
    public func draft(_ key: String, text: String) throws { try write(Data(text.utf8), "draft:" + key) }
    public func requestID(_ key: String, text: String) throws -> String {
        if let bytes = try read("send:" + key), let value = try JSONSerialization.jsonObject(with: bytes) as? [String: String], value["text"] == text, let id = value["id"] { return id }
        let id = UUID().uuidString; try write(JSONSerialization.data(withJSONObject: ["id": id, "text": text]), "send:" + key); return id
    }
    public func finishRequestID(_ key:String,requestId:String)throws{if let data=try read("send:"+key),let saved=try JSONSerialization.jsonObject(with:data) as? [String:String],saved["id"]==requestId{try write(Data("{}".utf8),"send:"+key)}}
    public func pushToken() throws -> String? { try read("apns-token").flatMap { String(data: $0, encoding: .utf8) } }
    public func pushToken(_ value: String) throws { try write(Data(value.utf8), "apns-token") }
}
