import Foundation
import CoreFoundation

// Windows-MCP UI tools and original OpenMaus hold on the existing Codync secure command pattern.
// Sources/licenses: third_party/WindowsMCP/NATIVE-SYSTEM-DESKTOP-SOURCES.json.
public struct SystemDesktopCommand:Codable,Sendable,Equatable{
    public let computerId:String;public let accountId:String;public let deviceId:String;public let pairingId:String;public let scopeId:String;public let kind:String;public let requestId:String;public let viewId:String?;public let payload:Data;public let version:Int
    public init(host:PortalHost,pairingId:String,scopeId:String,kind:String,requestId:String,body:[String:Any],viewId:String?=nil)throws{computerId=host.id;accountId=host.accountId;deviceId=host.deviceId;self.pairingId=pairingId;self.scopeId=scopeId;self.kind=kind;self.requestId=requestId;self.viewId=viewId;version=1;payload=try JSONSerialization.data(withJSONObject:body,options:[.sortedKeys,.withoutEscapingSlashes]);try validate()}
    private func matches(_ value:String,_ expression:String)->Bool{value.range(of:"^(?:"+expression+")$",options:.regularExpression) != nil}
    public func body()throws->[String:Any]{guard let value=try JSONSerialization.jsonObject(with:payload) as? [String:Any] else{throw PortalError("原本机命令不可读。")};return value}
    public func validate()throws{
        let value=try body();guard version==1,!computerId.isEmpty,!accountId.isEmpty,!deviceId.isEmpty,matches(pairingId,"[a-f0-9]{64}"),matches(scopeId,"[a-f0-9]{64}"),matches(requestId,"[A-Za-z0-9_-]{1,100}"),payload.count<=16384,value["requestId"] as? String==requestId else{throw PortalError("原本机命令身份不匹配。")}
        if kind=="open"{guard viewId==nil,Set(value.keys)==["requestId","driverKey"],let driver=value["driverKey"] as? String,matches(driver,"[a-f0-9]{64}") else{throw PortalError("选择准确原桌面驱动。")};return}
        guard let viewId,matches(viewId,"[A-Za-z0-9_-]{43}") else{throw PortalError("选择同一原本机接管。")}
        if kind=="close"{guard Set(value.keys)==["requestId"] else{throw PortalError("只关闭同一原接管。")};return}
        guard kind=="input",Set(value.keys)==["requestId","frameId","input"],let frame=value["frameId"] as? String,matches(frame,"[a-f0-9]{64}"),let input=value["input"] as? [String:Any],let operation=input["kind"] as? String else{throw PortalError("选择同一原截图与输入。")}
        let allowed:Set<String>;switch operation{case "click":allowed=["kind","x","y","button","count"];case "drag":allowed=["kind","x","y","toX","toY"];case "type":allowed=["kind","x","y","text","pressEnter"];case "scroll":allowed=["kind","x","y","direction","amount"];case "shortcut":allowed=["kind","keys"];default:throw PortalError("本机输入种类不可用。")}
        guard Set(input.keys)==allowed else{throw PortalError("原输入不能增加其他工具或坐标规则。")}
        for field in ["x","y","toX","toY"] where allowed.contains(field){guard let number=input[field] as? NSNumber,CFGetTypeID(number) != CFBooleanGetTypeID(),number.doubleValue.isFinite,(0...1).contains(number.doubleValue) else{throw PortalError("仅使用当前截图内的选点。")}}
        switch operation{
        case "click":guard let button=input["button"] as? String,["left","right"].contains(button),let count=input["count"] as? NSNumber,CFGetTypeID(count) != CFBooleanGetTypeID(),[1.0,2.0].contains(count.doubleValue) else{throw PortalError("选择左／右键与单击／双击。")}
        case "type":guard let text=input["text"] as? String,text.utf16.count<=4000,let enter=input["pressEnter"] as? NSNumber,CFGetTypeID(enter)==CFBooleanGetTypeID() else{throw PortalError("输入文本或提交标记不可用。")}
        case "scroll":guard let direction=input["direction"] as? String,["up","down","left","right"].contains(direction),let amount=input["amount"] as? NSNumber,CFGetTypeID(amount) != CFBooleanGetTypeID(),amount.doubleValue.rounded()==amount.doubleValue,(1...10).contains(amount.intValue) else{throw PortalError("选择准确滚动方向和次数。")}
        case "shortcut":guard let keys=input["keys"] as? String,matches(keys,"[A-Za-z0-9_+ -]{1,100}") else{throw PortalError("选择原组合键。")}
        default:break
        }
    }
    public var path:String{"/remote/api/system-desktops/"+scopeId+"/"+(kind=="open" ? "open":"views/"+(viewId ?? "")+"/"+kind)}
    public var receiptPath:String{"/remote/api/system-desktops/"+scopeId+"/receipts"}
    public func query()throws->[String:Any]{var value:[String:Any]=["kind":kind,"requestId":requestId,"body":try body()];if let viewId{value["viewId"]=viewId};return value}
    public func belongs(host:PortalHost,session:[String:Any])->Bool{host.id==computerId&&host.accountId==accountId&&host.deviceId==deviceId&&session["accountId"] as? String==accountId&&session["deviceId"] as? String==deviceId&&session["pairingId"] as? String==pairingId}
    public func result(_ response:[String:Any])throws->[String:Any]?{
        guard response["scopeId"] as? String==scopeId,response["kind"] as? String==kind,response["requestId"] as? String==requestId else{throw PortalError("原本机回执身份不匹配。")};if response["result"] is NSNull{return nil}
        guard let result=response["result"] as? [String:Any],let id=result["id"] as? String,matches(id,"[A-Za-z0-9_-]{43}"),viewId==nil||id==viewId,let status=result["status"] as? String,result["held"] is Bool else{throw PortalError("原接管回执不可读。")}
        let statuses=kind=="open" ? ["open","closed","unknown","refused"]:kind=="input" ? ["returned","unknown","refused"]:["closed","unknown","refused"];guard statuses.contains(status) else{throw PortalError("原本机状态不可读。")};return result
    }
}
