package app.kada.mobile.core

import java.net.URI
import java.security.MessageDigest
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*

// Fixed OpenMaus package selection and Rakazo page review adapted to the original paired Kada protocol.
// Sources/licenses: third_party/OpenMausBot/SHARE-SOURCES.json; third_party/Rakazo/SAVED-PAGE-SOURCES.json.
@Serializable data class SharedLibraryCommand(
    val computerId:String,val accountId:String,val deviceId:String,val pairingId:String,
    val kind:String,val resourceId:String,val requestId:String,val body:JsonObject,val commentId:String?=null,val version:Int=1,
) {
    init {
        require(version==1&&hash.matches(pairingId)&&request.matches(requestId)&&body.toString().toByteArray().size<=(if(kind=="page-data"&&body["mode"]==JsonPrimitive("merge"))820000 else 280000))
        require(body["requestId"]?.jsonPrimitive?.contentOrNull==requestId)
        fun keys(fields:Set<String>){require(body.keys==fields)}
        fun number(name:String,minimum:Long=1){require((body[name] as? JsonPrimitive)?.longOrNull?.let{it>=minimum}==true)}
        when(kind){
            "template-install"->{require(slug.matches(resourceId)&&commentId==null);keys(setOf("requestId","digest","selection"));require(hash.matches(body.getValue("digest").jsonPrimitive.content));val selection=body.getValue("selection").jsonObject;require(selection.keys==components.keys&&selection.values.any{it.jsonArray.isNotEmpty()});selection.forEach{(kind,rows)->val names=rows.jsonArray.map{it.jsonPrimitive.content};require(names.size<=components.getValue(kind)&&names.distinct().size==names.size&&names.all{component.matches(it)})}}
            "template-cancel"->{require(hash.matches(resourceId)&&commentId==null);keys(setOf("requestId","revision"));number("revision")}
            "page-comment"->{require(uuid.matches(resourceId)&&commentId==null);require(body.keys==setOf("requestId","version","section","body")||body.keys==setOf("requestId","version","section","sectionOccurrence","body"));number("version");for((key,limit)in listOf("section" to 200,"body" to 4000)){val value=body.getValue(key).jsonPrimitive;require(value.isString&&value.content.isNotBlank()&&value.content.length<=limit)};body["sectionOccurrence"]?.let{val number=it.jsonPrimitive.intOrNull;require(number!=null&&number in 0..79)}}
            "page-resolve"->{require(uuid.matches(resourceId)&&commentId!=null&&hash.matches(commentId));keys(setOf("requestId","revision","resolved"));number("revision");require(body["resolved"]?.jsonPrimitive?.booleanOrNull!=null)}
            "page-data"->{require(uuid.matches(resourceId)&&commentId==null);if(body["mode"]==JsonPrimitive("merge"))PageDataMerge.validateCommit(body)else{keys(setOf("requestId","revision","version","generation","value"));number("revision",0);number("version");require(uuid.matches(body.getValue("generation").jsonPrimitive.content)&&body.getValue("value").toString().toByteArray().size<=256*1024)}}
            else->error("原目录请求种类不可用。")
        }
    }
    val path get()=when(kind){"template-install"->"/remote/api/shared-templates/$resourceId/install-requests";"template-cancel"->"/remote/api/template-install-requests/$resourceId/cancel";"page-comment"->"/remote/api/shared-pages/$resourceId/comments";"page-resolve"->"/remote/api/shared-pages/$resourceId/comments/$commentId";else->"/remote/api/shared-pages/$resourceId/data"}
    val receiptPath get()=when(kind){"template-install"->"/remote/api/template-install-requests";"template-cancel"->"/remote/api/template-install-requests/$resourceId";else->"/remote/api/shared-pages/$resourceId/receipts"}
    fun query()=buildJsonObject{put("kind",kind);put("requestId",requestId);put("body",body);commentId?.let{put("commentId",it)}}
    fun belongs(host:PortalHost,session:JsonObject)=host.computer.id==computerId&&host.accountId==accountId&&host.deviceId==deviceId&&session["accountId"]?.jsonPrimitive?.contentOrNull==accountId&&session["deviceId"]?.jsonPrimitive?.contentOrNull==deviceId&&session["pairingId"]?.jsonPrimitive?.contentOrNull==pairingId
    private fun result(value:JsonObject):Boolean=when(kind){
        "page-data"->value["revision"]?.jsonPrimitive?.longOrNull==body.getValue("revision").jsonPrimitive.long+1
        "page-resolve"->value["id"]?.jsonPrimitive?.contentOrNull==commentId&&value["revision"]?.jsonPrimitive?.longOrNull==body.getValue("revision").jsonPrimitive.long+1&&value["resolved"]==body["resolved"]
        else->value["id"]?.jsonPrimitive?.contentOrNull==commentHash()&&(value["revision"]?.jsonPrimitive?.longOrNull?:0)>0
    }
    fun accepts(value:JsonObject):Boolean {
        if(kind=="template-install")return value["requestId"]?.jsonPrimitive?.contentOrNull==requestId&&value["slug"]?.jsonPrimitive?.contentOrNull==resourceId&&value["digest"]==body["digest"]&&hash.matches(value["id"]?.jsonPrimitive?.contentOrNull.orEmpty())&&(value["revision"]?.jsonPrimitive?.longOrNull?:0)>0&&value["status"]?.jsonPrimitive?.contentOrNull in setOf("pending","approved","installed","declined","cancelled")&&components.keys.all{kind->val actual=(value["selection"] as? JsonObject)?.get(kind) as? JsonArray;actual!=null&&body.getValue("selection").jsonObject.getValue(kind).jsonArray.all{it in actual}}
        if(kind=="template-cancel"){val receipt=value["cancelReceipt"] as? JsonObject;return value["id"]?.jsonPrimitive?.contentOrNull==resourceId&&value["status"]?.jsonPrimitive?.contentOrNull=="cancelled"&&value["revision"]?.jsonPrimitive?.longOrNull==body.getValue("revision").jsonPrimitive.long+1&&receipt?.get("requestId")?.jsonPrimitive?.contentOrNull==requestId&&receipt?.get("revision")==body["revision"]}
        return value["pageId"]?.jsonPrimitive?.contentOrNull==resourceId&&value["kind"]?.jsonPrimitive?.contentOrNull==kind&&value["requestId"]?.jsonPrimitive?.contentOrNull==requestId&&result(value)
    }
    fun matchesReceipt(value:JsonObject)=value["id"]?.jsonPrimitive?.contentOrNull==resourceId&&value["kind"]?.jsonPrimitive?.contentOrNull==kind&&value["requestId"]?.jsonPrimitive?.contentOrNull==requestId&&(commentId==null||value["commentId"]?.jsonPrimitive?.contentOrNull==commentId)
    fun acceptsReceipt(value:JsonObject)=matchesReceipt(value)&&(value["result"] as? JsonObject)?.let{result(it)}==true
    private fun commentHash():String{val bytes=JsonArray(listOf(resourceId,"account:$accountId",requestId).map(::JsonPrimitive)).toString().toByteArray();return MessageDigest.getInstance("SHA-256").digest(bytes).joinToString(""){"%02x".format(it)}}
    companion object {
        val components=linkedMapOf("agents" to 32,"skills" to 32,"playbooks" to 32,"rooms" to 30,"routines" to 50,"connections" to 50,"presets" to 32)
        private val uuid=Regex("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}");private val hash=Regex("[a-f0-9]{64}");private val request=Regex("[A-Za-z0-9_-]{1,100}");private val slug=Regex("[a-z0-9][a-z0-9-]{0,47}");private val component=Regex("[a-z0-9][a-z0-9_-]{0,63}")
        fun preview(host:PortalHost,url:String,expiresAt:Long,now:Long=System.currentTimeMillis()):URI{val target=URI(url);val origin=URI(host.origin);require(target.scheme=="https"&&target.host==origin.host&&target.port==origin.port&&target.rawUserInfo==null&&target.rawQuery==null&&target.rawFragment==null&&Regex("/remote/page-preview/[A-Za-z0-9_-]{32}").matches(target.rawPath)&&expiresAt>now&&expiresAt<=now+660000){"只打开原电脑签发的当前页面预览。"};return target}
    }
}
