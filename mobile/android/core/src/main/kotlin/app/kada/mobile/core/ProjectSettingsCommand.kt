package app.kada.mobile.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*

// Fixed OpenMaus model/permissions selection on original Kada paired project settings and receipts.
// Source/license: third_party/OpenMausBot/NATIVE-PROJECT-SETTINGS-SOURCES.json.
@Serializable data class ProjectSettingsCommand(val computerId:String,val accountId:String,val deviceId:String,val pairingId:String,val projectId:String,val kind:String,val requestId:String,val body:JsonObject,val version:Int=1){
    init{
        require(version==1&&hash.matches(projectId)&&hash.matches(pairingId)&&Regex("[A-Za-z0-9_-]{1,100}").matches(requestId)&&body.toString().toByteArray().size<=131072)
        require(kind in setOf("model","mcp-tools")&&body["requestId"]?.jsonPrimitive?.contentOrNull==requestId&&hash.matches(body["version"]?.jsonPrimitive?.contentOrNull.orEmpty()))
        val field=if(kind=="model")"model" else "tools";require(body.keys==setOf("requestId","version",field));val value=body.getValue(field)
        if(kind=="model"&&value !is JsonNull){val model=value.jsonObject;require(model.keys==setOf("provider","modelId"));for((name,maximum) in listOf("provider" to 128,"modelId" to 256)){val text=model.getValue(name).jsonPrimitive;require(text.isString&&text.content.isNotEmpty()&&text.content.length<=maximum&&text.content.none{it.code<32})}}
        if(kind=="mcp-tools"&&value !is JsonNull){val rows=value.jsonArray;require(rows.size<=512);val ids=mutableSetOf<String>();for(raw in rows){val row=raw.jsonObject;require(row.keys==setOf("id","tool"));val id=row.getValue("id").jsonPrimitive;val tool=row.getValue("tool").jsonPrimitive;require(id.isString&&Regex("[a-z0-9][a-z0-9-]{0,31}").matches(id.content)&&tool.isString&&tool.content.isNotEmpty()&&tool.content.length<=256&&tool.content.none{it.code<32}&&ids.add(id.content+"\u0000"+tool.content))}}
    }
    val path get()="/remote/api/settings-projects/$projectId/$kind"
    val receiptPath get()="/remote/api/settings-projects/$projectId/receipts"
    fun query()=buildJsonObject{put("kind",kind);put("requestId",requestId);put("body",body)}
    fun belongs(host:PortalHost,session:JsonObject)=host.computer.id==computerId&&host.accountId==accountId&&host.deviceId==deviceId&&session["accountId"]?.jsonPrimitive?.contentOrNull==accountId&&session["deviceId"]?.jsonPrimitive?.contentOrNull==deviceId&&session["pairingId"]?.jsonPrimitive?.contentOrNull==pairingId
    fun matchesReceipt(value:JsonObject)=value["projectId"]?.jsonPrimitive?.contentOrNull==projectId&&value["kind"]?.jsonPrimitive?.contentOrNull==kind&&value["requestId"]?.jsonPrimitive?.contentOrNull==requestId
    fun accepts(value:JsonObject)=matchesReceipt(value)&&hash.matches(value["version"]?.jsonPrimitive?.contentOrNull.orEmpty())
    fun acceptsReceipt(value:JsonObject)=matchesReceipt(value)&&(value["result"] as? JsonObject)?.let{it["recorded"]?.jsonPrimitive?.booleanOrNull==true&&hash.matches(it["version"]?.jsonPrimitive?.contentOrNull.orEmpty())}==true
    companion object{private val hash=Regex("[a-f0-9]{64}")}
}
