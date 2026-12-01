// Deferred source only. Never compile, attach or run before the user requests validation.
package app.kada.mobile.deferred

import app.kada.mobile.core.*
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*

fun teamSettingsContractAssertions(){
    val host=PortalHost(Computer("AAAAAAAAAAAAAAAAAAAAAA","Synthetic","a".repeat(43),"b".repeat(43),listOf("https://computer.invalid"),null),"https://computer.invalid","SYNTHETIC_PRIVATE_TOKEN_70","account","phone")
    val team="11111111-1111-4111-8111-111111111111";val first="22222222-2222-4222-8222-222222222222";val second="33333333-3333-4333-8333-333333333333";val project="b".repeat(64);val pairing="a".repeat(64);val request="original_team_update"
    val members=JsonArray(listOf(buildJsonObject{put("id",first);put("revision",3)},buildJsonObject{put("id",second);put("revision",5)}))
    val body=buildJsonObject{put("requestId",request);put("revision",4);put("title","Original team");put("members",members)}
    val command=TeamSettingsCommand(host.computer.id,host.accountId,host.deviceId,pairing,project,"update",request,body,team)
    val encoded=Json.encodeToString(command);check(!encoded.contains(host.token));check(Json.decodeFromString<TeamSettingsCommand>(encoded)==command)
    val ack=buildJsonObject{put("projectId",project);put("kind","update");put("requestId",request);put("id",team);put("title","Original team");put("revision",5);put("members",members)}
    check(command.accepts(ack));check(!command.accepts(buildJsonObject{ack.forEach{(key,value)->put(key,value)};put("members",JsonArray(members.reversed()))}))
    val receipt=buildJsonObject{put("projectId",project);put("kind","update");put("requestId",request);put("teamId",team);put("result",buildJsonObject{put("id",team);put("revision",4);put("recorded",true)})}
    check(command.acceptsReceipt(receipt));check(!command.acceptsReceipt(buildJsonObject{receipt.forEach{(key,value)->put(key,value)};put("requestId","other_request")}))
    check(command.query()["body"]==body);check(command.method=="PATCH");check(!command.belongs(host,buildJsonObject{put("accountId","account");put("deviceId","phone");put("pairingId","c".repeat(64))}))
    check(runCatching{command.copy(body=buildJsonObject{body.forEach{(key,value)->put(key,value)};put("members",JsonArray(listOf(members[0],members[0])))})}.isFailure)
    check(runCatching{command.copy(body=buildJsonObject{body.forEach{(key,value)->put(key,value)};put("budget",100)})}.isFailure)
}
