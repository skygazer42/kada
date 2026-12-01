// Deferred assertions only. Not connected to app startup or executed until native validation is requested.
package app.kada.mobile.deferred

import app.kada.mobile.core.*
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*

fun organizationContractAssertions() {
    val host=PortalHost(Computer("AAAAAAAAAAAAAAAAAAAAAA","Synthetic", "a".repeat(43),"b".repeat(43),listOf("https://computer.invalid"),null),"https://computer.invalid","SYNTHETIC_PRIVATE_TOKEN_37","owner","phone")
    val org="11111111-1111-4111-8111-111111111111",project="22222222-2222-4222-8222-222222222222",pairing="a".repeat(64)
    val body=buildJsonObject{put("action","rename-project");put("name","Original request");put("revision",7);put("projectId",project);put("projectRevision",3);put("requestId","original-native-request")}
    val original=OrganizationCommand(host.computer.id,host.accountId,host.deviceId,pairing,org,"Rename original project",body)
    val saved=Json.encodeToString(original);check(!saved.contains(host.token));check(Json.decodeFromString<OrganizationCommand>(saved)==original)
    val session=buildJsonObject{put("accountId","owner");put("deviceId","phone");put("pairingId",pairing)}
    check(original.belongs(host,session));check(!original.belongs(host.copy(accountId="another"),session));check(!original.belongs(host,buildJsonObject{put("accountId","owner");put("deviceId","phone");put("pairingId","b".repeat(64))}))
    val result=buildJsonObject{put("id",org);put("revision",8);put("projectId",project);put("projectRevision",4)};check(original.accepts(result));check(!original.accepts(buildJsonObject{put("id",org);put("revision",7);put("projectId",project);put("projectRevision",4)}))
    check(runCatching{original.copy(body=buildJsonObject{put("action","register-resource");put("revision",7);put("requestId","unallowed-host-action")})}.isFailure)
}
