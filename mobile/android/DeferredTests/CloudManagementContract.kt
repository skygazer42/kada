package app.kada.mobile.deferred

import app.kada.mobile.core.CloudManagementCommand
import kotlinx.serialization.json.*

// Deferred source only: run after the user explicitly opens the testing phase.
fun cloudManagementContractAssertions(){
    val scope="a".repeat(64);val work="b".repeat(64)
    val input=buildJsonObject{put("kind","exec");put("command","printf original");put("background",true)}
    val body=buildJsonObject{put("requestId","original-request");put("revision",1);put("previewDigest","c".repeat(64));put("input",input)}
    val preview=buildJsonObject{put("scopeId",scope);put("kind","exec");put("revision",1);put("previewDigest","c".repeat(64));put("input",input);put("target",buildJsonObject{put("machineId","original-machine")});put("effects",JsonArray(listOf(JsonPrimitive("Run this original command"))));put("activeWork",JsonArray(emptyList()))}
    val command=CloudManagementCommand("computer","account","device","d".repeat(64),scope,"exec","original-request",body,preview)
    fun envelope(status:String)=buildJsonObject{put("scopeId",scope);put("kind","exec");put("requestId","original-request");put("result",buildJsonObject{put("id",work);put("status",status);put("stdout","original output")})}
    check(!command.terminal(requireNotNull(command.result(envelope("unknown")))))
    check(!command.terminal(requireNotNull(command.result(envelope("running")))))
    check(command.terminal(requireNotNull(command.result(envelope("finished")))))
    val empty=JsonObject(envelope("running")+mapOf("result" to JsonNull));check(command.result(empty)==null)
    check(runCatching{command.result(JsonObject(envelope("finished")+mapOf("requestId" to JsonPrimitive("another-request"))))}.isFailure)
    check(runCatching{command.result(JsonObject(envelope("finished")+mapOf("scopeId" to JsonPrimitive("e".repeat(64))))) }.isFailure)
    check(runCatching{CloudManagementCommand.inputKind(JsonObject(input+mapOf("background" to JsonPrimitive(false))))}.isFailure)
    check(runCatching{CloudManagementCommand.inputKind(JsonObject(input+mapOf("provider" to JsonPrimitive("another"))))}.isFailure)
    check(runCatching{CloudManagementCommand.inputKind(buildJsonObject{put("kind","copy_to_computer");put("from","../private");put("path","/tmp/original")})}.isFailure)
    check(runCatching{CloudManagementCommand.inputKind(buildJsonObject{put("kind","copy_from_computer");put("path","/home/user/.ssh/id_rsa");put("to","result.txt")})}.isFailure)
    check(command.workPath(work)=="/remote/api/cloud-management/$scope/work/$work/status")
    check(runCatching{command.workResult(buildJsonObject{put("scopeId",scope);put("id",work);put("result",buildJsonObject{put("id","f".repeat(64));put("status","finished")})},work)}.isFailure)
    val uploadInput=buildJsonObject{put("kind","phone_upload");put("path","/tmp/original.bin");put("name","original.bin");put("bytes",0);put("sha256","e".repeat(64))}
    val uploadBody=JsonObject(body+mapOf("input" to uploadInput))
    val uploadPreview=JsonObject(preview+mapOf("kind" to JsonPrimitive("phone_upload"),"input" to uploadInput))
    val upload=CloudManagementCommand("computer","account","device","d".repeat(64),scope,"phone_upload","original-request",uploadBody,uploadPreview)
    val waiting=buildJsonObject{put("scopeId",scope);put("kind","phone_upload");put("requestId","original-request");put("result",buildJsonObject{put("id",work);put("status","awaiting_content")})}
    check(!upload.terminal(requireNotNull(upload.result(waiting))))
    check(upload.phoneContentPath(work)=="/remote/api/cloud-management/$scope/phone-uploads/$work/content")
    check(runCatching{CloudManagementCommand.inputKind(JsonObject(uploadInput+mapOf("bytes" to JsonPrimitive(5242881))))}.isFailure)
    check(runCatching{CloudManagementCommand.inputKind(JsonObject(uploadInput+mapOf("name" to JsonPrimitive("../another.bin"))))}.isFailure)
    check(runCatching{upload.phoneContentPath("another")}.isFailure)
    val recoveryInput=buildJsonObject{put("kind","rebind");put("machineId","bx_23456789")}
    val recoveryBody=JsonObject(body+mapOf("input" to recoveryInput))
    val recoveryPreview=JsonObject(preview+mapOf("kind" to JsonPrimitive("rebind"),"input" to recoveryInput,"account" to JsonNull,"before" to JsonNull,"proof" to JsonPrimitive("original-id"),"rename" to JsonNull,"operationId" to JsonNull))
    val recovery=CloudManagementCommand("computer","account","device","d".repeat(64),scope,"rebind","original-request",recoveryBody,recoveryPreview)
    check(recovery.path=="/remote/api/cloud-management/$scope/recovery/apply")
    check(recovery.copy(action="resume").body==recovery.body)
    check(recovery.copy(action="stop").path=="/remote/api/cloud-management/$scope/recovery/stop")
    check(runCatching{recovery.copy(action="delete")}.isFailure)
    check(runCatching{CloudManagementCommand.inputKind(buildJsonObject{put("kind","release-local");put("machineId","bx_23456789");put("acknowledgeUnconfirmed",false);put("reason","original reason")})}.isFailure)
}
