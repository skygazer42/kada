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
    check(CloudManagementCommand.inputKind(JsonObject(uploadInput+mapOf("bytes" to JsonPrimitive(5242881L))))=="phone_upload")
    check(CloudManagementCommand.inputKind(JsonObject(uploadInput+mapOf("bytes" to JsonPrimitive(CloudManagementCommand.PHONE_FILE_MAX_BYTES))))=="phone_upload")
    check(runCatching{CloudManagementCommand.inputKind(JsonObject(uploadInput+mapOf("bytes" to JsonPrimitive(CloudManagementCommand.PHONE_FILE_MAX_BYTES+1))))}.isFailure)
    check(runCatching{CloudManagementCommand.inputKind(JsonObject(uploadInput+mapOf("name" to JsonPrimitive("../another.bin"))))}.isFailure)
    check(runCatching{upload.phoneContentPath("another")}.isFailure)
    check(upload.phonePartPath(work,1048576L)=="/remote/api/cloud-management/$scope/phone-uploads/$work/parts/1048576")
    check(upload.phoneCommitPath(work)=="/remote/api/cloud-management/$scope/phone-uploads/$work/commit")
    check(runCatching{upload.phonePartPath(work,1L)}.isFailure)
    check(runCatching{upload.phonePartPath(work,-1048576L)}.isFailure)
    check(runCatching{upload.phonePartPath("another",0L)}.isFailure)
    val largeInput=JsonObject(uploadInput+mapOf("bytes" to JsonPrimitive(CloudManagementCommand.PHONE_FILE_MAX_BYTES)))
    val largeUpload=upload.copy(body=JsonObject(uploadBody+mapOf("input" to largeInput)),preview=JsonObject(uploadPreview+mapOf("input" to largeInput)))
    val waitingResult=requireNotNull(largeUpload.result(waiting));check(largeUpload.phoneReceivedBytes(waitingResult)==0L)
    check(largeUpload.phoneReceivedBytes(JsonObject(waitingResult+mapOf("receivedBytes" to JsonPrimitive(1048576L))))==1048576L)
    check(largeUpload.phoneReceivedBytes(JsonObject(waitingResult+mapOf("receivedBytes" to JsonPrimitive(CloudManagementCommand.PHONE_FILE_MAX_BYTES))))==CloudManagementCommand.PHONE_FILE_MAX_BYTES)
    for(bad in listOf(JsonPrimitive(1L),JsonPrimitive(-1L),JsonPrimitive("1048576"),JsonPrimitive(CloudManagementCommand.PHONE_FILE_MAX_BYTES+1))){check(runCatching{largeUpload.result(JsonObject(waiting+mapOf("result" to JsonObject(waitingResult+mapOf("receivedBytes" to bad)))))}.isFailure)}
    val downloadInput=buildJsonObject{put("kind","phone_download");put("path","/tmp/original.bin");put("name","original.bin")}
    val download=upload.copy(kind="phone_download",body=JsonObject(uploadBody+mapOf("input" to downloadInput)),preview=JsonObject(uploadPreview+mapOf("kind" to JsonPrimitive("phone_download"),"input" to downloadInput)))
    val file=buildJsonObject{put("name","original.bin");put("bytes",CloudManagementCommand.PHONE_FILE_MAX_BYTES);put("sha256","e".repeat(64));put("href",download.phoneFilePath(work))}
    val snapshot=buildJsonObject{put("id",work);put("status","complete");put("file",file)}
    check(download.phoneFile(snapshot)==file)
    check(download.phoneFilePartPath(work,0L)=="/remote/api/cloud-management/$scope/phone-files/$work/parts/0")
    check(runCatching{download.phoneFilePartPath(work,7L)}.isFailure)
    val headers=mapOf("X-Kada-SHA256" to "f".repeat(64),"X-Kada-File-SHA256" to "e".repeat(64),"X-Kada-File-Bytes" to CloudManagementCommand.PHONE_FILE_MAX_BYTES.toString(),"X-Kada-Offset" to "0","X-Kada-Next-Offset" to "1048576")
    check(download.phonePartNext(snapshot,0L,1048576,"f".repeat(64),headers)==1048576L)
    for((name,value) in listOf("X-Kada-SHA256" to "d".repeat(64),"X-Kada-File-SHA256" to "d".repeat(64),"X-Kada-File-Bytes" to "1","X-Kada-Offset" to "1","X-Kada-Next-Offset" to "1048577")){check(runCatching{download.phonePartNext(snapshot,0L,1048576,"f".repeat(64),headers+mapOf(name to value))}.isFailure)}
    check(runCatching{download.phonePartNext(snapshot,0L,1048575,"f".repeat(64),headers)}.isFailure)
    check(runCatching{download.phoneFile(JsonObject(snapshot+mapOf("file" to JsonObject(file+mapOf("href" to JsonPrimitive("https://another.invalid/file"))))))}.isFailure)
    val emptySha="e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    val emptySnapshot=JsonObject(snapshot+mapOf("file" to JsonObject(file+mapOf("bytes" to JsonPrimitive(0),"sha256" to JsonPrimitive(emptySha)))))
    val emptyHeaders=mapOf("X-Kada-SHA256" to emptySha,"X-Kada-File-SHA256" to emptySha,"X-Kada-File-Bytes" to "0","X-Kada-Offset" to "0","X-Kada-Next-Offset" to "0")
    check(download.phonePartNext(emptySnapshot,0L,0,emptySha,emptyHeaders)==0L)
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
