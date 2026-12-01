package app.kada.mobile.core

import java.security.SecureRandom
import java.util.Base64
import kotlinx.serialization.json.*

// Original Codync Ed25519 verification and pinned native host key; software identity, not hardware attestation.
object DesktopHostProof{
    fun nonce()=ByteArray(32).also{SecureRandom().nextBytes(it)}.let{Base64.getUrlEncoder().withoutPadding().encodeToString(it)}
    fun verify(host:PortalHost,scopeId:String,driverKey:String,nonce:String,response:JsonObject,previousSession:String?=null):String{
        fun text(value:JsonObject,key:String)=(value[key] as? JsonPrimitive)?.takeIf{it.isString}?.content.orEmpty()
        require(text(response,"computerId")==host.computer.id&&text(response,"signKey")==host.computer.signKey)
        val encoded=text(response,"payload");require(encoded.length<=8192);val payload=Base64.getDecoder().decode(encoded);require(payload.size<=4096)
        val key=Base64.getUrlDecoder().decode(host.computer.signKey);val signature=Base64.getUrlDecoder().decode(text(response,"signature"));require(key.size==32&&signature.size==64&&RelayCrypto.computerId(key)==host.computer.id&&RelayCrypto.verify(key,payload,signature)){"原桌面宿主签名不匹配。"}
        val value=Json.parseToJsonElement(payload.decodeToString()).jsonObject
        require(value.keys==setOf("version","type","computerId","scopeId","driverKey","deviceId","sessionId","physicalSession","nonce","issuedAt","expiresAt"))
        val issued=(value["issuedAt"] as? JsonPrimitive)?.takeUnless{it.isString}?.longOrNull;val expires=(value["expiresAt"] as? JsonPrimitive)?.takeUnless{it.isString}?.longOrNull;val now=System.currentTimeMillis();val session=text(value,"physicalSession")
        require(value["version"]==JsonPrimitive(1)&&text(value,"type")=="kada/system-desktop-host/v1"&&text(value,"computerId")==host.computer.id&&text(value,"scopeId")==scopeId&&text(value,"driverKey")==driverKey&&text(value,"nonce")==nonce&&issued!=null&&expires!=null&&issued<=now+5000&&expires>now&&expires-issued in 1L..30000L&&Regex("win-[a-f0-9]{64}").matches(session)&&(previousSession==null||session==previousSession)){"原桌面宿主、驱动、会话或挑战已变化；停止接管。"}
        return session
    }
}
