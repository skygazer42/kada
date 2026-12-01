package app.kada.mobile.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*

// Original Windows-MCP/OpenMaus holder semantics on Codync's immutable paired command journal.
// Fixed source/license: third_party/WindowsMCP/NATIVE-SYSTEM-DESKTOP-SOURCES.json.
@Serializable data class SystemDesktopCommand(val computerId:String,val accountId:String,val deviceId:String,val pairingId:String,val scopeId:String,val kind:String,val requestId:String,val body:JsonObject,val viewId:String?=null,val version:Int=1){
    init{require(version==1&&computerId.isNotEmpty()&&accountId.isNotEmpty()&&deviceId.isNotEmpty()&&hash.matches(pairingId)&&hash.matches(scopeId)&&request.matches(requestId)&&text(body,"requestId")==requestId&&body.toString().toByteArray().size<=16384)
        when(kind){
            "open"->require(viewId==null&&body.keys==setOf("requestId","driverKey")&&hash.matches(text(body,"driverKey")))
            "close"->require(viewId!=null&&id.matches(viewId)&&body.keys==setOf("requestId"))
            "input"->{require(viewId!=null&&id.matches(viewId)&&body.keys==setOf("requestId","frameId","input")&&hash.matches(text(body,"frameId")));input(body.getValue("input").jsonObject)}
            else->error("Choose an original system desktop action.")
        }
    }
    val path get()="/remote/api/system-desktops/$scopeId/"+if(kind=="open")"open" else "views/$viewId/$kind"
    val receiptPath get()="/remote/api/system-desktops/$scopeId/receipts"
    fun query()=buildJsonObject{put("kind",kind);put("requestId",requestId);put("body",body);viewId?.let{put("viewId",it)}}
    fun belongs(host:PortalHost,session:JsonObject)=computerId==host.computer.id&&accountId==host.accountId&&deviceId==host.deviceId&&text(session,"accountId")==accountId&&text(session,"deviceId")==deviceId&&text(session,"pairingId")==pairingId
    fun result(response:JsonObject):JsonObject?{require(text(response,"scopeId")==scopeId&&text(response,"kind")==kind&&text(response,"requestId")==requestId);val result=response.getValue("result");if(result is JsonNull)return null;val value=result.jsonObject
        require(id.matches(text(value,"id"))&&(viewId==null||text(value,"id")==viewId)&&text(value,"status") in when(kind){"open"->setOf("open","closed","unknown","refused");"input"->setOf("returned","unknown","refused");else->setOf("closed","unknown","refused")})
        require((value["held"] as? JsonPrimitive)?.booleanOrNull!=null);return value
    }
    companion object{
        private val hash=Regex("[a-f0-9]{64}");private val id=Regex("[A-Za-z0-9_-]{43}");private val request=Regex("[A-Za-z0-9_-]{1,100}")
        private fun text(value:JsonObject,key:String)=(value[key] as? JsonPrimitive)?.takeIf{it.isString}?.content.orEmpty()
        private fun point(value:JsonObject,key:String){val item=value[key] as? JsonPrimitive;require(item!=null&&!item.isString&&item.doubleOrNull?.let{it.isFinite()&&it in 0.0..1.0}==true)}
        fun input(value:JsonObject){val kind=text(value,"kind");val fields=when(kind){"click"->setOf("kind","x","y","button","count");"drag"->setOf("kind","x","y","toX","toY");"type"->setOf("kind","x","y","text","pressEnter");"scroll"->setOf("kind","x","y","direction","amount");"shortcut"->setOf("kind","keys");else->error("Choose an original UI input.")};require(value.keys==fields)
            if(kind!="shortcut"){point(value,"x");point(value,"y")};when(kind){"click"->require(text(value,"button") in setOf("left","right")&&(value["count"] as? JsonPrimitive)?.takeUnless{it.isString}?.intOrNull in setOf(1,2));"drag"->{point(value,"toX");point(value,"toY")};"type"->require((value["text"] as? JsonPrimitive)?.takeIf{it.isString}?.content?.length?.let{it<=4000}==true&&(value["pressEnter"] as? JsonPrimitive)?.takeUnless{it.isString}?.booleanOrNull!=null);"scroll"->require(text(value,"direction") in setOf("up","down","left","right")&&(value["amount"] as? JsonPrimitive)?.takeUnless{it.isString}?.intOrNull?.let{it in 1..10}==true);"shortcut"->require(Regex("[A-Za-z0-9_+ -]{1,100}").matches(text(value,"keys")))}
        }
    }
}
