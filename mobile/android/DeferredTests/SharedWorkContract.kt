// Deferred assertions only. Not attached or run until native validation is requested.
package app.kada.mobile.deferred

import app.kada.mobile.core.*
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*

fun sharedWorkContractAssertions(){
    val host=PortalHost(Computer("AAAAAAAAAAAAAAAAAAAAAA","Synthetic","a".repeat(43),"b".repeat(43),listOf("https://computer.invalid"),null),"https://computer.invalid","SYNTHETIC_PRIVATE_TOKEN_61","member","phone")
    val resource="11111111-1111-4111-8111-111111111111",run="22222222-2222-4222-8222-222222222222",pairing="a".repeat(64),request="original-work-request"
    val edit=SharedWorkCommand(host.computer.id,host.accountId,host.deviceId,pairing,"item-edit",resource,request,"Edit original card",buildJsonObject{put("revision",4);put("priority","high");put("requestId",request)})
    val saved=Json.encodeToString(edit);check(!saved.contains(host.token));check(Json.decodeFromString<SharedWorkCommand>(saved)==edit)
    check(edit.accepts(buildJsonObject{put("id",resource);put("revision",5);put("requestId",request)}));check(!edit.accepts(buildJsonObject{put("id",run);put("revision",5);put("requestId",request)}))
    val control=SharedWorkCommand(host.computer.id,host.accountId,host.deviceId,pairing,"run-control",resource,request,"Pause original run",buildJsonObject{put("action","pause");put("version","b".repeat(64))},run)
    check(control.accepts(buildJsonObject{put("updated",true);put("taskId",run);put("workItemId",resource)}))
    check(!control.acceptsReceipt(buildJsonObject{put("kind","run-control");put("resourceId",resource);put("runId",run);put("requestId",request);put("result",JsonNull);put("observed",buildJsonObject{put("control","paused")})}))
    check(runCatching{control.copy(body=buildJsonObject{put("action","pause");put("version","b".repeat(64));put("confirmed",true)})}.isFailure)
    check(!edit.belongs(host,buildJsonObject{put("accountId","member");put("deviceId","phone");put("pairingId","c".repeat(64))}))
}
