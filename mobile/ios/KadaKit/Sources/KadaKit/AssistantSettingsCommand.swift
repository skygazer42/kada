import Foundation
import CoreFoundation

// Fixed OpenMaus settings fields on the original paired Kada assistant operation protocol.
// Sources and adaptation: third_party/OpenMausBot/NATIVE-ASSISTANT-IOS-SOURCES.json.
public struct AssistantSettingsCommand:Codable,Sendable,Equatable{
    public let computerId:String;public let accountId:String;public let deviceId:String;public let pairingId:String
    public let projectId:String;public let kind:String;public let roleId:String?;public let requestId:String;public let payload:Data;public let version:Int
    public init(host:PortalHost,pairingId:String,projectId:String,kind:String,roleId:String?,requestId:String,body:[String:Any])throws{
        computerId=host.id;accountId=host.accountId;deviceId=host.deviceId;self.pairingId=pairingId;self.projectId=projectId;self.kind=kind;self.roleId=roleId;self.requestId=requestId;version=1
        payload=try JSONSerialization.data(withJSONObject:body,options:[.sortedKeys,.withoutEscapingSlashes]);try validate()
    }
    public func body()throws->[String:Any]{guard let value=try JSONSerialization.jsonObject(with:payload) as? [String:Any] else{throw PortalError("原助手设置请求不可读。")};return value}
    private func matches(_ value:String,_ pattern:String)->Bool{value.range(of:"^(?:"+pattern+")$",options:.regularExpression) != nil}
    private func integer(_ raw:Any?)->Int?{guard let value=raw as? NSNumber,CFGetTypeID(value) != CFBooleanGetTypeID(),value.doubleValue.isFinite,value.doubleValue.rounded()==value.doubleValue,value.doubleValue>=1,value.doubleValue<=9_007_199_254_740_991 else{return nil};return value.intValue}
    public func validate()throws{
        let value=try body(),allowed:Set<String>=["requestId","revision","name","description","instructions","model","tools","memoryScope","skills","browserProfile","thinkingLevel","appearance"]
        guard version==1,matches(pairingId,"[a-f0-9]{64}"),matches(projectId,"[a-f0-9]{64}"),matches(requestId,"[A-Za-z0-9_-]{1,100}"),payload.count<=256*1024,value["requestId"] as? String==requestId,Set(value.keys).isSubset(of:allowed),["create","update"].contains(kind) else{throw PortalError("原助手请求身份或字段不可用。")}
        if kind=="create"{guard roleId==nil,value["revision"]==nil,["name","instructions","tools"].allSatisfy({value[$0] != nil}) else{throw PortalError("新助手需名称、完整指令和明确工具范围。")}}
        else{guard let roleId,matches(roleId,"[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}"),integer(value["revision"]) != nil,value.count>2 else{throw PortalError("原助手 ID、修订或改动字段不可用。")}}
        for (key,maximum,blank) in [("name",80,false),("description",1000,true),("instructions",16000,false)]{if let raw=value[key]{guard let text=raw as? String,text.utf16.count<=maximum,!text.contains("\0"),blank || !text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else{throw PortalError("助手名称、说明或完整指令超出范围。")}}}
        if let raw=value["tools"]{guard let tools=raw as? [String],tools.count<=128,Set(tools).count==tools.count,tools.allSatisfy({matches($0,"[A-Za-z_][A-Za-z0-9_.:-]{0,255}")}) else{throw PortalError("明确选择原工具名称，不使用通配符。")}}
        if let raw=value["model"],!(raw is NSNull){guard let model=raw as? [String:String],Set(model.keys)==["provider","modelId"],let provider=model["provider"],!provider.isEmpty,provider.utf16.count<=128,let id=model["modelId"],!id.isEmpty,id.utf16.count<=256 else{throw PortalError("选择当前目录的原模型。")}}
        if let raw=value["memoryScope"]{guard let scope=raw as? String,["shared","isolated"].contains(scope) else{throw PortalError("选择共享项目或此助手私有记忆。")}}
        if let raw=value["browserProfile"],!(raw is NSNull){guard let profile=raw as? String,matches(profile,"[a-z][a-z0-9_-]{0,39}") else{throw PortalError("选择原浏览器配置。")}}
        if let raw=value["thinkingLevel"],!(raw is NSNull){guard let level=raw as? String,["off","minimal","low","medium","high","xhigh","max"].contains(level) else{throw PortalError("选择原 Pi 支持的推理级别。")}}
        if let raw=value["skills"],!(raw is NSNull){guard let skills=raw as? [[String:String]],skills.count<=16,Set(skills.compactMap{$0["name"]}).count==skills.count,skills.allSatisfy({Set($0.keys)==["name","version"]&&matches($0["name"] ?? "","[a-z0-9]+(?:-[a-z0-9]+)*")&&($0["name"]?.utf16.count ?? 65)<=64&&matches($0["version"] ?? "","[a-f0-9]{64}")}) else{throw PortalError("选择最多 16 个原 Skill 名称和完整版本。")}}
        if let appearance=value["appearance"]{try AssistantAppearance.validate(appearance)}
    }
    public var method:String{kind=="create" ? "POST":"PATCH"}
    public func path()throws->String{try validate();return "/remote/api/assistant-projects/\(projectId)/roles"+(roleId.map{"/"+$0} ?? "")}
    public var receiptPath:String{"/remote/api/assistant-projects/\(projectId)/receipts"}
    public func query()throws->[String:Any]{try validate();var result:[String:Any]=["kind":kind,"requestId":requestId,"body":try body()];if let roleId{result["roleId"]=roleId};return result}
    public func belongs(host:PortalHost,session:[String:Any])->Bool{host.id==computerId&&host.accountId==accountId&&host.deviceId==deviceId&&session["accountId"] as? String==accountId&&session["deviceId"] as? String==deviceId&&session["pairingId"] as? String==pairingId}
    public func matchesReceipt(_ raw:Any)->Bool{guard let value=raw as? [String:Any] else{return false};return value["projectId"] as? String==projectId&&value["kind"] as? String==kind&&value["requestId"] as? String==requestId&&(kind=="create" ? value["roleId"]==nil:value["roleId"] as? String==roleId)}
    private func result(_ raw:Any)throws->Bool{guard let value=raw as? [String:Any],let id=value["id"] as? String,matches(id,"[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}"),let revision=integer(value["revision"]) else{return false};if kind=="create"{return revision>0};let expected=integer(try body()["revision"]) ?? -2;return id==roleId&&(revision==expected||revision==expected+1)}
    public func accepts(_ raw:Any)throws->Bool{guard let value=raw as? [String:Any],value["projectId"] as? String==projectId,value["kind"] as? String==kind,value["requestId"] as? String==requestId else{return false};return try result(value)}
    public func acceptsReceipt(_ raw:Any)throws->Bool{guard matchesReceipt(raw),let envelope=raw as? [String:Any],let value=envelope["result"] as? [String:Any],value["recorded"] as? Bool==true else{return false};return try result(value)}
}
