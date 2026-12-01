package app.kada.mobile.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*

// Codync's original per-call bot/owner pin, adapted to native paired chat/team targets.
// Original sources/license: third_party/Codync/NATIVE-VOICE-TARGET-SOURCES.json.
@Serializable data class VoiceCallTarget(val kind:String,val id:String,val title:String,val roomRevision:Long?=null,val memberId:String?=null,val memberRevision:Long?=null){
    init{require(kind in setOf("chat","room")&&uuid.matches(id)&&title.length<=300);if(kind=="room")require(roomRevision!=null&&roomRevision>0&&memberId!=null&&uuid.matches(memberId)&&memberRevision!=null&&memberRevision>0)else require(roomRevision==null&&memberId==null&&memberRevision==null)}
    val prefix get()=if(kind=="room")"/remote/api/shared-rooms/$id/voice-calls" else "/remote/api/voice-calls/$id"
    fun journalPrefix(host:PortalHost,pairingId:String)="voice-target:${host.computer.id}:${host.accountId}:${host.deviceId}:$pairingId:$kind:$id:"
    fun startBody()=if(kind=="chat")buildJsonObject{}else buildJsonObject{put("target",buildJsonObject{put("kind","room");put("roomRevision",roomRevision!!);put("memberId",memberId!!);put("memberRevision",memberRevision!!)})}
    fun matchesWire(value:JsonObject):Boolean=if(kind=="chat")value["kind"]?.jsonPrimitive?.contentOrNull=="chat" else value==startBody().getValue("target")
    fun sameScope(other:VoiceCallTarget)=kind==other.kind&&id==other.id&&roomRevision==other.roomRevision&&memberId==other.memberId&&memberRevision==other.memberRevision
    companion object{private val uuid=Regex("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}")}
}
@Serializable data class VoiceCallStartCommand(val computerId:String,val accountId:String,val deviceId:String,val pairingId:String,val callId:String,val target:VoiceCallTarget,val body:JsonObject,val version:Int=1){
    init{require(version==1&&Regex("[a-f0-9]{64}").matches(pairingId)&&Regex("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}").matches(callId)&&body==target.startBody())}
    fun belongs(host:PortalHost,session:JsonObject)=computerId==host.computer.id&&accountId==host.accountId&&deviceId==host.deviceId&&session["accountId"]?.jsonPrimitive?.contentOrNull==accountId&&session["deviceId"]?.jsonPrimitive?.contentOrNull==deviceId&&session["pairingId"]?.jsonPrimitive?.contentOrNull==pairingId
    val path get()=target.prefix+"/$callId/start"
}
