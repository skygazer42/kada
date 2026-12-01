import Foundation

// Fixed OpenMaus project model/MCP selection on original paired Kada settings operations.
// Source/license: third_party/OpenMausBot/NATIVE-PROJECT-SETTINGS-SOURCES.json.
public struct ProjectSettingsCommand:Codable,Sendable,Equatable{
    public let computerId:String;public let accountId:String;public let deviceId:String;public let pairingId:String;public let projectId:String;public let kind:String;public let requestId:String;public let payload:Data;public let version:Int
    public init(host:PortalHost,pairingId:String,projectId:String,kind:String,requestId:String,body:[String:Any])throws{
        computerId=host.id;accountId=host.accountId;deviceId=host.deviceId;self.pairingId=pairingId;self.projectId=projectId;self.kind=kind;self.requestId=requestId;version=1;payload=try JSONSerialization.data(withJSONObject:body,options:[.sortedKeys,.withoutEscapingSlashes]);try validate()
    }
    public static func hash(_ value:String)->Bool{value.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil}
    public func body()throws->[String:Any]{guard let value=try JSONSerialization.jsonObject(with:payload) as? [String:Any] else{throw PortalError("原项目设置命令不可读。")};return value}
    public func validate()throws{
        let value=try body(),field=kind=="model" ? "model":"tools"
        guard version==1,!computerId.isEmpty,!accountId.isEmpty,!deviceId.isEmpty,Self.hash(pairingId),Self.hash(projectId),requestId.range(of:"^[A-Za-z0-9_-]{1,100}$",options:.regularExpression) != nil,["model","mcp-tools"].contains(kind),payload.count<=131072,Set(value.keys)==["requestId","version",field],value["requestId"] as? String==requestId,let baseline=value["version"] as? String,Self.hash(baseline),let selection=value[field] else{throw PortalError("原项目设置身份或字段不可用。")}
        if selection is NSNull{return}
        if kind=="model"{guard let model=selection as? [String:String],Set(model.keys)==["provider","modelId"],let provider=model["provider"],!provider.isEmpty,provider.utf16.count<=128,let id=model["modelId"],!id.isEmpty,id.utf16.count<=256 else{throw PortalError("选择原模型目录项或明确继承默认值。")}}
        else{
            guard let tools=selection as? [[String:String]],tools.count<=512 else{throw PortalError("选择最多 512 个不同的原 MCP 工具。")}
            var seen=Set<String>()
            for tool in tools{
                guard Set(tool.keys)==["id","tool"],let id=tool["id"],id.range(of:"^[a-z0-9][a-z0-9-]{0,31}$",options:.regularExpression) != nil,let name=tool["tool"],!name.isEmpty,name.utf16.count<=256,!name.unicodeScalars.contains(where:{CharacterSet.controlCharacters.contains($0)}),seen.insert(id+"\0"+name).inserted else{throw PortalError("每项需要不同的原连接和准确工具名称。")}
            }
        }
    }
    public func path()throws->String{try validate();return "/remote/api/settings-projects/\(projectId)/\(kind)"}
    public var receiptPath:String{"/remote/api/settings-projects/\(projectId)/receipts"}
    public func query()throws->[String:Any]{try validate();return ["kind":kind,"requestId":requestId,"body":try body()]}
    public func belongs(host:PortalHost,session:[String:Any])->Bool{computerId==host.id&&accountId==host.accountId&&deviceId==host.deviceId&&session["accountId"] as? String==accountId&&session["deviceId"] as? String==deviceId&&session["pairingId"] as? String==pairingId}
    public func matchesReceipt(_ raw:Any)->Bool{guard let value=raw as? [String:Any] else{return false};return value["projectId"] as? String==projectId&&value["kind"] as? String==kind&&value["requestId"] as? String==requestId}
    public func accepts(_ raw:Any)->Bool{guard matchesReceipt(raw),let value=raw as? [String:Any],let version=value["version"] as? String else{return false};return Self.hash(version)}
    public func acceptsReceipt(_ raw:Any)->Bool{guard matchesReceipt(raw),let envelope=raw as? [String:Any],let value=envelope["result"] as? [String:Any],value["recorded"] as? Bool==true,let version=value["version"] as? String else{return false};return Self.hash(version)}
}
