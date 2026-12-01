// Deferred source only. Do not compile, attach or execute until the user asks to validate.
package app.kada.mobile.deferred

import app.kada.mobile.core.*
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*

fun organizationGuestContractAssertions(){
    val host=PortalHost(Computer("AAAAAAAAAAAAAAAAAAAAAA","Synthetic","a".repeat(43),"b".repeat(43),listOf("https://computer.invalid"),null),"https://computer.invalid","SYNTHETIC_PRIVATE_TOKEN_68","owner","phone")
    val org="11111111-1111-4111-8111-111111111111";val resource="22222222-2222-4222-8222-222222222222";val join="33333333-3333-4333-8333-333333333333";val pairing="a".repeat(64)
    val access=buildJsonObject{put("role","viewer");put("files",true)}
    val selected=buildJsonObject{put("scope","shared-threads");put("resourceId",resource);put("access",access)}
    val body=buildJsonObject{put("action","invite-guest");put("requestId","original_guest_invite");put("revision",7);put("accountId","outside");put("expiresAt",1000);put("accessExpiresAt",2000);put("resources",JsonArray(listOf(selected)))}
    val command=OrganizationCommand(host.computer.id,host.accountId,host.deviceId,pairing,org,"Original scoped guest invitation",body)
    val saved=Json.encodeToString(command);check(!saved.contains(host.token));check(Json.decodeFromString<OrganizationCommand>(saved)==command)
    val acknowledged=buildJsonObject{put("id",org);put("revision",8);put("invitation",buildJsonObject{put("id",join);put("accountId","outside");put("kind","guest");put("expiresAt",1000);put("guest",buildJsonObject{put("expiresAt",2000);put("resources",JsonArray(listOf(selected)))})})}
    check(command.accepts(acknowledged));check(!command.accepts(buildJsonObject{put("id",org);put("revision",8)}))
    check(runCatching{command.copy(body=buildJsonObject{body.forEach{(key,value)->put(key,value)};put("resources",JsonArray(listOf(selected,selected)))})}.isFailure)
    val revoke=command.copy(body=buildJsonObject{put("action","revoke-guest");put("revision",8);put("requestId","original_revoke");put("accountId","outside");put("joinId",join)})
    check(revoke.accepts(buildJsonObject{put("id",org);put("revision",9);put("accountId","outside");put("joinId",join);put("revoked",true)}));check(!revoke.accepts(buildJsonObject{put("id",org);put("revision",9);put("revoked",true)}))
}
