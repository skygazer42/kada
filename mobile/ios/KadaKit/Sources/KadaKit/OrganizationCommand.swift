import Foundation

// Original Rakazo owner/member/Space actions mapped to Codync's fixed host/pairing and existing Keychain journal.
// Sources/licenses: third_party/Rakazo/ORGANIZATION-SOURCES.json; third_party/Codync/MOBILE-SOURCES.json.
public struct OrganizationCommand: Codable, Sendable, Equatable {
    public let version: Int
    public let computerId: String
    public let accountId: String
    public let deviceId: String
    public let pairingId: String
    public let organizationId: String
    public let title: String
    public let payload: Data
    public let accept: Bool
    public init(host: PortalHost, pairingId: String, organizationId: String, title: String, body: [String: Any], accept: Bool = false) throws {
        version = 1; computerId = host.id; accountId = host.accountId; deviceId = host.deviceId; self.pairingId = pairingId
        self.organizationId = organizationId; self.title = title; self.accept = accept
        payload = try JSONSerialization.data(withJSONObject: body, options: [.sortedKeys, .withoutEscapingSlashes])
        try validate()
    }
    public func body() throws -> [String: Any] {
        guard let body = try JSONSerialization.jsonObject(with: payload) as? [String: Any] else { throw PortalError("原组织请求内容不可用。") }; return body
    }
    public func validate() throws {
        let body = try body()
        guard version == 1, pairingId.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil,
              organizationId.range(of: "^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$", options: .regularExpression) != nil,
              payload.count <= 65536, title.count <= 300, let request = body["requestId"] as? String,
              request.range(of: "^[A-Za-z0-9_-]{1,100}$", options: .regularExpression) != nil else { throw PortalError("原组织请求身份或配对代次不可用。") }
        if accept { guard Set(body.keys) == ["requestId", "invitationId"] else { throw PortalError("原邀请请求不可用。") } }
        else { guard let revision = body["revision"] as? Int, revision > 0, let action = body["action"] as? String, Self.actions.contains(action) else { throw PortalError("此原生页面不能登记本机资源或扩大委派上限。") } }
    }
    public func requestId() throws -> String { try validate(); return try body()["requestId"] as! String }
    public func path() throws -> String { try validate(); return "/remote/api/organizations/\(organizationId)/\(accept ? "accept" : "changes")" }
    public func receiptPath() throws -> String { "/remote/api/organizations/\(organizationId)/operations/\(try requestId())" }
    public func accepts(_ value: Any) throws -> Bool {
        guard let result = value as? [String: Any], result["id"] as? String == organizationId, let revision = result["revision"] as? Int, revision > 0 else { return false }
        let input = try body()
        if accept { if result["accepted"] as? Bool != true { return false } }
        else if revision != (input["revision"] as? Int ?? -1) + 1 { return false }
        if let project = input["projectId"] as? String { return result["projectId"] as? String == project && (result["projectRevision"] as? Int ?? 0) == (input["projectRevision"] as? Int ?? -1) + 1 }
        return true
    }
    public func belongs(host: PortalHost, session: [String: Any]) -> Bool {
        host.id == computerId && host.accountId == accountId && host.deviceId == deviceId && session["accountId"] as? String == accountId &&
            session["deviceId"] as? String == deviceId && session["pairingId"] as? String == pairingId
    }
    private static let actions: Set<String> = ["rename", "archive", "invite", "cancel-invitation", "set-member-role", "remove-member", "save-department", "remove-department", "save-grant", "remove-grant",
        "rename-project", "archive-project", "add-project-member", "remove-project-member", "leave-project", "transfer-project"]
}
