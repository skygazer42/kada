package app.kada.mobile.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*

// Existing Kada shared-room/work-item routes; Rakazo group/board and Codync paired-journal contracts.
// Fixed references: third_party/Rakazo/SHARED-WORK-SOURCES.json and third_party/Codync/MOBILE-SOURCES.json.
@Serializable data class SharedWorkCommand(
    val computerId:String,val accountId:String,val deviceId:String,val pairingId:String,
    val kind:String,val resourceId:String,val requestId:String,val title:String,val body:JsonObject,val runId:String?=null,val version:Int=1,
) {
    init {
        require(version==1 && hash.matches(pairingId) && (if(kind=="item-create")hash.matches(resourceId)else uuid.matches(resourceId)) && request.matches(requestId))
        require(title.length<=300 && body.toString().toByteArray().size<=192*1024)
        require(kind in setOf("item-create","item-run","run-confirm","room-message","item-edit","run-answer","child-answer","run-control"))
        if(kind.startsWith("run-")||kind=="child-answer")require(runId!=null&&uuid.matches(runId)) else require(runId==null)
        if(kind!="run-control")require(body["requestId"]?.jsonPrimitive?.contentOrNull==requestId)
        when(kind){
            "item-run"->{require(body.keys==setOf("revision","requestId")&&(body["revision"] as? JsonPrimitive)?.longOrNull?.let{it>0}==true)}
            "run-confirm"->{require(body.keys==setOf("revision","digest","requestId")&&(body["revision"] as? JsonPrimitive)?.longOrNull?.let{it>0}==true&&hash.matches(body.getValue("digest").jsonPrimitive.content))}
            "item-create"->{val required=setOf("title","objective","status","priority","dueDate","dueAt","timeZone","requestId");require(body.keys.containsAll(required)&&body.keys.all{it in required||it=="assignee"});literal("title",120);literal("objective",32000);literal("timeZone",128);require(body.getValue("status").jsonPrimitive.content in setOf("open","parked","done")&&body.getValue("priority").jsonPrimitive.content in setOf("low","normal","high","urgent"));for(key in listOf("dueDate","dueAt"))require(body[key] is JsonNull||(body[key] as? JsonPrimitive)?.isString==true)}
            "room-message"->{require(body.keys==setOf("memberId","roomRevision","message","requestId"));require(uuid.matches(body.getValue("memberId").jsonPrimitive.content));require(body.getValue("roomRevision").jsonPrimitive.long>0);literal("message",8000)}
            "item-edit"->{require(body.keys.all{it in setOf("revision","requestId","title","objective","status","priority","dueDate","dueAt","timeZone","assignee","archived")});require(body.getValue("revision").jsonPrimitive.long>0&&body.size>2);body["archived"]?.let{require((it as? JsonPrimitive)?.booleanOrNull!=null)}}
            "run-answer"->{require(body.keys==setOf("answer","version","requestId"));require(hash.matches(body.getValue("version").jsonPrimitive.content));literal("answer",32000)}
            "child-answer"->{require(body.keys==setOf("answer","childId","questionId","requestId"));require(body.getValue("childId").jsonPrimitive.long>0&&Regex("[0-9]{1,20}").matches(body.getValue("questionId").jsonPrimitive.content));literal("answer",4000)}
            "run-control"->{require(body.keys==setOf("action","version")&&body.getValue("action").jsonPrimitive.content in setOf("pause","continue","cancel")&&hash.matches(body.getValue("version").jsonPrimitive.content))}
        }
        body["assignee"]?.takeUnless{it is JsonNull}?.let{value->val ref=value.jsonObject;require(ref.keys==setOf("id","revision")&&uuid.matches(ref.getValue("id").jsonPrimitive.content)&&(ref.getValue("revision").jsonPrimitive.longOrNull?:0)>0)}
    }
    private fun literal(field:String,maximum:Int){val value=body.getValue(field).jsonPrimitive;require(value.isString&&value.content.isNotBlank()&&value.content.length<=maximum&&!value.content.contains('\u0000'))}
    val path get()=when(kind){"item-create"->"/remote/api/work-projects/$resourceId/items";"item-run"->"/remote/api/work-items/$resourceId/runs";"room-message"->"/remote/api/shared-rooms/$resourceId/messages";"item-edit"->"/remote/api/work-items/$resourceId";else->"/remote/api/work-items/$resourceId/runs/$runId/"+when(kind){"run-confirm"->"confirm";"run-answer"->"answers";"child-answer"->"child-answers";else->"control"}}
    val method get()=if(kind=="item-edit")"PATCH" else "POST"
    fun query()=buildJsonObject{put("kind",kind);put("resourceId",resourceId);put("requestId",requestId);runId?.let{put("runId",it)};if(kind=="item-run"||kind=="run-confirm")put("revision",body.getValue("revision"));if(kind=="run-confirm")put("digest",body.getValue("digest"));if(kind=="child-answer"){put("childId",body.getValue("childId"));put("questionId",body.getValue("questionId"))}}
    fun belongs(host:PortalHost,session:JsonObject)=host.computer.id==computerId&&host.accountId==accountId&&host.deviceId==deviceId&&session["accountId"]?.jsonPrimitive?.contentOrNull==accountId&&session["deviceId"]?.jsonPrimitive?.contentOrNull==deviceId&&session["pairingId"]?.jsonPrimitive?.contentOrNull==pairingId
    private fun editRevision(value:JsonObject):Boolean {val expected=body.getValue("revision").jsonPrimitive.long;val actual=value["revision"]?.jsonPrimitive?.longOrNull;return value["id"]?.jsonPrimitive?.contentOrNull==resourceId&&(actual==expected||actual==expected+1)}
    fun accepts(value:JsonObject):Boolean=when(kind){
        "item-run"->value["workItemId"]?.jsonPrimitive?.contentOrNull==resourceId&&value["requestId"]?.jsonPrimitive?.contentOrNull==requestId&&launchResult(value)
        "run-confirm"->value["workItemId"]?.jsonPrimitive?.contentOrNull==resourceId&&value["taskId"]?.jsonPrimitive?.contentOrNull==runId&&value["requestId"]?.jsonPrimitive?.contentOrNull==requestId&&confirmationResult(value)
        "item-create"->value["projectId"]?.jsonPrimitive?.contentOrNull==resourceId&&value["requestId"]?.jsonPrimitive?.contentOrNull==requestId&&value["id"]?.jsonPrimitive?.contentOrNull?.let(uuid::matches)==true&&value["revision"]?.jsonPrimitive?.longOrNull==1L
        "room-message"->value["roomId"]?.jsonPrimitive?.contentOrNull==resourceId&&value["requestId"]?.jsonPrimitive?.contentOrNull==requestId&&value["memberId"]==body["memberId"]&&(value["messageEntryId"]?.jsonPrimitive?.longOrNull?:0)>0
        "item-edit"->value["requestId"]?.jsonPrimitive?.contentOrNull==requestId&&editRevision(value)
        else->value["taskId"]?.jsonPrimitive?.contentOrNull==runId&&value["workItemId"]?.jsonPrimitive?.contentOrNull==resourceId&&if(kind=="run-control")value["updated"]?.jsonPrimitive?.booleanOrNull==true else value["requestId"]?.jsonPrimitive?.contentOrNull==requestId&&(kind!="child-answer"||value["childId"]==body["childId"]&&value["questionId"]==body["questionId"])
    }
    fun matchesReceipt(reply:JsonObject)=reply["kind"]?.jsonPrimitive?.contentOrNull==kind&&reply["resourceId"]?.jsonPrimitive?.contentOrNull==resourceId&&reply["requestId"]?.jsonPrimitive?.contentOrNull==requestId&&(runId==null||reply["runId"]?.jsonPrimitive?.contentOrNull==runId)
    fun acceptsReceipt(reply:JsonObject):Boolean {
        if(!matchesReceipt(reply))return false
        val result=reply["result"] as? JsonObject?:return false
        return when(kind){"item-run"->result["recorded"]?.jsonPrimitive?.booleanOrNull==true&&launchResult(result);"run-confirm"->result["recorded"]?.jsonPrimitive?.booleanOrNull==true&&confirmationResult(result);"item-create"->result["recorded"]?.jsonPrimitive?.booleanOrNull==true&&result["id"]?.jsonPrimitive?.contentOrNull?.let(uuid::matches)==true&&result["revision"]?.jsonPrimitive?.longOrNull==1L;"item-edit"->editRevision(result);"room-message"->result["recorded"]?.jsonPrimitive?.booleanOrNull==true&&result["memberId"]==body["memberId"]&&(result["messageEntryId"]?.jsonPrimitive?.longOrNull?:0)>0;"run-control"->false;else->result["recorded"]?.jsonPrimitive?.booleanOrNull==true&&(kind!="child-answer"||result["childId"]==body["childId"]&&result["questionId"]==body["questionId"])}
    }
    private fun launchResult(value:JsonObject)=value["taskId"]?.jsonPrimitive?.contentOrNull?.let(uuid::matches)==true&&value["revision"]==body["revision"]&&value["preparing"]?.jsonPrimitive?.booleanOrNull==true
    private fun confirmationResult(value:JsonObject)=value["confirmed"]?.jsonPrimitive?.booleanOrNull==true&&value["revision"]==body["revision"]&&value["digest"]==body["digest"]
    companion object { private val uuid=Regex("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}");private val request=Regex("[A-Za-z0-9_-]{1,100}");private val hash=Regex("[a-f0-9]{64}") }
}
