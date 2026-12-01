// Deferred source only. Do not execute before user-requested native validation.
package app.kada.mobile.deferred

import app.kada.mobile.core.*
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*

fun nativeVoiceTargetContractAssertions(){
    val host=PortalHost(Computer("AAAAAAAAAAAAAAAAAAAAAA","Synthetic","a".repeat(43),"b".repeat(43),listOf("https://computer.invalid"),null),"https://computer.invalid","SYNTHETIC_PRIVATE_TOKEN_71","member","phone")
    val room="11111111-1111-4111-8111-111111111111",member="22222222-2222-4222-8222-222222222222",call="33333333-3333-4333-8333-333333333333",pairing="a".repeat(64)
    val target=VoiceCallTarget("room",room,"Original team/member",4,member,7)
    val command=VoiceCallStartCommand(host.computer.id,host.accountId,host.deviceId,pairing,call,target,target.startBody())
    val saved=Json.encodeToString(command);check(!saved.contains(host.token));check(Json.decodeFromString<VoiceCallStartCommand>(saved)==command)
    check(command.path=="/remote/api/shared-rooms/$room/voice-calls/$call/start")
    check(target.matchesWire(target.startBody().getValue("target").jsonObject));check(!target.sameScope(target.copy(memberRevision=8)))
    check(runCatching{command.copy(body=buildJsonObject{put("target",target.startBody().getValue("target"));put("budget",1)})}.isFailure)
    check(!command.belongs(host,buildJsonObject{put("accountId","member");put("deviceId","phone");put("pairingId","b".repeat(64))}))
    check(VoiceCallTarget("chat",room,"Original private").startBody().isEmpty())
}
