import Foundation
import CoreFoundation

// Original OpenMaus target/lease mapped to exact native paired desktop requests.
// Fixed source/license: third_party/OpenMausBot/NATIVE-CLOUD-DESKTOP-SOURCES.json.
public struct CloudDesktopCommand:Codable,Sendable,Equatable{
    public let computerId:String;public let accountId:String;public let deviceId:String;public let pairingId:String;public let scopeId:String;public let kind:String;public let requestId:String;public let viewId:String?;public let payload:Data;public let version:Int
    public init(host:PortalHost,pairingId:String,scopeId:String,kind:String,requestId:String,body:[String:Any],viewId:String?=nil)throws{computerId=host.id;accountId=host.accountId;deviceId=host.deviceId;self.pairingId=pairingId;self.scopeId=scopeId;self.kind=kind;self.requestId=requestId;self.viewId=viewId;version=1;payload=try JSONSerialization.data(withJSONObject:body,options:[.sortedKeys,.withoutEscapingSlashes]);try validate()}
    private func matches(_ value:String,_ pattern:String)->Bool{value.range(of:"^(?:"+pattern+")$",options:.regularExpression) != nil}
    public func body()throws->[String:Any]{guard let value=try JSONSerialization.jsonObject(with:payload) as? [String:Any] else{throw PortalError("原桌面命令不可读。")};return value}
    public func validate()throws{
        let value=try body();guard version==1,!computerId.isEmpty,!accountId.isEmpty,!deviceId.isEmpty,matches(pairingId,"[a-f0-9]{64}"),matches(scopeId,"[a-f0-9]{64}"),matches(requestId,"[A-Za-z0-9_-]{1,100}"),value["requestId"] as? String==requestId,payload.count<=16384 else{throw PortalError("原云桌面命令身份不可用。")}
        if kind=="open"{guard viewId==nil,Set(value.keys)==["requestId","machineId","revision"],let id=value["machineId"] as? String,matches(id,"(?:bx_[23456789abcdefghjkmnpqrstuvwxyz]{8}|[a-z0-9][a-z0-9-]{0,62})"),let revision=value["revision"] as? NSNumber,CFGetTypeID(revision) != CFBooleanGetTypeID(),revision.doubleValue>0,revision.doubleValue<=9_007_199_254_740_991,revision.doubleValue.rounded()==revision.doubleValue else{throw PortalError("选择准确原云电脑及资源修订。")}}
        else{guard kind=="close",let viewId,matches(viewId,"[A-Za-z0-9_-]{43}"),Set(value.keys)==["requestId"] else{throw PortalError("选择准确原接管和回交请求。")}}
    }
    public func path()throws->String{try validate();return "/remote/api/cloud-desktops/\(scopeId)/viewers"+(viewId.map{"/"+$0+"/close"} ?? "")}
    public var receiptPath:String{"/remote/api/cloud-desktops/\(scopeId)/receipts"}
    public func belongs(host:PortalHost,session:[String:Any])->Bool{host.id==computerId&&host.accountId==accountId&&host.deviceId==deviceId&&session["accountId"] as? String==accountId&&session["deviceId"] as? String==deviceId&&session["pairingId"] as? String==pairingId}
    public func accepts(_ raw:Any)throws->Bool{
        guard let value=raw as? [String:Any],value["scopeId"] as? String==scopeId,value["kind"] as? String==kind,value["requestId"] as? String==requestId,let result=value["result"] as? [String:Any],let id=result["id"] as? String,matches(id,"[A-Za-z0-9_-]{43}"),result["held"] is Bool else{return false}
        let original=try body();return kind=="open" ? result["machineId"] as? String==original["machineId"] as? String:id==viewId&&value["viewId"] as? String==viewId
    }
    public static func viewer(host:PortalHost,value:String)throws->URL{
        guard let url=URL(string:value),let parts=URLComponents(url:url,resolvingAgainstBaseURL:false),url.scheme=="https",host.origin.scheme=="https",url.host?.lowercased()==host.origin.host?.lowercased(),(url.port ?? 443)==(host.origin.port ?? 443),url.user==nil,url.password==nil,url.query==nil,parts.percentEncodedPath=="/remote/cloud-desktop/viewer",let fragment=url.fragment,fragment.range(of:"^[A-Za-z0-9_-]{43}$",options:.regularExpression) != nil else{throw PortalError("只在原电脑 HTTPS 地址打开一次性桌面票据。")};return url
    }
}
