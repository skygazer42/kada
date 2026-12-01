import Foundation
import CoreFoundation

// Rakazo GroupPanel member selection adapted to original Kada paired team revisions/receipts.
// Fixed sources/license: third_party/Rakazo/NATIVE-TEAM-IOS-SOURCES.json.
public struct TeamSettingsMember:Codable,Sendable,Equatable,Identifiable{
    public let id:String
    public let revision:Int
    public init(id:String,revision:Int){self.id=id;self.revision=revision}
}

public struct TeamSettingsCommand:Codable,Sendable,Equatable{
    public let computerId:String;public let accountId:String;public let deviceId:String;public let pairingId:String
    public let projectId:String;public let kind:String;public let teamId:String?;public let requestId:String;public let payload:Data;public let version:Int
    public init(host:PortalHost,pairingId:String,projectId:String,kind:String,teamId:String?,requestId:String,body:[String:Any])throws{
        computerId=host.id;accountId=host.accountId;deviceId=host.deviceId;self.pairingId=pairingId;self.projectId=projectId;self.kind=kind;self.teamId=teamId;self.requestId=requestId;version=1
        payload=try JSONSerialization.data(withJSONObject:body,options:[.sortedKeys,.withoutEscapingSlashes]);try validate()
    }
    public static func uuid(_ value:String)->Bool{value.range(of:"^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$",options:.regularExpression) != nil}
    public static func positive(_ raw:Any?)->Int?{guard let n=raw as? NSNumber,CFGetTypeID(n) != CFBooleanGetTypeID(),n.doubleValue.isFinite,n.doubleValue.rounded()==n.doubleValue,n.doubleValue>0,n.doubleValue<=9_007_199_254_740_991 else{return nil};return n.intValue}
    public static func members(_ raw:Any?)throws->[TeamSettingsMember]{
        guard let rows=raw as? [[String:Any]],(2...8).contains(rows.count) else{throw PortalError("选择 2–8 位准确修订的原项目助手。")}
        let refs=try rows.map{row->TeamSettingsMember in guard Set(row.keys)==["id","revision"],let id=row["id"] as? String,uuid(id),let revision=positive(row["revision"]) else{throw PortalError("原团队成员身份或修订不可用。")};return TeamSettingsMember(id:id,revision:revision)}
        guard Set(refs.map(\.id)).count==refs.count else{throw PortalError("每个原助手只能选择一次。")};return refs
    }
    public func body()throws->[String:Any]{guard let value=try JSONSerialization.jsonObject(with:payload) as? [String:Any] else{throw PortalError("原团队设置命令不可读。")};return value}
    public func validate()throws{
        let value=try body(),allowed:Set<String>=kind=="create" ? ["requestId","title","members"]:["requestId","revision","title","members"]
        guard version==1,!computerId.isEmpty,!accountId.isEmpty,!deviceId.isEmpty,pairingId.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil,projectId.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil,requestId.range(of:"^[A-Za-z0-9_-]{1,100}$",options:.regularExpression) != nil,["create","update"].contains(kind),payload.count<=32768,Set(value.keys)==allowed,value["requestId"] as? String==requestId else{throw PortalError("原团队请求身份或字段不可用。")}
        guard let title=value["title"] as? String,!title.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,title==title.trimmingCharacters(in:.whitespacesAndNewlines),title.utf16.count<=80,!title.unicodeScalars.contains(where:{CharacterSet.controlCharacters.contains($0)||$0.value==0x2028||$0.value==0x2029}) else{throw PortalError("团队名称为 1–80 字符单行文字。")}
        _=try Self.members(value["members"])
        if kind=="create"{guard teamId==nil else{throw PortalError("新团队不能填入另一团队身份。")}}
        else{guard let teamId,Self.uuid(teamId),Self.positive(value["revision"]) != nil else{throw PortalError("原团队身份和修订不可用。")}}
    }
    public var method:String{kind=="create" ? "POST":"PATCH"}
    public func path()throws->String{try validate();return "/remote/api/team-projects/\(projectId)/teams"+(teamId.map{"/"+$0} ?? "")}
    public var receiptPath:String{"/remote/api/team-projects/\(projectId)/receipts"}
    public func query()throws->[String:Any]{try validate();var value:[String:Any]=["kind":kind,"requestId":requestId,"body":try body()];if let teamId{value["teamId"]=teamId};return value}
    public func belongs(host:PortalHost,session:[String:Any])->Bool{computerId==host.id&&accountId==host.accountId&&deviceId==host.deviceId&&session["accountId"] as? String==accountId&&session["deviceId"] as? String==deviceId&&session["pairingId"] as? String==pairingId}
    public func matchesReceipt(_ raw:Any)->Bool{guard let value=raw as? [String:Any] else{return false};return value["projectId"] as? String==projectId&&value["kind"] as? String==kind&&value["requestId"] as? String==requestId&&(kind=="create" ? value["teamId"]==nil:value["teamId"] as? String==teamId)}
    private func result(_ raw:Any)throws->Bool{guard let value=raw as? [String:Any],let id=value["id"] as? String,Self.uuid(id),let revision=Self.positive(value["revision"]) else{return false};if kind=="create"{return revision==1};let original=Self.positive(try body()["revision"]) ?? -2;return id==teamId&&(revision==original||revision==original+1)}
    public func accepts(_ raw:Any)throws->Bool{
        let original=try body()
        guard let value=raw as? [String:Any],value["projectId"] as? String==projectId,value["kind"] as? String==kind,value["requestId"] as? String==requestId,try result(value),let title=value["title"] as? String,title==original["title"] as? String,let rows=value["members"] as? [[String:Any]] else{return false}
        let actual=rows.map{["id":$0["id"] ?? NSNull(),"revision":$0["revision"] ?? NSNull()]};return try Self.members(actual)==Self.members(original["members"])
    }
    public func acceptsReceipt(_ raw:Any)throws->Bool{guard matchesReceipt(raw),let envelope=raw as? [String:Any],let value=envelope["result"] as? [String:Any],value["recorded"] as? Bool==true else{return false};return try result(value)}
}
