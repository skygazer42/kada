// Deferred source only. Do not attach or execute until the user requests validation.
package app.kada.mobile.deferred

import app.kada.mobile.core.*
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*

fun sharedLibraryContractAssertions(){
    val host=PortalHost(Computer("AAAAAAAAAAAAAAAAAAAAAA","Synthetic","a".repeat(43),"b".repeat(43),listOf("https://computer.invalid"),null),"https://computer.invalid","SYNTHETIC_PRIVATE_TOKEN_62","member","phone")
    val page="11111111-1111-4111-8111-111111111111",pairing="a".repeat(64),request="original-page-data"
    val command=SharedLibraryCommand(host.computer.id,host.accountId,host.deviceId,pairing,"page-data",page,request,buildJsonObject{put("requestId",request);put("revision",4);put("version",2);put("generation",page);put("value",buildJsonObject{put("title","未发出的草稿")})})
    val saved=Json.encodeToString(command);check(!saved.contains(host.token));check(Json.decodeFromString<SharedLibraryCommand>(saved)==command)
    val receipt=buildJsonObject{put("id",page);put("kind","page-data");put("requestId",request);put("result",buildJsonObject{put("revision",5)})}
    check(command.acceptsReceipt(receipt));check(!command.acceptsReceipt(buildJsonObject{receipt.forEach{(key,value)->put(key,value)};put("requestId","different-request")}))
    check(!command.belongs(host,buildJsonObject{put("accountId","member");put("deviceId","phone");put("pairingId","b".repeat(64))}))
    val cancel=command.copy(kind="template-cancel",resourceId="c".repeat(64),body=buildJsonObject{put("requestId",request);put("revision",3)})
    check(!cancel.accepts(buildJsonObject{put("id","c".repeat(64));put("revision",4);put("status","cancelled")}))
    check(SharedLibraryCommand.preview(host,"https://computer.invalid/remote/page-preview/"+"a".repeat(32),5000,1000).host=="computer.invalid")
    check(runCatching{SharedLibraryCommand.preview(host,"https://other.invalid/remote/page-preview/"+"a".repeat(32),5000,1000)}.isFailure)
    check(runCatching{SharedLibraryCommand.preview(host,"https://computer.invalid/remote/page-preview/"+"a".repeat(32)+"?token=private",5000,1000)}.isFailure)
}
