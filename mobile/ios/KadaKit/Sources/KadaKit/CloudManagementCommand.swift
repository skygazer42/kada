import Foundation
import CoreFoundation

// Original Boat lifecycle/work receipts adapted to Codync's native immutable command pattern.
// Source/license: third_party/OpenMausBot/NATIVE-CLOUD-MANAGEMENT-SOURCES.json.
public struct CloudManagementCommand:Codable,Sendable,Equatable{
    public let computerId:String
    public let accountId:String
    public let deviceId:String
    public let pairingId:String
    public let scopeId:String
    public let kind:String
    public let requestId:String
    public let payload:Data
    public let preview:Data
    public let version:Int
    public private(set) var action:String?
    public init(host:PortalHost,pairingId:String,scopeId:String,requestId:String,body:[String:Any],preview:[String:Any],action:String?=nil)throws{
        computerId=host.id;accountId=host.accountId;deviceId=host.deviceId;self.pairingId=pairingId;self.scopeId=scopeId;self.requestId=requestId
        kind=(body["input"] as? [String:Any])?["kind"] as? String ?? "";version=1;self.action=action
        payload=try JSONSerialization.data(withJSONObject:body,options:[.sortedKeys,.withoutEscapingSlashes]);self.preview=try JSONSerialization.data(withJSONObject:preview,options:[.sortedKeys,.withoutEscapingSlashes]);try validate()
    }
    private func matches(_ value:String,_ pattern:String)->Bool{value.range(of:"^(?:"+pattern+")$",options:.regularExpression) != nil}
    private func integer(_ value:Any?,minimum:Double,maximum:Double)->Bool{guard let value=value as? NSNumber,CFGetTypeID(value) != CFBooleanGetTypeID() else{return false};return value.doubleValue>=minimum&&value.doubleValue<=maximum&&value.doubleValue.rounded()==value.doubleValue}
    public func body()throws->[String:Any]{guard let value=try JSONSerialization.jsonObject(with:payload) as? [String:Any] else{throw PortalError("原云电脑管理命令不可读。")};return value}
    public func snapshot()throws->[String:Any]{guard let value=try JSONSerialization.jsonObject(with:preview) as? [String:Any] else{throw PortalError("原云电脑管理预览不可读。")};return value}
    public func validate()throws{
        let value=try body();guard version==1,!computerId.isEmpty,!accountId.isEmpty,!deviceId.isEmpty,matches(pairingId,"[a-f0-9]{64}"),matches(scopeId,"[a-f0-9]{64}"),matches(requestId,"[A-Za-z0-9_-]{1,100}"),payload.count<=16384,Set(value.keys)==["requestId","revision","previewDigest","input"],value["requestId"] as? String==requestId,integer(value["revision"],minimum:1,maximum:9_007_199_254_740_991),let digest=value["previewDigest"] as? String,matches(digest,"[a-f0-9]{64}"),let input=value["input"] as? [String:Any],input["kind"] as? String==kind else{throw PortalError("原云电脑管理命令身份或预览不匹配。")}
        let original=try snapshot();guard preview.count<=32768,original["scopeId"] as? String==scopeId,original["kind"] as? String==kind,original["previewDigest"] as? String==digest,let originalRevision=original["revision"] as? NSNumber,let revision=value["revision"] as? NSNumber,originalRevision==revision,let originalInput=original["input"] as? [String:Any],try JSONSerialization.data(withJSONObject:originalInput,options:[.sortedKeys,.withoutEscapingSlashes])==JSONSerialization.data(withJSONObject:input,options:[.sortedKeys,.withoutEscapingSlashes]) else{throw PortalError("原预览与保存的管理命令不一致。")}
        guard (isRecovery ? ["apply","resume","stop"]:["apply"]).contains(action ?? "apply") else{throw PortalError("原命令不允许此恢复动作。")}
        var allowed:Set<String>=["kind"]
        switch kind{
        case "create":allowed.insert("ttlSeconds");if let ttl=input["ttlSeconds"],!integer(ttl,minimum:300,maximum:28800){throw PortalError("新云电脑运行时限必须为 300–28800 秒。")}
        case "start","stop","delete":break
        case "exec":allowed.formUnion(["command","background"]);guard let command=input["command"] as? String,!command.isEmpty,command.utf16.count<=4000,let background=input["background"] as? NSNumber,CFGetTypeID(background)==CFBooleanGetTypeID(),background.boolValue else{throw PortalError("命令必须保留原文本并明确后台执行。")}
        case "copy_to_computer":allowed.formUnion(["from","path"]);guard let from=input["from"] as? String,!from.isEmpty,from.utf16.count<=1000,let path=input["path"] as? String,!path.isEmpty,path.utf16.count<=4096 else{throw PortalError("填写原项目文件与准确云端文件路径。")}
        case "copy_from_computer":allowed.formUnion(["path","to"]);guard let path=input["path"] as? String,!path.isEmpty,path.utf16.count<=4096,let to=input["to"] as? String,!to.isEmpty,to.utf16.count<=1000 else{throw PortalError("填写准确云端文件与原项目目标路径。")}
        case "phone_upload":allowed.formUnion(["path","name","bytes","sha256"]);guard let path=input["path"] as? String,!path.isEmpty,path.utf16.count<=4096,let name=input["name"] as? String,Self.safeFileName(name),integer(input["bytes"],minimum:0,maximum:2147483648),let digest=input["sha256"] as? String,matches(digest,"[a-f0-9]{64}") else{throw PortalError("选择最多 2 GiB 的原手机文件，保留文件名、大小与摘要。")}
        case "phone_download":allowed.formUnion(["path","name"]);guard let path=input["path"] as? String,!path.isEmpty,path.utf16.count<=4096,let name=input["name"] as? String,Self.safeFileName(name) else{throw PortalError("填写准确云端文件与手机保存文件名。")}
        case "rebind":allowed.insert("machineId");guard let id=input["machineId"] as? String,matches(id,"(?:bx_[23456789abcdefghjkmnpqrstuvwxyz]{8}|[a-z0-9][a-z0-9-]{0,62})") else{throw PortalError("选择准确原绑定电脑。")}
        case "adopt-create":allowed.formUnion(["operationId","machineId","confirmUnproven"]);guard let id=input["machineId"] as? String,matches(id,"(?:bx_[23456789abcdefghjkmnpqrstuvwxyz]{8}|[a-z0-9][a-z0-9-]{0,62})"),let operation=input["operationId"] as? String,matches(operation,"[a-f0-9]{64}") else{throw PortalError("选择原创建请求与准确既有电脑。")};if let confirm=input["confirmUnproven"]{guard let flag=confirm as? NSNumber,CFGetTypeID(flag)==CFBooleanGetTypeID(),flag.boolValue else{throw PortalError("未证明的认领需要明确确认。")}}
        case "reconcile":allowed.insert("operationId");guard let operation=input["operationId"] as? String,matches(operation,"[a-f0-9]{64}") else{throw PortalError("选择同一原启停或删除请求。")}
        case "release-local":allowed.formUnion(["operationId","machineId","acknowledgeUnconfirmed","reason"]);guard let reason=input["reason"] as? String,!reason.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,reason.utf16.count<=1000,let flag=input["acknowledgeUnconfirmed"] as? NSNumber,CFGetTypeID(flag)==CFBooleanGetTypeID(),flag.boolValue,input["operationId"] != nil||input["machineId"] != nil else{throw PortalError("明确确认本机解除的未知影响并填写原因。")};if let operation=input["operationId"]{guard let id=operation as? String,matches(id,"[a-f0-9]{64}") else{throw PortalError("原操作身份不可用。")}};if let machine=input["machineId"]{guard let id=machine as? String,matches(id,"(?:bx_[23456789abcdefghjkmnpqrstuvwxyz]{8}|[a-z0-9][a-z0-9-]{0,62})") else{throw PortalError("原电脑身份不可用。")}}
        default:throw PortalError("此原管理命令不可用。")
        }
        guard Set(input.keys).isSubset(of:allowed) else{throw PortalError("原管理命令不能增加账号、地址或权限字段。")}
    }
    public var isRecovery:Bool{["rebind","adopt-create","reconcile","release-local"].contains(kind)}
    public var path:String{"/remote/api/cloud-management/"+scopeId+"/"+(isRecovery ? "recovery/"+(action ?? "apply"):"apply")}
    public var receiptPath:String{"/remote/api/cloud-management/"+scopeId+"/"+(isRecovery ? "recovery/receipts":"receipts")}
    public func recoveryAction(_ value:String)throws->Self{guard isRecovery else{throw PortalError("只续办原恢复命令。")};var result=self;result.action=value;try result.validate();return result}
    public func resolvedByRecovery(_ result:[String:Any])->Bool{guard ["create","start","stop","delete"].contains(kind),let flag=result["resolvedByRecovery"] as? NSNumber,CFGetTypeID(flag)==CFBooleanGetTypeID(),flag.boolValue,let id=result["recoveryId"] as? String,matches(id,"[a-f0-9]{64}"),let disposition=result["recoveryDisposition"] as? String else{return false};return ["bound-existing","observed-complete","cancelled-before-send","released-unknown"].contains(disposition)}
    public func phoneContentPath(_ id:String)throws->String{guard kind=="phone_upload",matches(id,"[a-f0-9]{64}") else{throw PortalError("选择同一原上传记录。")};return "/remote/api/cloud-management/"+scopeId+"/phone-uploads/"+id+"/content"}
    public func phoneCancelPath(_ id:String)throws->String{guard kind=="phone_upload",matches(id,"[a-f0-9]{64}") else{throw PortalError("选择同一原上传等待。")};return "/remote/api/cloud-management/"+scopeId+"/phone-uploads/"+id+"/cancel"}
    public func phoneUploadPartPath(_ id:String,offset:Int64)throws->String{guard kind=="phone_upload",matches(id,"[a-f0-9]{64}"),(0...2147483648).contains(offset),offset%1048576==0 else{throw PortalError("选择同一原上传的准确分段位置。")};return "/remote/api/cloud-management/"+scopeId+"/phone-uploads/"+id+"/parts/"+String(offset)}
    public func phoneCommitPath(_ id:String)throws->String{guard kind=="phone_upload",matches(id,"[a-f0-9]{64}") else{throw PortalError("选择同一原上传提交。")};return "/remote/api/cloud-management/"+scopeId+"/phone-uploads/"+id+"/commit"}
    public func phoneDownloadPartPath(_ id:String,offset:Int64)throws->String{guard kind=="phone_download",matches(id,"[a-f0-9]{64}"),(0...2147483648).contains(offset),offset%1048576==0 else{throw PortalError("选择同一原下载的准确分段位置。")};return "/remote/api/cloud-management/"+scopeId+"/phone-files/"+id+"/parts/"+String(offset)}
    public func phoneFilePath(_ id:String)throws->String{guard kind=="phone_download",matches(id,"[a-f0-9]{64}") else{throw PortalError("选择同一原下载快照。")};return "/remote/api/cloud-management/"+scopeId+"/phone-files/"+id}
    public static func safeFileName(_ name:String)->Bool{
        let forbidden=CharacterSet(charactersIn:"<>:\"/\\|?*")
        return !name.isEmpty && name==name.trimmingCharacters(in:.whitespacesAndNewlines) && !name.hasSuffix(".") && name.utf16.count<=240 && name != "." && name != ".." && !name.unicodeScalars.contains{$0.value<32||$0.value==127||forbidden.contains($0)}
    }
    public func phoneFile(_ result:[String:Any])throws->[String:Any]{
        guard kind=="phone_download",result["status"] as? String=="complete",let file=result["file"] as? [String:Any],let name=file["name"] as? String,Self.safeFileName(name),let input=try body()["input"] as? [String:Any],name==input["name"] as? String,integer(file["bytes"],minimum:0,maximum:2147483648),let digest=file["sha256"] as? String,matches(digest,"[a-f0-9]{64}") else{throw PortalError("原手机下载快照不可读。")};return file
    }
    public func belongs(host:PortalHost,session:[String:Any])->Bool{host.id==computerId&&host.accountId==accountId&&host.deviceId==deviceId&&session["accountId"] as? String==accountId&&session["deviceId"] as? String==deviceId&&session["pairingId"] as? String==pairingId}
    public func accepts(_ value:[String:Any],allowMissing:Bool=false)->Bool{
        guard value["scopeId"] as? String==scopeId,value["kind"] as? String==kind,value["requestId"] as? String==requestId else{return false}
        if value["result"] is NSNull{return allowMissing}
        guard let result=value["result"] as? [String:Any],let id=result["id"] as? String,matches(id,"[a-f0-9]{64}"),let status=result["status"] as? String else{return false}
        if kind=="exec"{return ["running","finished","unknown","lost","refused"].contains(status)}
        if isRecovery{return ["pending","unknown","complete","refused","cancelled"].contains(status)}
        if kind=="phone_upload"{return ["awaiting_content","complete","unknown","refused","lost"].contains(status)}
        if kind=="phone_download"{return ["complete","unknown","refused","lost"].contains(status)}
        if kind.hasPrefix("copy_"){return ["complete","unknown","refused"].contains(status)}
        return ["pending","unknown","complete","refused"].contains(status)
    }
}
