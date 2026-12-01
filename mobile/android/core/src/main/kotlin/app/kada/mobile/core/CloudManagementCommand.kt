package app.kada.mobile.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*

// Original Boat lifecycle/process/file records adapted to Codync native paired commands and secure drafts.
// Source/license: third_party/OpenMausBot/NATIVE-CLOUD-MANAGEMENT-SOURCES.json.
@Serializable data class CloudManagementCommand(
    val computerId:String,val accountId:String,val deviceId:String,val pairingId:String,
    val scopeId:String,val kind:String,val requestId:String,val body:JsonObject,val preview:JsonObject,val version:Int=1,val action:String="apply",
){
    init{
        require(version==1&&computerId.isNotEmpty()&&accountId.isNotEmpty()&&deviceId.isNotEmpty())
        require(hash.matches(pairingId)&&hash.matches(scopeId)&&request.matches(requestId))
        require(body.keys==setOf("requestId","revision","previewDigest","input")&&body.toString().toByteArray().size<=16384)
        require(body.text("requestId")==requestId&&revision(body["revision"])&&hash.matches(body.text("previewDigest")))
        require(inputKind(body.getValue("input").jsonObject)==kind)
        require(action in (if(isRecovery)setOf("apply","resume","stop") else setOf("apply")))
        CloudManagementCommand.preview(scopeId,body.getValue("input").jsonObject,preview)
        require(preview["revision"]==body["revision"]&&preview["previewDigest"]==body["previewDigest"])
    }
    val isRecovery get()=kind in setOf("rebind","adopt-create","reconcile","release-local")
    val path get()="/remote/api/cloud-management/$scopeId/"+(if(isRecovery)"recovery/$action" else "apply")
    val receiptPath get()="/remote/api/cloud-management/$scopeId/"+(if(isRecovery)"recovery/receipts" else "receipts")
    fun phoneContentPath(id:String):String{require(kind=="phone_upload"&&hash.matches(id));return "/remote/api/cloud-management/$scopeId/phone-uploads/$id/content"}
    fun phonePartPath(id:String,offset:Long):String{require(kind=="phone_upload"&&hash.matches(id)&&phoneOffset(offset));return "/remote/api/cloud-management/$scopeId/phone-uploads/$id/parts/$offset"}
    fun phoneCommitPath(id:String):String{require(kind=="phone_upload"&&hash.matches(id));return "/remote/api/cloud-management/$scopeId/phone-uploads/$id/commit"}
    fun phoneCancelPath(id:String):String{require(kind=="phone_upload"&&hash.matches(id));return "/remote/api/cloud-management/$scopeId/phone-uploads/$id/cancel"}
    fun phoneFilePath(id:String):String{require(kind=="phone_download"&&hash.matches(id));return "/remote/api/cloud-management/$scopeId/phone-files/$id"}
    fun phoneFilePartPath(id:String,offset:Long):String{require(kind=="phone_download"&&hash.matches(id)&&phoneOffset(offset));return "/remote/api/cloud-management/$scopeId/phone-files/$id/parts/$offset"}
    fun workPath(id:String):String{require(kind=="exec"&&hash.matches(id));return "/remote/api/cloud-management/$scopeId/work/$id/status"}
    fun belongs(host:PortalHost,session:JsonObject)=host.computer.id==computerId&&host.accountId==accountId&&host.deviceId==deviceId&&session.text("accountId")==accountId&&session.text("deviceId")==deviceId&&session.text("pairingId")==pairingId
    fun result(value:JsonObject):JsonObject?{
        require(value.text("scopeId")==scopeId&&value.text("kind")==kind&&value.text("requestId")==requestId){"原管理回执身份不匹配，保留原请求。"}
        val result=value.getValue("result");if(result is JsonNull)return null
        return checkedResult(result.jsonObject)
    }
    fun workResult(value:JsonObject,id:String):JsonObject?{
        require(kind=="exec"&&hash.matches(id)&&value.text("scopeId")==scopeId&&value.text("id")==id){"原工作身份不匹配。"}
        val result=value.getValue("result");if(result is JsonNull)return null
        return checkedResult(result.jsonObject).also{require(it.text("id")==id){"原工作 ID 已变化，保留原记录。"}}
    }
    private fun checkedResult(value:JsonObject):JsonObject{
        val statuses=when(kind){"exec"->setOf("running","finished","unknown","lost","refused");"phone_upload"->setOf("awaiting_content","complete","unknown","refused","lost");"copy_to_computer","copy_from_computer","phone_download"->setOf("complete","unknown","refused","lost");"rebind","adopt-create","reconcile","release-local"->setOf("pending","unknown","complete","refused","cancelled");else->setOf("pending","unknown","complete","refused")}
        require(hash.matches(value.text("id"))&&value.text("status") in statuses){"原管理结果不可读，保留原请求。"};if(kind=="phone_upload")phoneReceivedBytes(value);return value
    }
    fun phoneReceivedBytes(value:JsonObject):Long{
        require(kind=="phone_upload");val total=body.getValue("input").jsonObject.getValue("bytes").jsonPrimitive.long
        val raw=value["receivedBytes"]?:return 0L;val received=(raw as? JsonPrimitive)?.takeUnless{it.isString}?.longOrNull
        require(received!=null&&received in 0L..total&&(received==total||received%PHONE_CHUNK_BYTES==0L)){"原上传进度不可读，保留原请求。"};return received
    }
    fun resolvedByRecovery(result:JsonObject)=kind in setOf("create","start","stop","delete")&&(result["resolvedByRecovery"] as? JsonPrimitive)?.let{!it.isString&&it.booleanOrNull==true}==true&&hash.matches(result.text("recoveryId"))&&result.text("recoveryDisposition") in setOf("bound-existing","observed-complete","cancelled-before-send","released-unknown")
    fun terminal(result:JsonObject)=result.text("status") in setOf("complete","finished","refused","lost","cancelled")||resolvedByRecovery(result)
    fun phoneFile(value:JsonObject):JsonObject{
        require(kind=="phone_download"&&checkedResult(value).text("status")=="complete")
        val file=value.getValue("file").jsonObject;val size=file["bytes"] as? JsonPrimitive
        require(file.text("name")==body.getValue("input").jsonObject.text("name")&&safeName(file.text("name"))&&size!=null&&!size.isString&&size.longOrNull?.let{it in 0L..PHONE_FILE_MAX_BYTES}==true&&hash.matches(file.text("sha256"))&&file.text("href")==phoneFilePath(value.text("id"))){"原下载快照身份不可读。"};return file
    }
    fun phonePartNext(value:JsonObject,offset:Long,bytes:Int,sha256:String,headers:Map<String,String>):Long{
        val file=phoneFile(value);val total=file.getValue("bytes").jsonPrimitive.long
        require(phoneOffset(offset)&&offset<=total&&(total==0L||offset<total)&&bytes==minOf(PHONE_CHUNK_BYTES.toLong(),total-offset).toInt()&&hash.matches(sha256)){"原下载分段边界不匹配。"}
        fun header(name:String)=headers.entries.filter{it.key.equals(name,true)}.singleOrNull()?.value
        val next=offset+bytes
        require(header("X-Kada-SHA256")==sha256&&header("X-Kada-File-SHA256")==file.text("sha256")&&header("X-Kada-File-Bytes")==total.toString()&&header("X-Kada-Offset")==offset.toString()&&header("X-Kada-Next-Offset")==next.toString()){"原下载分段摘要、总长度或位置不匹配，未保存手机文件。"};return next
    }
    companion object{
        const val PHONE_FILE_MAX_BYTES=2L*1024*1024*1024
        const val PHONE_CHUNK_BYTES=1024*1024
        private val hash=Regex("[a-f0-9]{64}");private val request=Regex("[A-Za-z0-9_-]{1,100}")
        private val privateNames=setOf(".openmausbot-secrets",".git",".harness",".ssh",".gnupg",".kada-workspace-snapshots",".kada-restore-staging","application-credentials","browser-logins","mcp-oauth","auth.json","credentials.json","harness.config.json","token",".npmrc")
        private fun phoneOffset(value:Long)=value in 0L..PHONE_FILE_MAX_BYTES&&value%PHONE_CHUNK_BYTES==0L
        private fun JsonObject.text(name:String)=(this[name] as? JsonPrimitive)?.takeIf{it.isString}?.content.orEmpty()
        private fun revision(value:JsonElement?)=(value as? JsonPrimitive)?.let{!it.isString&&it.longOrNull?.let{number->number>0&&number<=9007199254740991L}==true}==true
        private fun privatePath(value:String)=value.split('/','\\').any{part->val name=part.lowercase();name in privateNames||name==".env"||name.startsWith(".env.")||Regex(".*\\.(pem|key|p12|pfx)").matches(name)}
        private fun projectPath(value:String)=value.isNotEmpty()&&value.length<=1000&&!value.startsWith('/')&&!value.startsWith('\\')&&value.none{it.code<32||it.code==127||it==':'}&&value.split('/','\\').none{it==".."||it=="."||it.isEmpty()}&&!privatePath(value)
        private fun remotePath(value:String)=value.length<=4096&&(value.startsWith("/home/user/")||value.startsWith("/tmp/"))&&value.none{it.code<32||it.code==127||it=='\\'}&&value.drop(1).split('/').none{it==".."||it=="."||it.isEmpty()}&&!privatePath(value)
        fun safeName(value:String)=value.isNotBlank()&&value==value.trim()&&!value.endsWith('.')&&value.length<=240&&value !in setOf(".","..")&&value.none{it.code<32||it.code==127||it in "<>:\"/\\|?*"}
        fun inputKind(input:JsonObject):String{
            require(input.toString().toByteArray().size<=16384);val kind=input.text("kind")
            when(kind){
                "create"->{require(input.keys==setOf("kind")||input.keys==setOf("kind","ttlSeconds"));input["ttlSeconds"]?.let{value->val ttl=value as? JsonPrimitive;require(ttl!=null&&!ttl.isString&&ttl.longOrNull?.let{it in 300L..28800L}==true)}}
                "start","stop","delete"->require(input.keys==setOf("kind"))
                "exec"->require(input.keys==setOf("kind","command","background")&&input.text("command").length in 1..4000&&(input["background"] as? JsonPrimitive)?.let{!it.isString&&it.booleanOrNull==true}==true)
                "copy_to_computer"->require(input.keys==setOf("kind","from","path")&&projectPath(input.text("from"))&&remotePath(input.text("path")))
                "copy_from_computer"->require(input.keys==setOf("kind","path","to")&&remotePath(input.text("path"))&&projectPath(input.text("to")))
                "phone_upload"->{val bytes=input["bytes"] as? JsonPrimitive;require(input.keys==setOf("kind","path","name","bytes","sha256")&&remotePath(input.text("path"))&&safeName(input.text("name"))&&bytes!=null&&!bytes.isString&&bytes.longOrNull?.let{it in 0L..PHONE_FILE_MAX_BYTES}==true&&hash.matches(input.text("sha256")))}
                "phone_download"->require(input.keys==setOf("kind","path","name")&&remotePath(input.text("path"))&&safeName(input.text("name")))
                "rebind"->require(input.keys==setOf("kind","machineId")&&Regex("(?:bx_[23456789abcdefghjkmnpqrstuvwxyz]{8}|[a-z0-9][a-z0-9-]{0,62})").matches(input.text("machineId")))
                "adopt-create"->{require(input.keys in listOf(setOf("kind","operationId","machineId"),setOf("kind","operationId","machineId","confirmUnproven"))&&hash.matches(input.text("operationId"))&&Regex("(?:bx_[23456789abcdefghjkmnpqrstuvwxyz]{8}|[a-z0-9][a-z0-9-]{0,62})").matches(input.text("machineId")));input["confirmUnproven"]?.let{require(it is JsonPrimitive&&!it.isString&&it.booleanOrNull==true)}}
                "reconcile"->require(input.keys==setOf("kind","operationId")&&hash.matches(input.text("operationId")))
                "release-local"->{require(input.keys.all{it in setOf("kind","operationId","machineId","acknowledgeUnconfirmed","reason")}&&input.text("reason").length in 1..1000&&input.text("reason").isNotBlank()&&(input["acknowledgeUnconfirmed"] as? JsonPrimitive)?.let{!it.isString&&it.booleanOrNull==true}==true);require(input.containsKey("operationId")||input.containsKey("machineId"));input["operationId"]?.let{require(hash.matches(input.text("operationId")))};input["machineId"]?.let{require(Regex("(?:bx_[23456789abcdefghjkmnpqrstuvwxyz]{8}|[a-z0-9][a-z0-9-]{0,62})").matches(input.text("machineId")))}}
                else->error("选择一个原云电脑管理动作。")
            };return kind
        }
        fun previewPath(scopeId:String):String{require(hash.matches(scopeId));return "/remote/api/cloud-management/$scopeId/preview"}
        fun statePath(scopeId:String):String{require(hash.matches(scopeId));return "/remote/api/cloud-management/$scopeId/state"}
        fun preview(scopeId:String,input:JsonObject,value:JsonObject){
            val required=if(input.text("kind") in setOf("rebind","adopt-create","reconcile","release-local"))setOf("target","effects","account","before","proof","rename","operationId") else setOf("target","effects","activeWork")
            require(hash.matches(scopeId)&&value.text("scopeId")==scopeId&&value.text("kind")==inputKind(input)&&value["input"]==input&&revision(value["revision"])&&hash.matches(value.text("previewDigest"))&&value.keys.containsAll(required)){"原预览目标或输入未匹配。"}
        }
    }
}
