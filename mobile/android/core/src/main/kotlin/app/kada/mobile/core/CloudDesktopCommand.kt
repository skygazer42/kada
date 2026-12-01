package app.kada.mobile.core

import java.net.URI
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*

// OpenMaus exact desktop target/lease adapted to original native paired commands.
// Fixed source/license: third_party/OpenMausBot/NATIVE-CLOUD-DESKTOP-SOURCES.json.
@Serializable data class CloudDesktopCommand(val computerId:String,val accountId:String,val deviceId:String,val pairingId:String,val scopeId:String,val kind:String,val requestId:String,val body:JsonObject,val viewId:String?=null,val version:Int=1){
    init{
        require(version==1&&Regex("[a-f0-9]{64}").matches(pairingId)&&Regex("[a-f0-9]{64}").matches(scopeId)&&Regex("[A-Za-z0-9_-]{1,100}").matches(requestId)&&body["requestId"]?.jsonPrimitive?.contentOrNull==requestId&&body.toString().toByteArray().size<=16384)
        if(kind=="open"){require(viewId==null&&body.keys==setOf("requestId","machineId","revision"));require(Regex("(?:bx_[23456789abcdefghjkmnpqrstuvwxyz]{8}|[a-z0-9][a-z0-9-]{0,62})").matches(body["machineId"]?.jsonPrimitive?.contentOrNull.orEmpty()));val revision=body["revision"]?.jsonPrimitive;require(revision?.isString==false&&revision.longOrNull?.let{it>0&&it<=9007199254740991}==true)}
        else require(kind=="close"&&viewId!=null&&Regex("[A-Za-z0-9_-]{43}").matches(viewId)&&body.keys==setOf("requestId"))
    }
    val path get()="/remote/api/cloud-desktops/$scopeId/viewers"+(viewId?.let{"/$it/close"}?:"")
    val receiptPath get()="/remote/api/cloud-desktops/$scopeId/receipts"
    fun belongs(host:PortalHost,session:JsonObject)=host.computer.id==computerId&&host.accountId==accountId&&host.deviceId==deviceId&&session["accountId"]?.jsonPrimitive?.contentOrNull==accountId&&session["deviceId"]?.jsonPrimitive?.contentOrNull==deviceId&&session["pairingId"]?.jsonPrimitive?.contentOrNull==pairingId
    fun matches(value:JsonObject):Boolean{
        if(value["scopeId"]?.jsonPrimitive?.contentOrNull!=scopeId||value["kind"]?.jsonPrimitive?.contentOrNull!=kind||value["requestId"]?.jsonPrimitive?.contentOrNull!=requestId)return false
        val result=value["result"] as? JsonObject?:return false;val id=result["id"]?.jsonPrimitive?.contentOrNull?:return false
        if(!Regex("[A-Za-z0-9_-]{43}").matches(id)||result["held"]?.jsonPrimitive?.booleanOrNull==null)return false
        return if(kind=="open")result["machineId"]==body["machineId"] else id==viewId&&value["viewId"]?.jsonPrimitive?.contentOrNull==viewId
    }
    companion object{
        fun viewer(host:PortalHost,value:String):URI{val source=URI(host.origin);val target=URI(value);require(source.scheme=="https"&&target.scheme=="https"&&source.host.equals(target.host,true)&&(if(source.port==-1)443 else source.port)==(if(target.port==-1)443 else target.port)&&target.rawUserInfo==null&&target.rawQuery==null&&target.rawPath=="/remote/cloud-desktop/viewer"&&Regex("[A-Za-z0-9_-]{43}").matches(target.rawFragment.orEmpty())){"只在原电脑 HTTPS 地址打开一次性桌面票据。"};return target}
    }
}
