import Foundation
import CoreFoundation
import KadaKit

// Codync per-call bot/owner identity, adapted to the original paired Kada team/chat target.
// Fixed sources and license: third_party/Codync/NATIVE-VOICE-TARGET-SOURCES.json.
struct VoiceCallTarget:Codable,Sendable,Equatable,Identifiable{
    let kind:String;let taskId:String;let title:String;var roomRevision:Int?;var memberId:String?;var memberRevision:Int?
    var id:String{kind+":"+taskId+":"+(memberId ?? "")}
    private static func revision(_ raw:Any?)->Int?{guard let value=raw as? NSNumber,CFGetTypeID(value) != CFBooleanGetTypeID(),value.doubleValue.isFinite,value.doubleValue.rounded()==value.doubleValue,value.doubleValue>0,value.doubleValue<=9_007_199_254_740_991 else{return nil};return value.intValue}
    func validate()throws{
        let uuid="^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$"
        guard ["chat","room"].contains(kind),taskId.range(of:uuid,options:.regularExpression) != nil,title.utf16.count<=300 else{throw VoiceError("原通话目标不可用。")}
        if kind=="room"{guard let roomRevision,roomRevision>0,let memberId,memberId.range(of:uuid,options:.regularExpression) != nil,let memberRevision,memberRevision>0 else{throw VoiceError("原团队或成员修订不可用。")}}else{guard roomRevision==nil,memberId==nil,memberRevision==nil else{throw VoiceError("原私聊目标字段不匹配。")}}
    }
    var prefix:String{kind=="room" ? "/remote/api/shared-rooms/\(taskId)/voice-calls":"/remote/api/voice-calls/\(taskId)"}
    func journalPrefix(host:PortalHost,pairingId:String)->String{"voice-target:\(host.id):\(host.accountId):\(host.deviceId):\(pairingId):\(kind):\(taskId):"}
    func body()throws->[String:Any]{try validate();if kind=="chat"{return [:]};return ["target":["kind":"room","roomRevision":roomRevision!,"memberId":memberId!,"memberRevision":memberRevision!]]}
    func sameScope(_ other:VoiceCallTarget)->Bool{kind==other.kind&&taskId==other.taskId&&roomRevision==other.roomRevision&&memberId==other.memberId&&memberRevision==other.memberRevision}
    func matchesWire(_ raw:Any?)throws->Bool{guard let value=raw as? [String:Any] else{return false};if kind=="chat"{return value["kind"] as? String=="chat"};return NSDictionary(dictionary:value).isEqual(to:try body()["target"] as? [String:Any] ?? [:])}
    static func directory(_ raw:Any)throws->[VoiceCallTarget]{
        guard let value=raw as? [String:Any],let chats=value["chats"] as? [[String:Any]],let rooms=value["rooms"] as? [[String:Any]] else{throw VoiceError("原配对通话目录格式不可用。")}
        var targets:[VoiceCallTarget]=[]
        for chat in chats{guard let id=chat["id"] as? String,let title=chat["title"] as? String else{throw VoiceError("原私聊目录身份不完整。")};let target=VoiceCallTarget(kind:"chat",taskId:id,title:title);try target.validate();targets.append(target)}
        for room in rooms{guard let id=room["id"] as? String,let title=room["title"] as? String,let revision=Self.revision(room["roomRevision"]),let members=room["members"] as? [[String:Any]] else{throw VoiceError("原团队目录身份不完整。")};for member in members{guard let memberId=member["id"] as? String,let name=member["name"] as? String,let memberRevision=Self.revision(member["revision"]) else{throw VoiceError("原团队成员身份不完整。")};let target=VoiceCallTarget(kind:"room",taskId:id,title:title+" · "+name,roomRevision:revision,memberId:memberId,memberRevision:memberRevision);try target.validate();targets.append(target)}}
        guard Set(targets.map(\.id)).count==targets.count else{throw VoiceError("原通话目录有重复身份，先重新读取。")};return targets
    }
}
struct VoiceCallStartCommand:Codable,Sendable,Equatable{
    let computerId:String;let accountId:String;let deviceId:String;let pairingId:String;let callId:String;let target:VoiceCallTarget;let payload:Data;let version:Int
    init(host:PortalHost,pairingId:String,callId:String,target:VoiceCallTarget)throws{computerId=host.id;accountId=host.accountId;deviceId=host.deviceId;self.pairingId=pairingId;self.callId=callId;self.target=target;version=1;payload=try JSONSerialization.data(withJSONObject:target.body(),options:[.sortedKeys,.withoutEscapingSlashes]);try validate()}
    func body()throws->[String:Any]{guard let value=try JSONSerialization.jsonObject(with:payload) as? [String:Any] else{throw VoiceError("原通话开始正文不可读。")};return value}
    func validate()throws{try target.validate();guard version==1,pairingId.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil,callId.range(of:"^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$",options:.regularExpression) != nil,NSDictionary(dictionary:try body()).isEqual(to:try target.body()) else{throw VoiceError("原通话开始记录不可用。")}}
    func belongs(host:PortalHost,session:[String:Any])->Bool{computerId==host.id&&accountId==host.accountId&&deviceId==host.deviceId&&session["accountId"] as? String==accountId&&session["deviceId"] as? String==deviceId&&session["pairingId"] as? String==pairingId}
}
