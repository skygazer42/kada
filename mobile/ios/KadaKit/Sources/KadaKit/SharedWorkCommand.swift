import Foundation

// Fixed original shared-work protocol; no new executor. Source: third_party/Rakazo/SHARED-WORK-SOURCES.json.
public struct SharedWorkCommand:Codable,Sendable,Equatable {
    public let computerId:String;public let accountId:String;public let deviceId:String;public let pairingId:String
    public let kind:String;public let resourceId:String;public let requestId:String;public let title:String;public let payload:Data;public let runId:String?;public let version:Int
    public init(host:PortalHost,pairingId:String,kind:String,resourceId:String,requestId:String,title:String,body:[String:Any],runId:String?=nil) throws {
        computerId=host.id;accountId=host.accountId;deviceId=host.deviceId;self.pairingId=pairingId;self.kind=kind;self.resourceId=resourceId;self.requestId=requestId;self.title=title;self.runId=runId;version=1
        payload=try JSONSerialization.data(withJSONObject:body,options:[.sortedKeys,.withoutEscapingSlashes]);try validate()
    }
    public func body()throws->[String:Any]{guard let value=try JSONSerialization.jsonObject(with:payload) as? [String:Any] else{throw PortalError("原共享请求内容不可用。")};return value}
    private func matches(_ value:String,_ pattern:String)->Bool{value.range(of:"^(?:"+pattern+")$",options:.regularExpression) != nil}
    public func validate()throws {
        let value=try body(),uuid="[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}",hash="[a-f0-9]{64}"
        guard version==1,matches(pairingId,hash),matches(resourceId,kind=="item-create" ? hash:uuid),matches(requestId,"[A-Za-z0-9_-]{1,100}"),title.utf16.count<=300,payload.count<=192*1024,["item-create","item-run","run-confirm","room-message","item-edit","run-answer","child-answer","run-control"].contains(kind) else{throw PortalError("原共享请求身份不可用。")}
        if kind.hasPrefix("run-")||kind=="child-answer"{guard let runId,matches(runId,uuid) else{throw PortalError("原执行身份不可用。")}}else{guard runId==nil else{throw PortalError("原共享目标不匹配。")}}
        if kind != "run-control"{guard value["requestId"] as? String==requestId else{throw PortalError("原请求编号不匹配。")}}
        func keys(_ expected:Set<String>)throws{guard Set(value.keys)==expected else{throw PortalError("原共享请求字段不可用。")}}
        func literal(_ name:String,_ maximum:Int)throws{guard let text=value[name] as? String,!text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,text.utf16.count<=maximum,!text.contains("\0") else{throw PortalError("原消息或答复超出范围。")}}
        switch kind {
        case "item-run":try keys(["revision","requestId"]);guard TeamSettingsCommand.positive(value["revision"]) != nil else{throw PortalError("选择原工作项修订。")}
        case "run-confirm":try keys(["revision","digest","requestId"]);guard TeamSettingsCommand.positive(value["revision"]) != nil,matches(value["digest"] as? String ?? "",hash) else{throw PortalError("核对原计划修订和摘要。")}
        case "item-create":let required:Set<String>=["title","objective","status","priority","dueDate","dueAt","timeZone","requestId"];guard required.isSubset(of:Set(value.keys)),Set(value.keys).isSubset(of:required.union(["assignee"])) else{throw PortalError("原工作项创建字段不可用。")};try literal("title",120);try literal("objective",32000);try literal("timeZone",128);guard let status=value["status"] as? String,["open","parked","done"].contains(status),let priority=value["priority"] as? String,["low","normal","high","urgent"].contains(priority),["dueDate","dueAt"].allSatisfy({value[$0] is String||value[$0] is NSNull}) else{throw PortalError("原工作项规划字段不可用。")}
        case "room-message":try keys(["memberId","roomRevision","message","requestId"]);guard let member=value["memberId"] as? String,matches(member,uuid),(value["roomRevision"] as? Int ?? 0)>0 else{throw PortalError("原团队成员或修订不可用。")};try literal("message",8000)
        case "item-edit":guard Set(value.keys).isSubset(of:["revision","requestId","title","objective","status","priority","dueDate","dueAt","timeZone","assignee","archived"]),(value["revision"] as? Int ?? 0)>0,value.count>2,value["archived"]==nil||value["archived"] is Bool else{throw PortalError("原工作项字段不可用。")}
        case "run-answer":try keys(["answer","version","requestId"]);guard let version=value["version"] as? String,matches(version,hash) else{throw PortalError("原问题版本不可用。")};try literal("answer",32000)
        case "child-answer":try keys(["answer","childId","questionId","requestId"]);guard(value["childId"] as? Int ?? 0)>0,let question=value["questionId"] as? String,matches(question,"[0-9]{1,20}") else{throw PortalError("原子任务问题不可用。")};try literal("answer",4000)
        default:try keys(["action","version"]);guard let action=value["action"] as? String,["pause","continue","cancel"].contains(action),let version=value["version"] as? String,matches(version,hash) else{throw PortalError("原执行控制不可用。")}
        }
        if let raw=value["assignee"],!(raw is NSNull){guard let ref=raw as? [String:Any],Set(ref.keys)==["id","revision"],let id=ref["id"] as? String,TeamSettingsCommand.uuid(id),TeamSettingsCommand.positive(ref["revision"]) != nil else{throw PortalError("原分派助手身份或修订不可用。")}}
    }
    public func path()throws->String{try validate();if kind=="item-create"{return "/remote/api/work-projects/\(resourceId)/items"};if kind=="item-run"{return "/remote/api/work-items/\(resourceId)/runs"};if kind=="room-message"{return "/remote/api/shared-rooms/\(resourceId)/messages"};if kind=="item-edit"{return "/remote/api/work-items/\(resourceId)"};return "/remote/api/work-items/\(resourceId)/runs/\(runId!)/"+(kind=="run-confirm" ? "confirm":kind=="run-answer" ? "answers":kind=="child-answer" ? "child-answers":"control")}
    public var method:String{kind=="item-edit" ? "PATCH":"POST"}
    public func query()throws->[String:Any]{try validate();let input=try body();var value:[String:Any]=["kind":kind,"resourceId":resourceId,"requestId":requestId];if let runId{value["runId"]=runId};if kind=="item-run"||kind=="run-confirm"{value["revision"]=input["revision"]};if kind=="run-confirm"{value["digest"]=input["digest"]};if kind=="child-answer"{value["childId"]=input["childId"];value["questionId"]=input["questionId"]};return value}
    public func belongs(host:PortalHost,session:[String:Any])->Bool{host.id==computerId&&host.accountId==accountId&&host.deviceId==deviceId&&session["accountId"] as? String==accountId&&session["deviceId"] as? String==deviceId&&session["pairingId"] as? String==pairingId}
    private func editRevision(_ value:[String:Any])throws->Bool{let expected=try body()["revision"] as? Int ?? -1,actual=value["revision"] as? Int ?? -3;return value["id"] as? String==resourceId&&(actual==expected||actual==expected+1)}
    public func accepts(_ raw:Any)throws->Bool{
        guard let value=raw as? [String:Any] else{return false};let input=try body()
        switch kind{
        case "item-run":return value["workItemId"] as? String==resourceId&&value["requestId"] as? String==requestId&&launchResult(value,input)
        case "run-confirm":return value["workItemId"] as? String==resourceId&&value["taskId"] as? String==runId&&value["requestId"] as? String==requestId&&confirmationResult(value,input)
        case "item-create":return value["projectId"] as? String==resourceId&&value["requestId"] as? String==requestId&&(value["id"] as? String).map(TeamSettingsCommand.uuid)==true&&TeamSettingsCommand.positive(value["revision"])==1
        case "room-message":return value["roomId"] as? String==resourceId&&value["requestId"] as? String==requestId&&value["memberId"] as? String==input["memberId"] as? String&&(value["messageEntryId"] as? Int ?? 0)>0
        case "item-edit":let accepted=try editRevision(value);return value["requestId"] as? String==requestId && accepted
        default:guard value["taskId"] as? String==runId,value["workItemId"] as? String==resourceId else{return false};if kind=="run-control"{return value["updated"] as? Bool==true};return value["requestId"] as? String==requestId&&(kind != "child-answer"||value["childId"] as? Int==input["childId"] as? Int&&value["questionId"] as? String==input["questionId"] as? String)
        }
    }
    public func acceptsReceipt(_ raw:Any)throws->Bool{
        guard matchesReceipt(raw),let reply=raw as? [String:Any],let value=reply["result"] as? [String:Any] else{return false};let input=try body()
        if kind=="run-control"{return false};if kind=="item-edit"{return try editRevision(value)};guard value["recorded"] as? Bool==true else{return false}
        if kind=="item-create"{return (value["id"] as? String).map(TeamSettingsCommand.uuid)==true&&TeamSettingsCommand.positive(value["revision"])==1}
        if kind=="item-run"{return launchResult(value,input)}
        if kind=="run-confirm"{return confirmationResult(value,input)}
        if kind=="room-message"{return value["memberId"] as? String==input["memberId"] as? String&&(value["messageEntryId"] as? Int ?? 0)>0}
        return kind != "child-answer"||value["childId"] as? Int==input["childId"] as? Int&&value["questionId"] as? String==input["questionId"] as? String
    }
    public func matchesReceipt(_ raw:Any)->Bool{guard let reply=raw as? [String:Any] else{return false};return reply["kind"] as? String==kind&&reply["resourceId"] as? String==resourceId&&reply["requestId"] as? String==requestId&&(runId==nil||reply["runId"] as? String==runId)}
    private func launchResult(_ value:[String:Any],_ input:[String:Any])->Bool{(value["taskId"] as? String).map(TeamSettingsCommand.uuid)==true&&TeamSettingsCommand.positive(value["revision"])==TeamSettingsCommand.positive(input["revision"])&&value["preparing"] as? Bool==true}
    private func confirmationResult(_ value:[String:Any],_ input:[String:Any])->Bool{value["confirmed"] as? Bool==true&&TeamSettingsCommand.positive(value["revision"])==TeamSettingsCommand.positive(input["revision"])&&value["digest"] as? String==input["digest"] as? String}
}
