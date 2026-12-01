// Deferred source only. Do not attach or execute until the user requests validation.
package app.kada.mobile.deferred

import app.kada.mobile.core.*
import kotlinx.serialization.json.*

fun pageDataMergeContractAssertions(){
    val id="11111111-1111-4111-8111-111111111111";val snapshot=buildJsonObject{put("revision",2);put("version",1);put("generation",id);put("baseToken","a".repeat(43));put("value",buildJsonObject{put("a",1);put("b",1)})};val local=buildJsonObject{put("a",2);put("b",1)}
    val input=PageDataMerge.previewInput(snapshot,local);val plan=buildJsonObject{put("revision",3);put("version",1);put("generation",id);put("previewToken","b".repeat(43));put("conflicts",JsonArray(emptyList()));put("unresolved",JsonArray(emptyList()));put("value",buildJsonObject{put("a",2);put("b",2)})}
    val fields=PageDataMerge.commitFields(input,plan);val body=buildJsonObject{fields.forEach{(key,value)->put(key,value)};put("requestId","original-merge")};PageDataMerge.validateCommit(body)
    check(body["revision"]==JsonPrimitive(3));check(body["base"]?.jsonObject?.get("revision")==JsonPrimitive(2));check(PageDataMerge.matchesDraft(body,snapshot,local))
    check(!PageDataMerge.matchesDraft(body,snapshot,buildJsonObject{put("a",99)}));check(runCatching{PageDataMerge.validatePreview(input,buildJsonObject{plan.forEach{(key,value)->put(key,value)};put("generation","22222222-2222-4222-8222-222222222222")})}.isFailure)
    val host=PortalHost(Computer("AAAAAAAAAAAAAAAAAAAAAA","Synthetic","a".repeat(43),"b".repeat(43),listOf("https://computer.invalid"),null),"https://computer.invalid","SYNTHETIC_PRIVATE_81","owner","phone")
    val command=SharedLibraryCommand(host.computer.id,host.accountId,host.deviceId,"c".repeat(64),"page-data",id,"original-merge",body)
    check(command.accepts(buildJsonObject{put("pageId",id);put("kind","page-data");put("requestId","original-merge");put("revision",4)}));check(!command.accepts(buildJsonObject{put("pageId",id);put("kind","page-data");put("requestId","other");put("revision",4)}))
    check(command.acceptsReceipt(buildJsonObject{put("id",id);put("kind","page-data");put("requestId","original-merge");put("result",buildJsonObject{put("revision",4)})}))
    check(runCatching{command.copy(body=buildJsonObject{body.forEach{(key,value)->put(key,value)};put("mode","merge-preview")})}.isFailure)
}
