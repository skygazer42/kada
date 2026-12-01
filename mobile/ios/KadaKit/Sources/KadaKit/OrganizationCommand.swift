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
        if body["action"] as? String=="invite-guest"{try Self.validateGuest(body)}
        if body["action"] as? String=="revoke-guest"{guard Set(body.keys)==["revision","requestId","action","accountId","joinId"],let account=body["accountId"] as? String,Self.matches(account,"[A-Za-z0-9][A-Za-z0-9_-]{0,79}"),let join=body["joinId"] as? String,Self.matches(join,Self.uuid) else{throw PortalError("原访客代次不可用。")}}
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
        if input["action"] as? String=="invite-guest"{return try guestAcknowledgement(result,input)}
        if input["action"] as? String=="revoke-guest"{return result["accountId"] as? String==input["accountId"] as? String&&result["joinId"] as? String==input["joinId"] as? String&&result["revoked"] as? Bool==true}
        return true
    }
    public func belongs(host: PortalHost, session: [String: Any]) -> Bool {
        host.id == computerId && host.accountId == accountId && host.deviceId == deviceId && session["accountId"] as? String == accountId &&
            session["deviceId"] as? String == deviceId && session["pairingId"] as? String == pairingId
    }
    private static let actions: Set<String> = ["rename", "archive", "invite", "cancel-invitation", "set-member-role", "remove-member", "save-department", "remove-department", "save-grant", "remove-grant",
        "rename-project", "archive-project", "add-project-member", "remove-project-member", "leave-project", "transfer-project","invite-guest","revoke-guest"]
    private static let uuid="[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}"
    private static let flags=["files","controls","edits","queue","assistantInput","approvals"]
    private static let permissions:[String:Set<String>]=["shared-threads":["files","controls","queue","assistantInput","approvals"],"shared-rooms":["files","approvals"],"shared-work-items":["controls","edits"],"shared-templates":["files"],"shared-pages":["files","edits"]]
    private static func matches(_ value:String,_ pattern:String)->Bool{value.range(of:"^(?:"+pattern+")$",options:.regularExpression) != nil}
    private static func access(_ raw:Any)throws->[String:Any]{guard let value=raw as? [String:Any],Set(value.keys).isSubset(of:Set(flags+["role"])),let role=value["role"] as? String,["viewer","participant"].contains(role) else{throw PortalError("原访客权限不可用。")};var result:[String:Any]=["role":role];for flag in flags{guard value[flag]==nil||value[flag] is Bool else{throw PortalError("原访客权限旗标不可用。")};result[flag]=value[flag] as? Bool==true};return result}
    private static func validateGuest(_ body:[String:Any])throws{
        guard Set(body.keys)==["revision","requestId","action","accountId","expiresAt","accessExpiresAt","resources"],let account=body["accountId"] as? String,matches(account,"[A-Za-z0-9][A-Za-z0-9_-]{0,79}"),let invite=body["expiresAt"] as? Int,let end=body["accessExpiresAt"] as? Int,invite>0,end>invite,end<9_007_199_254_740_991,let resources=body["resources"] as? [[String:Any]],(1...64).contains(resources.count) else{throw PortalError("原访客邀请范围/期限不可用。")}
        var identities=Set<String>();for row in resources{guard Set(row.keys)==["scope","resourceId","access"]||Set(row.keys)==["scope","resourceId","access","projectId"],let scope=row["scope"] as? String,let allowed=permissions[scope],let id=row["resourceId"] as? String,identities.insert(scope+":"+id).inserted,matches(id,scope=="shared-templates" ? "[a-z0-9][a-z0-9-]{0,47}":uuid),let raw=row["access"] else{throw PortalError("选择准确且不重复的原访客资源。")};if let project=row["projectId"] as? String{guard matches(project,uuid) else{throw PortalError("原项目身份不可用。")}}else if row["projectId"] != nil{throw PortalError("原项目身份不可用。")};let grant=try access(raw),role=grant["role"] as! String;guard scope != "shared-templates"||role=="viewer",flags.allSatisfy({grant[$0] as? Bool != true||allowed.contains($0)&&($0=="files"||role=="participant")}) else{throw PortalError("原访客权限超过该资源类型。")}}
    }
    private func guestAcknowledgement(_ result:[String:Any],_ input:[String:Any])throws->Bool{
        guard let invite=result["invitation"] as? [String:Any],invite["kind"] as? String=="guest",invite["accountId"] as? String==input["accountId"] as? String,invite["expiresAt"] as? Int==input["expiresAt"] as? Int,let id=invite["id"] as? String,Self.matches(id,Self.uuid),let guest=invite["guest"] as? [String:Any],guest["expiresAt"] as? Int==input["accessExpiresAt"] as? Int,let actual=guest["resources"] as? [[String:Any]],let selected=input["resources"] as? [[String:Any]],actual.count==selected.count else{return false}
        for row in selected{let matches=actual.filter{$0["scope"] as? String==row["scope"] as? String&&$0["resourceId"] as? String==row["resourceId"] as? String&&$0["projectId"] as? String==row["projectId"] as? String};guard matches.count==1,let left=matches[0]["access"],let right=row["access"] else{return false};let lhs=try JSONSerialization.data(withJSONObject:Self.access(left),options:.sortedKeys),rhs=try JSONSerialization.data(withJSONObject:Self.access(right),options:.sortedKeys);if lhs != rhs{return false}}
        return true
    }
}
