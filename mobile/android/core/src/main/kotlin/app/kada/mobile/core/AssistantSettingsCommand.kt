package app.kada.mobile.core

import java.util.Base64
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*

// OpenMaus native settings edits mapped to existing Kada Assistant revisions and Codync paired storage.
// Fixed source/Apache-2.0 map: third_party/OpenMausBot/NATIVE-ASSISTANT-ANDROID-SOURCES.json.
@Serializable data class AssistantSettingsCommand(
    val computerId:String,val accountId:String,val deviceId:String,val pairingId:String,
    val projectId:String,val kind:String,val requestId:String,val body:JsonObject,val roleId:String?=null,val version:Int=1,
){
    init{
        require(version==1&&hash.matches(projectId)&&hash.matches(pairingId)&&request.matches(requestId))
        require(body.toString().toByteArray().size<=256*1024&&body["requestId"]?.jsonPrimitive?.contentOrNull==requestId)
        require(kind in setOf("create","update"))
        val definitions=setOf("name","description","instructions","model","tools","memoryScope","skills","browserProfile","thinkingLevel","appearance")
        if(kind=="create"){require(roleId==null&&body.keys.all{it in definitions||it=="requestId"});require(body.keys.containsAll(setOf("name","instructions","model","tools","requestId")))}
        else{require(roleId!=null&&uuid.matches(roleId)&&body.keys.all{it in definitions||it in setOf("requestId","revision")});require((body["revision"] as? JsonPrimitive)?.longOrNull?.let{it>0&&it<9007199254740991}==true&&body.size>2)}
        for((name,maximum) in listOf("name" to 80,"description" to 1000,"instructions" to 16000))body[name]?.let{val value=it.jsonPrimitive;require(value.isString&&value.content.length<=maximum&&!value.content.contains('\u0000')&&(name=="description"||value.content.isNotBlank()));if(name=="name")require(value.content.none{it.code<32||it.code==127})}
        body["model"]?.takeUnless{it is JsonNull}?.jsonObject?.let{model->require(model.keys==setOf("provider","modelId"));for((name,maximum)in listOf("provider" to 128,"modelId" to 256)){val value=model.getValue(name).jsonPrimitive;require(value.isString&&value.content.isNotBlank()&&value.content.length<=maximum&&!value.content.contains('\u0000'))}}
        body["tools"]?.jsonArray?.let{rows->val names=rows.map{require(it.jsonPrimitive.isString);it.jsonPrimitive.content};require(names.size<=128&&names.distinct().size==names.size&&names.all{tool.matches(it)})}
        body["memoryScope"]?.let{require(it.jsonPrimitive.content in setOf("shared","isolated"))}
        body["browserProfile"]?.takeUnless{it is JsonNull}?.let{require(it.jsonPrimitive.isString&&Regex("[a-z][a-z0-9_-]{0,39}").matches(it.jsonPrimitive.content))}
        body["thinkingLevel"]?.takeUnless{it is JsonNull}?.let{require(it.jsonPrimitive.isString&&it.jsonPrimitive.content in setOf("off","minimal","low","medium","high","xhigh","max"))}
        body["skills"]?.takeUnless{it is JsonNull}?.jsonArray?.let{rows->require(rows.size<=16);val names=rows.map{row->val skill=row.jsonObject;require(skill.keys==setOf("name","version")&&Regex("[a-z0-9]+(?:-[a-z0-9]+)*").matches(skill.getValue("name").jsonPrimitive.content)&&hash.matches(skill.getValue("version").jsonPrimitive.content));skill.getValue("name").jsonPrimitive.content};require(names.distinct().size==names.size)}
        body["appearance"]?.takeUnless{it is JsonNull}?.jsonObject?.let{appearance->
            require(appearance.keys.all{it in setOf("color","mascotExpression","mascotBody","avatar")}&&appearance.getValue("color").jsonPrimitive.content in colors)
            for((name,maximum) in listOf("mascotExpression" to 80,"mascotBody" to 40))appearance[name]?.let{val value=it.jsonPrimitive;require(value.isString&&value.content.isNotBlank()&&value.content.length<=maximum&&!value.content.contains('\u0000'))}
            appearance["avatar"]?.let{raw->val avatar=raw.jsonObject;require(avatar.keys==setOf("mime","data","crop"));require(avatar.getValue("crop").jsonPrimitive.content in setOf("circle","rounded","square"));val encoded=avatar.getValue("data").jsonPrimitive;require(encoded.isString&&encoded.content.isNotEmpty()&&encoded.content.length<=87384&&encoded.content.length%4==0&&Regex("[A-Za-z0-9+/]+={0,2}").matches(encoded.content));val bytes=Base64.getDecoder().decode(encoded.content);require(bytes.size<=65536)
                fun starts(vararg values:Int)=bytes.size>=values.size&&values.indices.all{(bytes[it].toInt() and 255)==values[it]}
                require(when(avatar.getValue("mime").jsonPrimitive.content){"image/png"->starts(0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a);"image/jpeg"->starts(0xff,0xd8,0xff);"image/webp"->starts(0x52,0x49,0x46,0x46)&&bytes.size>=12&&bytes.copyOfRange(8,12).contentEquals(byteArrayOf(0x57,0x45,0x42,0x50));else->false})}
        }
    }
    val path get()="/remote/api/assistant-projects/$projectId/roles"+(roleId?.let{"/$it"}?:"")
    val method get()=if(kind=="create")"POST" else "PATCH"
    val receiptPath get()="/remote/api/assistant-projects/$projectId/receipts"
    fun query()=buildJsonObject{put("kind",kind);put("requestId",requestId);roleId?.let{put("roleId",it)};put("body",body)}
    fun belongs(host:PortalHost,session:JsonObject)=host.computer.id==computerId&&host.accountId==accountId&&host.deviceId==deviceId&&session["accountId"]?.jsonPrimitive?.contentOrNull==accountId&&session["deviceId"]?.jsonPrimitive?.contentOrNull==deviceId&&session["pairingId"]?.jsonPrimitive?.contentOrNull==pairingId
    private fun result(value:JsonObject):Boolean{val id=value["id"]?.jsonPrimitive?.contentOrNull?:return false;val revision=(value["revision"] as? JsonPrimitive)?.longOrNull?:return false;if(!uuid.matches(id)||revision<=0)return false;if(kind=="create")return revision==1L;val previous=body.getValue("revision").jsonPrimitive.long;return id==roleId&&(revision==previous||revision==previous+1)}
    fun accepts(value:JsonObject)=value["projectId"]?.jsonPrimitive?.contentOrNull==projectId&&value["kind"]?.jsonPrimitive?.contentOrNull==kind&&value["requestId"]?.jsonPrimitive?.contentOrNull==requestId&&result(value)
    fun matchesReceipt(value:JsonObject)=value["projectId"]?.jsonPrimitive?.contentOrNull==projectId&&value["kind"]?.jsonPrimitive?.contentOrNull==kind&&value["requestId"]?.jsonPrimitive?.contentOrNull==requestId&&(if(kind=="update")value["roleId"]?.jsonPrimitive?.contentOrNull==roleId else value["roleId"]==null)
    fun acceptsReceipt(value:JsonObject)=matchesReceipt(value)&&(value["result"] as? JsonObject)?.let{it["recorded"]?.jsonPrimitive?.booleanOrNull==true&&result(it)}==true
    companion object{private val hash=Regex("[a-f0-9]{64}");private val uuid=Regex("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}");private val request=Regex("[A-Za-z0-9_-]{1,100}");private val tool=Regex("[A-Za-z_][A-Za-z0-9_.:-]{0,255}");val colors=setOf("green","blue","red","orange","purple","cyan","pink","yellow","teal","coral","silver","chrome")}
}
