import Foundation
import CryptoKit
import CoreFoundation

// OpenMaus fixed package selection + Rakazo fixed page review, using original Kada paired APIs.
// Sources/licenses: third_party/OpenMausBot/SHARE-SOURCES.json; third_party/Rakazo/SAVED-PAGE-SOURCES.json.
public struct SharedLibraryCommand:Codable,Sendable,Equatable {
    public let computerId:String;public let accountId:String;public let deviceId:String;public let pairingId:String
    public let kind:String;public let resourceId:String;public let requestId:String;public let payload:Data;public let commentId:String?;public let version:Int
    public static let components=["agents","skills","playbooks","rooms","routines","connections","presets"]
    public init(host:PortalHost,pairingId:String,kind:String,resourceId:String,requestId:String,body:[String:Any],commentId:String?=nil)throws{
        computerId=host.id;accountId=host.accountId;deviceId=host.deviceId;self.pairingId=pairingId;self.kind=kind;self.resourceId=resourceId;self.requestId=requestId;self.commentId=commentId;version=1
        payload=try JSONSerialization.data(withJSONObject:body,options:[.sortedKeys,.withoutEscapingSlashes]);try validate()
    }
    public func body()throws->[String:Any]{guard let value=try JSONSerialization.jsonObject(with:payload) as? [String:Any] else{throw PortalError("原目录请求不可读。")};return value}
    private func matches(_ text:String,_ pattern:String)->Bool{text.range(of:"^(?:"+pattern+")$",options:.regularExpression) != nil}
    private func number(_ value:Any?)->Int?{guard let value=value as? NSNumber,CFGetTypeID(value) != CFBooleanGetTypeID(),value.doubleValue.isFinite,value.doubleValue.rounded()==value.doubleValue,value.doubleValue>=0,value.doubleValue<=9_007_199_254_740_991 else{return nil};return value.intValue}
    public func validate()throws{
        let value=try body(),uuid="[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}",hash="[a-f0-9]{64}"
        let merging=kind=="page-data"&&value["mode"] as? String=="merge"
        guard version==1,matches(pairingId,hash),matches(requestId,"[A-Za-z0-9_-]{1,100}"),payload.count<=(merging ? 820000:280000),value["requestId"] as? String==requestId else{throw PortalError("原电脑或请求身份不可用。")}
        func keys(_ expected:Set<String>)throws{guard Set(value.keys)==expected else{throw PortalError("原请求字段不匹配。")}}
        func revision(_ name:String,_ minimum:Int=1)throws{guard let found=number(value[name]),found>=minimum else{throw PortalError("原页面版本不可用。")}}
        switch kind{
        case "template-install":
            try keys(["requestId","digest","selection"]);guard matches(resourceId,"[a-z0-9][a-z0-9-]{0,47}"),commentId==nil,let digest=value["digest"] as? String,matches(digest,hash),let selection=value["selection"] as? [String:[String]],Set(selection.keys)==Set(Self.components),selection.values.contains(where:{!$0.isEmpty}) else{throw PortalError("选择原模板摘要和组件。")}
            for (kind,names) in selection{let maximum=["rooms":30,"routines":50,"connections":50][kind] ?? 32;guard names.count<=maximum,Set(names).count==names.count,names.allSatisfy({matches($0,"[a-z0-9][a-z0-9_-]{0,63}")}) else{throw PortalError("原模板组件超出范围。")}}
        case "template-cancel":try keys(["requestId","revision"]);try revision("revision");guard matches(resourceId,hash),commentId==nil else{throw PortalError("原安装请求不可用。")}
        case "page-comment":
            let fields:Set<String>=["requestId","version","section","body"];guard Set(value.keys)==fields||Set(value.keys)==fields.union(["sectionOccurrence"]),matches(resourceId,uuid),commentId==nil else{throw PortalError("原评论目标不可用。")};try revision("version")
            for (key,limit) in [("section",200),("body",4000)]{guard let text=value[key] as? String,!text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,text.utf16.count<=limit else{throw PortalError("填写原段落和评论。")}}
            if value["sectionOccurrence"] != nil{guard let occurrence=number(value["sectionOccurrence"]),(0...79).contains(occurrence) else{throw PortalError("原同名段落位置不可用。")}}
        case "page-resolve":try keys(["requestId","revision","resolved"]);try revision("revision");guard matches(resourceId,uuid),let commentId,matches(commentId,hash),let resolved=value["resolved"] as? NSNumber,CFGetTypeID(resolved)==CFBooleanGetTypeID() else{throw PortalError("原评论决定不可用。")}
        case "page-data":guard matches(resourceId,uuid),commentId==nil else{throw PortalError("原页面身份不可用。")};if merging{try PageDataMerge.validateCommit(value)}else{try keys(["requestId","revision","version","generation","value"]);try revision("revision",0);try revision("version");guard let generation=value["generation"] as? String,matches(generation,uuid),let json=value["value"],try JSONSerialization.data(withJSONObject:json,options:[.fragmentsAllowed,.withoutEscapingSlashes]).count<=256*1024 else{throw PortalError("原页面数据或代次不可用。")}}
        default:throw PortalError("原目录请求种类不可用。")
        }
    }
    public func path()throws->String{try validate();switch kind{case "template-install":return "/remote/api/shared-templates/\(resourceId)/install-requests";case "template-cancel":return "/remote/api/template-install-requests/\(resourceId)/cancel";case "page-comment":return "/remote/api/shared-pages/\(resourceId)/comments";case "page-resolve":return "/remote/api/shared-pages/\(resourceId)/comments/\(commentId!)";default:return "/remote/api/shared-pages/\(resourceId)/data"}}
    public var receiptPath:String{kind=="template-install" ? "/remote/api/template-install-requests":kind=="template-cancel" ? "/remote/api/template-install-requests/\(resourceId)":"/remote/api/shared-pages/\(resourceId)/receipts"}
    public func query()throws->[String:Any]{var result:[String:Any]=["kind":kind,"requestId":requestId,"body":try body()];if let commentId{result["commentId"]=commentId};return result}
    public func belongs(host:PortalHost,session:[String:Any])->Bool{host.id==computerId&&host.accountId==accountId&&host.deviceId==deviceId&&session["accountId"] as? String==accountId&&session["deviceId"] as? String==deviceId&&session["pairingId"] as? String==pairingId}
    private func result(_ value:[String:Any])throws->Bool{let input=try body();if kind=="page-data"{return number(value["revision"])==(number(input["revision"]) ?? -2)+1};if kind=="page-resolve"{return value["id"] as? String==commentId&&number(value["revision"])==(number(input["revision"]) ?? -2)+1&&value["resolved"] as? Bool==input["resolved"] as? Bool};return value["id"] as? String == (try commentHash())&&(number(value["revision"]) ?? 0)>0}
    private func commentHash()throws->String{let data=try JSONSerialization.data(withJSONObject:[resourceId,"account:"+accountId,requestId],options:[.withoutEscapingSlashes]);return SHA256.hash(data:data).map{String(format:"%02x",$0)}.joined()}
    public func accepts(_ raw:Any)throws->Bool{
        guard let value=raw as? [String:Any] else{return false};let input=try body()
        if kind=="template-install"{guard value["requestId"] as? String==requestId,value["slug"] as? String==resourceId,value["digest"] as? String==input["digest"] as? String,let id=value["id"] as? String,matches(id,"[a-f0-9]{64}"),(number(value["revision"]) ?? 0)>0,let status=value["status"] as? String,["pending","approved","installed","declined","cancelled"].contains(status),let actual=value["selection"] as? [String:[String]],let selected=input["selection"] as? [String:[String]] else{return false};return Self.components.allSatisfy{kind in guard let rows=actual[kind],let original=selected[kind] else{return false};return Set(original).isSubset(of:Set(rows))}}
        if kind=="template-cancel"{guard let receipt=value["cancelReceipt"] as? [String:Any] else{return false};return value["id"] as? String==resourceId&&value["status"] as? String=="cancelled"&&number(value["revision"])==(number(input["revision"]) ?? -2)+1&&receipt["requestId"] as? String==requestId&&number(receipt["revision"])==number(input["revision"])}
        guard value["pageId"] as? String==resourceId,value["kind"] as? String==kind,value["requestId"] as? String==requestId else{return false};return try result(value)
    }
    public func matchesReceipt(_ raw:Any)->Bool{guard let value=raw as? [String:Any] else{return false};return value["id"] as? String==resourceId&&value["kind"] as? String==kind&&value["requestId"] as? String==requestId&&(commentId==nil||value["commentId"] as? String==commentId)}
    public func acceptsReceipt(_ raw:Any)throws->Bool{guard matchesReceipt(raw),let value=raw as? [String:Any],let result=value["result"] as? [String:Any] else{return false};return try self.result(result)}
    public static func preview(host:PortalHost,url:String,expiresAt:Double,now:Double=Date().timeIntervalSince1970*1000)throws->URL{
        guard let parts=URLComponents(string:url),parts.scheme=="https",parts.host==host.origin.host,parts.port==host.origin.port,parts.user==nil,parts.password==nil,parts.query==nil,parts.fragment==nil,parts.percentEncodedPath.range(of:"^/remote/page-preview/[A-Za-z0-9_-]{32}$",options:.regularExpression) != nil,expiresAt>now,expiresAt<=now+660000,let result=parts.url else{throw PortalError("只打开原电脑签发的当前页面预览。")};return result
    }
}
