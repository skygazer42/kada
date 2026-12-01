// Deferred source only. Do not compile, attach or execute until user requests validation.
package app.kada.mobile.deferred

import app.kada.mobile.core.*
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*

fun assistantSettingsContractAssertions(){
    val host=PortalHost(Computer("AAAAAAAAAAAAAAAAAAAAAA","Synthetic","a".repeat(43),"b".repeat(43),listOf("https://computer.invalid"),null),"https://computer.invalid","SYNTHETIC_PRIVATE_TOKEN_66","member","phone")
    val project="b".repeat(64);val pairing="a".repeat(64);val role="11111111-1111-4111-8111-111111111111";val request="original-setting-change"
    val command=AssistantSettingsCommand(host.computer.id,host.accountId,host.deviceId,pairing,project,"update",request,buildJsonObject{put("requestId",request);put("revision",4);put("description","原修改")},role)
    val saved=Json.encodeToString(command);check(!saved.contains(host.token));check(Json.decodeFromString<AssistantSettingsCommand>(saved)==command)
    val receipt=buildJsonObject{put("projectId",project);put("kind","update");put("requestId",request);put("roleId",role);put("result",buildJsonObject{put("id",role);put("revision",5);put("recorded",true)})}
    check(command.acceptsReceipt(receipt));check(command.acceptsReceipt(buildJsonObject{receipt.forEach{(key,value)->put(key,value)};put("result",buildJsonObject{put("id",role);put("revision",4);put("recorded",true)})}))
    check(!command.acceptsReceipt(buildJsonObject{receipt.forEach{(key,value)->put(key,value)};put("requestId","other")}));check(!command.acceptsReceipt(buildJsonObject{receipt.forEach{(key,value)->put(key,value)};put("projectId","c".repeat(64))}))
    check(command.query().getValue("body")==command.body);check(command.method=="PATCH");check(!command.belongs(host,buildJsonObject{put("accountId","member");put("deviceId","phone");put("pairingId","d".repeat(64))}))
    check(runCatching{command.copy(body=buildJsonObject{put("requestId",request);put("revision",4);put("workspace","C:/other");put("tools",JsonArray(emptyList()))})}.isFailure)
    val created=command.copy(kind="create",roleId=null,body=buildJsonObject{put("requestId",request);put("name","New original assistant");put("instructions","Original requested purpose");put("model",JsonNull);put("tools",JsonArray(emptyList()))})
    check(created.method=="POST"&&created.path=="/remote/api/assistant-projects/$project/roles")
}
