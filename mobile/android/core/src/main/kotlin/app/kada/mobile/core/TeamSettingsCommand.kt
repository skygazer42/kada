package app.kada.mobile.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*

// Fixed Rakazo GroupPanel/OpenMaus groups mapped to original Kada paired team-definition receipts.
// Source/license map: third_party/Rakazo/NATIVE-TEAM-ANDROID-SOURCES.json.
@Serializable data class TeamSettingsCommand(
    val computerId:String,val accountId:String,val deviceId:String,val pairingId:String,
    val projectId:String,val kind:String,val requestId:String,val body:JsonObject,val teamId:String?=null,val version:Int=1,
){
    init{
        require(version==1&&hash.matches(projectId)&&hash.matches(pairingId)&&request.matches(requestId)&&body.toString().toByteArray().size<=32768)
        require(body["requestId"]?.jsonPrimitive?.contentOrNull==requestId)
        require(kind in setOf("create","update"))
        if(kind=="create")require(teamId==null&&body.keys==setOf("requestId","title","members"))
        else require(teamId!=null&&uuid.matches(teamId)&&body.keys==setOf("requestId","revision","title","members")&&(body["revision"] as? JsonPrimitive)?.longOrNull?.let{it>0&&it<9007199254740991}==true)
        val title=body.getValue("title").jsonPrimitive;require(title.isString&&title.content.trim().isNotEmpty()&&title.content.trim().length<=80&&title.content.none{it.code<32||it.code in 127..159||it=='\u2028'||it=='\u2029'})
        val members=body.getValue("members").jsonArray;require(members.size in 2..8);val ids=mutableSetOf<String>()
        for(raw in members){val member=raw.jsonObject;require(member.keys==setOf("id","revision"));val id=member.getValue("id").jsonPrimitive;val revision=member.getValue("revision").jsonPrimitive;require(id.isString&&uuid.matches(id.content)&&ids.add(id.content)&&revision.longOrNull?.let{it>0&&it<=9007199254740991}==true)}
    }
    val path get()="/remote/api/team-projects/$projectId/teams"+(teamId?.let{"/$it"}?:"")
    val method get()=if(kind=="create")"POST" else "PATCH"
    val receiptPath get()="/remote/api/team-projects/$projectId/receipts"
    fun query()=buildJsonObject{put("kind",kind);put("requestId",requestId);teamId?.let{put("teamId",it)};put("body",body)}
    fun belongs(host:PortalHost,session:JsonObject)=host.computer.id==computerId&&host.accountId==accountId&&host.deviceId==deviceId&&session["accountId"]?.jsonPrimitive?.contentOrNull==accountId&&session["deviceId"]?.jsonPrimitive?.contentOrNull==deviceId&&session["pairingId"]?.jsonPrimitive?.contentOrNull==pairingId
    private fun result(value:JsonObject):Boolean{
        val id=value["id"]?.jsonPrimitive?.contentOrNull?:return false;val revision=(value["revision"] as? JsonPrimitive)?.longOrNull?:return false
        if(!uuid.matches(id)||revision<=0)return false;if(kind=="create")return true
        val previous=body.getValue("revision").jsonPrimitive.long;return id==teamId&&(revision==previous||revision==previous+1)
    }
    fun accepts(value:JsonObject):Boolean{
        if(value["projectId"]?.jsonPrimitive?.contentOrNull!=projectId||value["kind"]?.jsonPrimitive?.contentOrNull!=kind||value["requestId"]?.jsonPrimitive?.contentOrNull!=requestId||!result(value)||value["title"]?.jsonPrimitive?.contentOrNull!=body.getValue("title").jsonPrimitive.content.trim())return false
        val actual=value["members"] as? JsonArray?:return false;val selected=body.getValue("members").jsonArray
        return actual.size==selected.size&&selected.indices.all{index->val member=actual[index] as? JsonObject;member?.get("id")==selected[index].jsonObject["id"]&&member?.get("revision")==selected[index].jsonObject["revision"]}
    }
    fun matchesReceipt(value:JsonObject)=value["projectId"]?.jsonPrimitive?.contentOrNull==projectId&&value["kind"]?.jsonPrimitive?.contentOrNull==kind&&value["requestId"]?.jsonPrimitive?.contentOrNull==requestId&&(if(kind=="update")value["teamId"]?.jsonPrimitive?.contentOrNull==teamId else value["teamId"]==null)
    fun acceptsReceipt(value:JsonObject)=matchesReceipt(value)&&(value["result"] as? JsonObject)?.let{it["recorded"]?.jsonPrimitive?.booleanOrNull==true&&result(it)}==true
    companion object{private val hash=Regex("[a-f0-9]{64}");private val uuid=Regex("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}");private val request=Regex("[A-Za-z0-9_-]{1,100}")}
}
