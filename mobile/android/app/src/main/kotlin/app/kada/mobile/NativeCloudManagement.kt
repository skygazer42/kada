package app.kada.mobile

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import android.net.Uri
import android.provider.OpenableColumns
import android.content.ContentResolver
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.security.MessageDigest
import app.kada.mobile.core.*
import kotlinx.coroutines.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*

private fun JsonObject.cmText(name:String)=(this[name] as? JsonPrimitive)?.takeIf{it.isString}?.content.orEmpty()
private fun JsonObject.cmYes(name:String)=(this[name] as? JsonPrimitive)?.let{!it.isString&&it.booleanOrNull==true}==true
private fun JsonObject.cmCapabilities()=(this["capabilities"] as? JsonArray)?.map{(it as? JsonPrimitive)?.takeIf{it.isString}?.content.orEmpty()}.orEmpty()
private fun cmAction(kind:String)=when(kind){"create"->"创建";"start"->"启动";"stop"->"停止";"delete"->"删除";"exec"->"运行终端命令";"copy_to_computer"->"项目 → 云电脑";"copy_from_computer"->"云电脑 → 项目";"phone_upload"->"手机 → 云电脑";"phone_download"->"云电脑 → 手机";else->kind}
private fun phoneDigest(bytes:ByteArray)=MessageDigest.getInstance("SHA-256").digest(bytes).joinToString(""){"%02x".format(it)}
private fun MessageDigest.phoneHex()=digest().joinToString(""){"%02x".format(it)}
private data class PhoneCachedFile(val file:File,val name:String,val bytes:Long,val sha256:String)
private suspend fun requirePhoneFile(value:PhoneCachedFile)=withContext(Dispatchers.IO){
    require(value.bytes in 0L..CloudManagementCommand.PHONE_FILE_MAX_BYTES&&value.file.isFile&&value.file.length()==value.bytes){"原手机私有缓存已丢失，请重新选择相同文件。"}
    val modified=value.file.lastModified();val hash=MessageDigest.getInstance("SHA-256");var bytes=0L
    FileInputStream(value.file).use{input->val buffer=ByteArray(65536);while(true){currentCoroutineContext().ensureActive();val count=input.read(buffer);if(count<0)break;bytes+=count;require(bytes<=value.bytes){"原手机缓存已变化。"};hash.update(buffer,0,count)}}
    require(bytes==value.bytes&&value.file.length()==value.bytes&&value.file.lastModified()==modified&&hash.phoneHex()==value.sha256){"原手机缓存与原文件摘要不匹配，请重选相同文件。"};modified
}
@Serializable private data class CloudManagementAck(val command:CloudManagementCommand,val response:JsonObject)
private data class PhonePickerTarget(val scopeId:String?,val pending:CloudManagementCommand?)
private data class PhoneSaveTarget(val ack:CloudManagementAck,val cached:PhoneCachedFile)

// Original Boat lifecycle, detached process and streamed file records on Codync native secure drafts.
// Source/license: third_party/OpenMausBot/NATIVE-CLOUD-MANAGEMENT-SOURCES.json.
private class CloudManagementState(val client:PortalClient,val pairingId:String,private val store:DeviceStore,private val scope:CoroutineScope,private val cacheDir:File){
    var directory by mutableStateOf<List<JsonObject>>(emptyList());var scopeId by mutableStateOf<String?>(null);var state by mutableStateOf<JsonObject?>(null)
    var preview by mutableStateOf<JsonObject?>(null);var pending by mutableStateOf<CloudManagementCommand?>(null);var last by mutableStateOf<CloudManagementAck?>(null)
    var busy by mutableStateOf(false);var ready by mutableStateOf(true);var problem by mutableStateOf("");var notice by mutableStateOf("")
    var kind by mutableStateOf("create");var ttl by mutableStateOf("1800");var command by mutableStateOf("");var projectFile by mutableStateOf("");var remoteFile by mutableStateOf("/home/user/")
    var phoneName by mutableStateOf("download.bin");var pickedName by mutableStateOf("");private var phoneContent:PhoneCachedFile?=null
    private val key="cloud-management:${client.host.computer.id}:${client.host.accountId}:${client.host.deviceId}:$pairingId"
    private val uploadCache=File(cacheDir,"cloud-phone-"+phoneDigest(key.toByteArray())+"-upload")
    private var phoneSnapshot:PhoneSaveTarget?=null
    private var active=true;private var job:Job?=null
    val editable get()=active&&ready&&!busy&&pending==null
    init{try{
        store.draft(key).takeIf{it.isNotEmpty()}?.let{pending=Json.decodeFromString<CloudManagementCommand>(it)}
        store.draft("$key:last").takeIf{it.isNotEmpty()}?.let{last=Json.decodeFromString<CloudManagementAck>(it)}
        for(saved in listOfNotNull(pending,last?.command))require(saved.computerId==client.host.computer.id&&saved.accountId==client.host.accountId&&saved.deviceId==client.host.deviceId&&saved.pairingId==pairingId)
        last?.let{ack->val result=requireNotNull(ack.command.result(ack.response));require(ack.command.terminal(result)||pending==ack.command)}
        scopeId=pending?.scopeId
        pending?.takeIf{it.kind=="phone_upload"}?.let{original->if(uploadCache.isFile){val input=original.body.getValue("input").jsonObject;phoneContent=PhoneCachedFile(uploadCache,input.cmText("name"),input.getValue("bytes").jsonPrimitive.long,input.cmText("sha256"));pickedName=input.cmText("name")}}
    }catch(error:Exception){ready=false;problem="原云电脑管理记录不可读，保留记录并停止新请求。"}}
    fun attempt(work:()->Unit){try{work()}catch(error:Exception){problem=error.message?:"原管理输入不可用。"}}
    fun launch(work:suspend()->Unit){if(!active||busy)return;busy=true;problem="";job=scope.launch{try{work()}catch(error:CancellationException){throw error}catch(error:Exception){if(active)problem=error.message?:"原管理结果未确认，保留原请求。"}finally{if(active)busy=false}}}
    private suspend fun session():JsonObject{val value=client.session();require(value.cmText("accountId")==client.host.accountId&&value.cmText("deviceId")==client.host.deviceId&&value.cmText("pairingId")==pairingId){"原电脑、账号、设备或配对已变化，不能改投请求。"};return value}
    private fun capabilities(value:JsonObject):List<String>{val result=value.cmCapabilities();require(result.isNotEmpty()&&result.size==result.toSet().size&&result.all{it in setOf("lifecycle","terminal","files","recovery")});return result}
    suspend fun refresh(){
        session();val rows=client.request("/remote/api/cloud-management").jsonArray.map{it.jsonObject}
        require(rows.map{it.cmText("scopeId")}.let{it.size==it.toSet().size})
        for(row in rows){require(Regex("[a-f0-9]{64}").matches(row.cmText("scopeId"))&&Regex("[a-z][a-z0-9_-]{0,31}").matches(row.cmText("provider"))&&(row["name"] as? JsonPrimitive)?.isString==true&&(row["available"] as? JsonPrimitive)?.let{!it.isString&&it.booleanOrNull!=null}==true);capabilities(row)}
        if(!active)return;directory=rows;val id=scopeId?:return
        if(rows.none{it.cmText("scopeId")==id&&it.cmYes("available")}){state=null;notice="原管理授权已撤回或配置已变化；未决请求仍只能读取原回执。";return}
        val value=client.request(CloudManagementCommand.statePath(id)).jsonObject
        val revision=value["revision"] as? JsonPrimitive
        require(value.cmText("scopeId")==id&&revision!=null&&!revision.isString&&revision.longOrNull?.let{it>0&&it<=9007199254740991L}==true&&value["resource"].let{it is JsonNull||it is JsonObject}&&value["operations"] is JsonArray&&value["work"] is JsonArray);capabilities(value)
        if(active&&scopeId==id)state=value
    }
    fun choose(row:JsonObject){if(!editable||preview!=null)return;scopeId=row.cmText("scopeId");state=null;notice="";kind=when{row.cmCapabilities().contains("lifecycle")->"create";row.cmCapabilities().contains("terminal")->"exec";else->"copy_to_computer"};launch{refresh()}}
    fun change(work:()->Unit){if(editable){preview=null;work()}}
    fun permits(action:String):Boolean{val cap=when(action){"exec"->"terminal";"copy_to_computer","copy_from_computer","phone_upload","phone_download"->"files";else->"lifecycle"};return state?.cmCapabilities()?.contains(cap)==true}
    suspend fun picked(value:PhoneCachedFile){require(ready&&active&&CloudManagementCommand.safeName(value.name)&&value.bytes in 0L..CloudManagementCommand.PHONE_FILE_MAX_BYTES);val waiting=pending
        if(waiting!=null){require(waiting.kind=="phone_upload");val input=waiting.body.getValue("input").jsonObject;require(value.name==input.cmText("name")&&value.bytes==input["bytes"]?.jsonPrimitive?.longOrNull&&value.sha256==input.cmText("sha256")){"请选择原名称、大小和摘要完全相同的文件。"}}
        else{require(kind=="phone_upload");preview=null}
        withContext(Dispatchers.IO){require(value.file.renameTo(uploadCache)){"无法保存原手机私有缓存，请重新选择文件。"}};currentCoroutineContext().ensureActive();require(active&&pending==waiting)
        pickedName=value.name;phoneContent=value.copy(file=uploadCache);notice="原文件已保存到本机私有缓存，尚未向云电脑发送。"
    }
    private fun input()=buildJsonObject{
        put("kind",kind)
        when(kind){
            "create"->put("ttlSeconds",requireNotNull(ttl.trim().toLongOrNull()){"有效期填写 300 到 28800 秒。"})
            "exec"->{put("command",command);put("background",true)}
            "copy_to_computer"->{put("from",projectFile);put("path",remoteFile)}
            "copy_from_computer"->{put("path",remoteFile);put("to",projectFile)}
            "phone_upload"->{val file=requireNotNull(phoneContent){"先选择手机文件。"};put("path",remoteFile);put("name",file.name);put("bytes",file.bytes);put("sha256",file.sha256)}
            "phone_download"->{put("path",remoteFile);put("name",phoneName)}
        }
    }.also{CloudManagementCommand.inputKind(it)}
    fun requestPreview(){attempt{require(editable&&permits(kind));val id=requireNotNull(scopeId);val original=input();launch{
        session();val value=client.request(CloudManagementCommand.previewPath(id),"POST",original).jsonObject;CloudManagementCommand.preview(id,original,value)
        if(active&&scopeId==id)preview=value
    }}}
    private fun intentSlot(command:CloudManagementCommand)="$key:intent:${command.scopeId}:${command.body.cmText("previewDigest")}"
    fun confirmPreview(){attempt{require(editable);val value=requireNotNull(preview);val id=requireNotNull(scopeId);val original=value.getValue("input").jsonObject;CloudManagementCommand.preview(id,original,value)
        val fields=buildJsonObject{put("revision",value.getValue("revision"));put("previewDigest",value.getValue("previewDigest"));put("input",original)}
        val request=store.sendId("$key:intent:$id:${value.cmText("previewDigest")}",fields.toString())
        val command=CloudManagementCommand(client.host.computer.id,client.host.accountId,client.host.deviceId,pairingId,id,original.cmText("kind"),request,buildJsonObject{put("requestId",request);fields.forEach{(name,item)->put(name,item)}},value)
        submit(command)
    }}
    private fun clear(command:CloudManagementCommand){
        if(pending!=command)return
        require(Json.decodeFromString<CloudManagementCommand>(store.draft(key))==command){"原管理日志已变化，不能清除其他请求。"}
        store.finishSendId(intentSlot(command),command.requestId);store.draft(key,"");pending=null
    }
    private suspend fun accept(command:CloudManagementCommand,response:JsonObject){
        val result=command.result(response);currentCoroutineContext().ensureActive();if(!active)return
        if(result==null){notice="没有读到原回执；效果仍未知，保留完整原命令。";return}
        last?.takeIf{it.command==command}?.let{require(it.command.result(it.response)?.cmText("id")==result.cmText("id")){"原操作 ID 已变化，保留原请求。"}}
        val ack=CloudManagementAck(command,response);store.draft("$key:last",Json.encodeToString(ack));last=ack
        if(command.terminal(result)){
            clear(command);notice=if(command.resolvedByRecovery(result))"原动作状态仍为 "+result.cmText("status")+"；已由明确恢复结算："+result.cmText("recoveryDisposition") else when(result.cmText("status")){"complete"->"原操作记录为 complete。";"finished"->"原命令记录为 finished，请查看原退出状态与输出。";"lost"->"原工作已丢失，完成情况未知，没有重启命令。";else->"原请求被拒绝，请查看原错误。"}
            if(command.kind=="phone_upload"){phoneContent=null;pickedName="";withContext(Dispatchers.IO){uploadCache.delete()}}
        }else notice=when(result.cmText("status")){"awaiting_content"->"原宿主已确认收讫 "+command.phoneReceivedBytes(result)+" / "+command.body.getValue("input").jsonObject.getValue("bytes").toString()+" 字节；可续传原文件，或取消尚未提交的原等待。";"running"->"原命令已启动，尚未确认结束；明确读取同一工作状态后继续。";"pending"->"原操作仍为 pending，继续保留同一请求。";else->"原结果仍为 unknown，不能更换目标或另起请求。"+(if(command.kind in listOf("create","start","stop","delete"))" 生命周期未知结果需原宿主恢复页对账。" else "")}
    }
    fun submit(command:CloudManagementCommand){launch{
        require(ready&&(pending==null||pending==command)&&command.pairingId==pairingId&&command.belongs(client.host,session())){"先处理原电脑的未决管理请求。"}
        currentCoroutineContext().ensureActive();require(active);store.draft(key,Json.encodeToString(command));pending=command;scopeId=command.scopeId;preview=null;state=null
        val response=try{client.request(command.path,"POST",command.body).jsonObject}catch(error:PortalHttpError){
            if(error.status !in 400..499||error.status in listOf(408,429))throw error
            val original=client.request(command.receiptPath,"POST",command.body).jsonObject
            if(command.result(original)==null){clear(command);notice="原请求已明确拒绝，原宿主确认没有受理记录；请刷新后重新预览。";throw error}
            original
        }
        accept(command,response);if(active&&pending==command&&command.kind=="phone_upload"&&last?.command==command&&last?.response?.get("result")?.jsonObject?.cmText("status")=="awaiting_content"&&phoneContent!=null)uploadOriginal(command)
        if(active&&pending==null)refresh()
    }}
    fun readReceipt(){val command=pending?:return;launch{require(ready&&command.pairingId==pairingId&&command.belongs(client.host,session()));accept(command,client.request(command.receiptPath,"POST",command.body).jsonObject)}}
    fun readWork(ack:CloudManagementAck){launch{
        require(ready&&last?.command==ack.command&&(pending==null||pending==ack.command)&&ack.command.belongs(client.host,session()))
        val id=requireNotNull(ack.command.result(ack.response)).cmText("id");val value=client.request(ack.command.workPath(id),"POST",buildJsonObject{}).jsonObject
        val result=ack.command.workResult(value,id)
        if(result==null){if(active)notice="原工作状态暂不可读；保留原请求及最后观察结果。";return@launch}
        accept(ack.command,buildJsonObject{put("scopeId",ack.command.scopeId);put("kind",ack.command.kind);put("requestId",ack.command.requestId);put("result",result)})
    }}
    private suspend fun uploadOriginal(command:CloudManagementCommand){
        require(command==pending&&command.kind=="phone_upload"&&command.belongs(client.host,session()))
        val receipt=client.request(command.receiptPath,"POST",command.body).jsonObject;accept(command,receipt);val result=command.result(receipt)?:return
        if(pending!=command||result.cmText("status")!="awaiting_content")return
        val file=requireNotNull(phoneContent){"请重选相同的原文件后明确续传。"};val input=command.body.getValue("input").jsonObject
        require(file.name==input.cmText("name")&&file.bytes==input["bytes"]?.jsonPrimitive?.longOrNull&&file.sha256==input.cmText("sha256")){"文件与保存的原请求不一致。"}
        notice="正在核对原手机私有缓存与完整摘要。";val modified=requirePhoneFile(file);val id=result.cmText("id");var offset=command.phoneReceivedBytes(result)
        while(offset<file.bytes){
            currentCoroutineContext().ensureActive();require(active&&pending==command)
            val bytes=withContext(Dispatchers.IO){require(file.file.length()==file.bytes&&file.file.lastModified()==modified){"原手机缓存已变化。"};RandomAccessFile(file.file,"r").use{source->source.seek(offset);ByteArray(minOf(CloudManagementCommand.PHONE_CHUNK_BYTES.toLong(),file.bytes-offset).toInt()).also{source.readFully(it)}}}
            val reply=client.bytes(command.phonePartPath(id,offset),"POST",bytes,"application/octet-stream",file.name)
            if(reply.status !in 200..299)throw PortalHttpError(reply.status,"原分段未确认，已停止续传；请读取同一原回执后再继续。")
            val response=Json.parseToJsonElement(reply.body.decodeToString()).jsonObject;val accepted=requireNotNull(command.result(response)){"原分段没有可读回执，保留原请求并停止。"};require(accepted.cmText("id")==id){"原上传工作 ID 已变化。"}
            if(accepted.cmText("status")=="awaiting_content")require(command.phoneReceivedBytes(accepted)==offset+bytes.size){"原分段收讫位置不匹配，保留原请求并停止。"}
            accept(command,response);if(pending!=command||accepted.cmText("status")!="awaiting_content")return;offset=command.phoneReceivedBytes(accepted)
        }
        currentCoroutineContext().ensureActive();require(active&&pending==command&&file.file.length()==file.bytes&&file.file.lastModified()==modified){"原手机缓存已变化，未提交云上传。"}
        notice="全部原分段已确认，正在提交同一原工作；未知云上传不会重复。"
        accept(command,client.request(command.phoneCommitPath(id),"POST",buildJsonObject{}).jsonObject)
    }
    fun sendContent(){val original=pending?:return;launch{uploadOriginal(original)}}
    fun cancelContent(){val original=pending?:return;launch{require(original.kind=="phone_upload"&&original.belongs(client.host,session()));val ack=requireNotNull(last).also{require(it.command==original)};val id=requireNotNull(original.result(ack.response)).cmText("id");accept(original,client.request(original.phoneCancelPath(id),"POST",buildJsonObject{}).jsonObject)}}
    suspend fun phoneDownload(ack:CloudManagementAck):PhoneSaveTarget{
        require(active&&ready&&ack.command.kind=="phone_download"&&last?.command==ack.command&&scopeId==ack.command.scopeId&&ack.command.belongs(client.host,session()))
        val result=requireNotNull(ack.command.result(ack.response));val file=ack.command.phoneFile(result);val total=file.getValue("bytes").jsonPrimitive.long
        phoneSnapshot?.takeIf{it.ack==ack&&it.cached.file.isFile}?.let{requirePhoneFile(it.cached);return it}
        val temporary=withContext(Dispatchers.IO){File.createTempFile("cloud-phone-",".snapshot",cacheDir)};var complete=false
        try{
            val output=withContext(Dispatchers.IO){FileOutputStream(temporary)};val hash=MessageDigest.getInstance("SHA-256");var offset=0L
            try{do{
                currentCoroutineContext().ensureActive();require(active&&last?.command==ack.command&&scopeId==ack.command.scopeId)
                val response=client.bytes(ack.command.phoneFilePartPath(result.cmText("id"),offset));if(response.status!=200)throw PortalHttpError(response.status,"原下载分段不可读；原快照描述保留，不重新获取云端文件。")
                val sha=withContext(Dispatchers.IO){phoneDigest(response.body)};val next=ack.command.phonePartNext(result,offset,response.body.size,sha,response.headers)
                withContext(Dispatchers.IO){currentCoroutineContext().ensureActive();output.write(response.body);hash.update(response.body)};offset=next
                if(active)notice="正在读取原下载快照：$offset / $total 字节。"
            }while(offset<total)
                withContext(Dispatchers.IO){output.fd.sync();require(temporary.length()==total&&hash.phoneHex()==file.cmText("sha256")){"原下载完整长度或摘要不匹配，没有打开系统保存。"}}
            }finally{withContext(NonCancellable+Dispatchers.IO){output.close()}}
            currentCoroutineContext().ensureActive();require(active&&ack.command.belongs(client.host,session()))
            val target=PhoneSaveTarget(ack,PhoneCachedFile(temporary,file.cmText("name"),total,file.cmText("sha256")));phoneSnapshot?.let{withContext(Dispatchers.IO){it.cached.file.delete()}};phoneSnapshot=target;complete=true;notice="原快照的全部分段与完整摘要已确认，请选择手机保存位置。";return target
        }finally{if(!complete)withContext(NonCancellable+Dispatchers.IO){temporary.delete()}}
    }
    suspend fun savePhoneDownload(target:PhoneSaveTarget,uri:Uri,resolver:ContentResolver){
        require(active&&phoneSnapshot==target&&last?.command==target.ack.command&&scopeId==target.ack.command.scopeId&&target.ack.command.belongs(client.host,session())){"原手机保存目标已变化。"};notice="正在核对原手机快照，随后流式保存到所选位置。";val modified=requirePhoneFile(target.cached)
        withContext(Dispatchers.IO){FileInputStream(target.cached.file).use{input->requireNotNull(resolver.openOutputStream(uri,"w")).use{output->val buffer=ByteArray(65536);var bytes=0L;while(true){currentCoroutineContext().ensureActive();val count=input.read(buffer);if(count<0)break;bytes+=count;require(bytes<=target.cached.bytes){"原手机快照已变化，保存未完成。"};output.write(buffer,0,count)};require(bytes==target.cached.bytes&&target.cached.file.lastModified()==modified){"原手机快照已变化，保存未完成。"};output.flush()}}}
        currentCoroutineContext().ensureActive();require(active);discardPhoneDownload(target);notice="已将原摘要快照保存到所选手机文件。"
    }
    fun discardPhoneDownload(target:PhoneSaveTarget){if(phoneSnapshot==target){phoneSnapshot=null;target.cached.file.delete()}}
    fun close(){active=false;job?.cancel();phoneContent=null;if(pending==null)uploadCache.delete();phoneSnapshot?.cached?.file?.delete();phoneSnapshot=null;client.close()}
}

@Composable fun NativeCloudManagement(source:PortalClient,pairingId:String,store:DeviceStore,onClose:()->Unit,modifier:Modifier=Modifier){
    var recovery by remember(source,pairingId){mutableStateOf<String?>(null)}
    val original=recovery
    if(original!=null)NativeCloudRecovery(source,pairingId,original,store,onClose={recovery=null},modifier=modifier)
    else NativeCloudManagementContent(source,pairingId,store,onClose,onRecovery={recovery=it},modifier=modifier)
}
@Composable private fun NativeCloudManagementContent(source:PortalClient,pairingId:String,store:DeviceStore,onClose:()->Unit,onRecovery:(String)->Unit,modifier:Modifier){
    val context=LocalContext.current
    val scope=rememberCoroutineScope();val model=remember(source,pairingId){CloudManagementState(source.fork(),pairingId,store,scope,context.cacheDir)}
    var continuation by remember(model){mutableStateOf<CloudManagementCommand?>(null)}
    var pickerTarget by remember(model){mutableStateOf<PhonePickerTarget?>(null)}
    var saveTarget by remember(model){mutableStateOf<PhoneSaveTarget?>(null)}
    val picker=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){uri:Uri?->
        val target=pickerTarget;pickerTarget=null
        if(uri!=null&&target!=null)model.launch{
            require(model.scopeId==target.scopeId&&model.pending==target.pending){"原文件选择目标已变化，请重新选择。"}
            model.notice="正在流式缓存所选手机文件并计算完整摘要，尚未上传。"
            val selected=withContext(Dispatchers.IO){
                val name=context.contentResolver.query(uri,arrayOf(OpenableColumns.DISPLAY_NAME),null,null,null)?.use{if(it.moveToFirst())it.getString(0) else null}?:"upload.bin"
                require(CloudManagementCommand.safeName(name)){"文件名不可用，请在系统中重命名后选择。"}
                val temporary=File.createTempFile("cloud-phone-",".select",context.cacheDir)
                try{val hash=MessageDigest.getInstance("SHA-256");var bytes=0L
                    requireNotNull(context.contentResolver.openInputStream(uri)).use{input->FileOutputStream(temporary).use{output->val buffer=ByteArray(65536);while(true){currentCoroutineContext().ensureActive();val count=input.read(buffer);if(count<0)break;bytes+=count;require(bytes<=CloudManagementCommand.PHONE_FILE_MAX_BYTES){"手机文件不能超过 2 GiB。"};output.write(buffer,0,count);hash.update(buffer,0,count)};output.fd.sync()}}
                    PhoneCachedFile(temporary,name,bytes,hash.phoneHex())
                }catch(error:Exception){temporary.delete();throw error}
            }
            try{require(model.scopeId==target.scopeId&&model.pending==target.pending){"原文件选择目标已变化。"};model.picked(selected)}finally{withContext(NonCancellable+Dispatchers.IO){selected.file.delete()}}
        }
    }
    val saver=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")){uri:Uri?->
        val target=saveTarget;saveTarget=null
        if(target!=null){if(uri==null)model.discardPhoneDownload(target) else model.launch{model.savePhoneDownload(target,uri,context.contentResolver)}}
    }
    fun pickPhone(){pickerTarget=PhonePickerTarget(model.scopeId,model.pending);picker.launch(arrayOf("*/*"))}
    LaunchedEffect(model){model.launch{model.refresh()}};DisposableEffect(model){onDispose{model.close()}}
    Column(modifier,verticalArrangement=Arrangement.spacedBy(8.dp)){
        Row{TextButton(onClick=onClose,enabled=!model.busy&&model.pending==null&&model.preview==null){Text("云桌面接管")};Text("云电脑管理",style=MaterialTheme.typography.titleMedium);TextButton(onClick={model.launch{model.refresh()}},enabled=!model.busy&&model.preview==null){Text("刷新")}}
        if(model.problem.isNotEmpty())Text(model.problem,color=MaterialTheme.colorScheme.error)
        if(model.notice.isNotEmpty())Text(model.notice,style=MaterialTheme.typography.bodySmall)
        LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(10.dp)){
            item{Text("管理授权独立于看屏与聊天。手机与项目文件单个最多 2 GiB；手机文件按 1 MiB 分段传输，原回执确认进度后续传。选择准确目标、预览并确认后再发送。",style=MaterialTheme.typography.bodySmall)}
            model.pending?.let{command->item{Card{Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                Text("原管理请求待确认 · "+cmAction(command.kind));Text("原授权 "+command.scopeId,style=MaterialTheme.typography.bodySmall);Text("原请求 "+command.requestId,style=MaterialTheme.typography.bodySmall)
                Text(command.body.toString(),style=MaterialTheme.typography.bodySmall)
                Row{TextButton(onClick={model.readReceipt()},enabled=model.ready&&!model.busy){Text("读原回执")};TextButton(onClick={continuation=command},enabled=model.ready&&!model.busy){Text("续办原请求")}}
                if(command.kind=="phone_upload"&&model.last?.command==command&&model.last?.response?.get("result")?.jsonObject?.cmText("status")=="awaiting_content"){
                    Text("原文件保存在 app 私有缓存；缓存丢失时重选相同名称、大小和摘要的文件。续传先读取同一原回执，不重复未知云上传。",style=MaterialTheme.typography.bodySmall)
                    Row{TextButton(onClick={pickPhone()},enabled=!model.busy){Text("选择原文件")};TextButton(onClick={model.sendContent()},enabled=!model.busy){Text("续传原文件")};TextButton(onClick={model.cancelContent()},enabled=!model.busy){Text("取消原等待")}}
                }
            }}}}
            model.last?.let{ack->item{CloudManagementResult(ack,onStatus={model.readWork(ack)},onSave={model.launch{val target=model.phoneDownload(ack);saveTarget=target;saver.launch(target.cached.name)}},enabled=model.ready&&!model.busy&&(model.pending==null||model.pending==ack.command)&&model.scopeId==ack.command.scopeId)}}
            item{Text("独立管理授权",style=MaterialTheme.typography.titleSmall)}
            items(model.directory,key={it.cmText("scopeId")}){row->Column{OutlinedButton(onClick={model.choose(row)},enabled=model.editable&&model.preview==null&&row.cmYes("available")){
                Column{Text((if(model.scopeId==row.cmText("scopeId"))"已选 · " else "")+row.cmText("name")+" · "+row.cmText("provider"));Text(row.cmCapabilities().joinToString(" / ")+if(row.cmYes("available"))"" else " · 不可用",style=MaterialTheme.typography.bodySmall);Text(row.cmText("scopeId"),style=MaterialTheme.typography.bodySmall)}
            };if(row.cmCapabilities().contains("recovery"))TextButton(onClick={onRecovery(row.cmText("scopeId"))},enabled=!model.busy&&model.preview==null&&row.cmYes("available")){Text("恢复此授权下的原电脑")}}}
            if(model.directory.isEmpty())item{Text("当前配对尚无独立云电脑管理授权。")}
            model.state?.let{state->item{
                Text("原云电脑状态",style=MaterialTheme.typography.titleSmall)
                Text("原授权 "+state.cmText("scopeId"),style=MaterialTheme.typography.bodySmall)
                Text("修订 "+state["revision"].toString()+"\n资源 "+state["resource"].toString()+"\n原操作 "+state["operations"].toString()+"\n原工作 "+state["work"].toString(),style=MaterialTheme.typography.bodySmall)
                if(model.permits("create"))Row{for(kind in listOf("create","start","stop","delete"))TextButton(onClick={model.change{model.kind=kind}},enabled=model.editable){Text((if(model.kind==kind)"● " else "")+cmAction(kind))}}
                if(model.permits("exec"))OutlinedButton(onClick={model.change{model.kind="exec"}},enabled=model.editable){Text((if(model.kind=="exec")"● " else "")+cmAction("exec"))}
                if(model.permits("copy_to_computer"))Row{for(kind in listOf("copy_to_computer","copy_from_computer"))TextButton(onClick={model.change{model.kind=kind}},enabled=model.editable){Text((if(model.kind==kind)"● " else "")+cmAction(kind))}}
                if(model.permits("phone_upload"))Row{for(kind in listOf("phone_upload","phone_download"))TextButton(onClick={model.change{model.kind=kind}},enabled=model.editable){Text((if(model.kind==kind)"● " else "")+cmAction(kind))}}
                if(model.kind=="create"&&model.permits(model.kind))OutlinedTextField(model.ttl,onValueChange={text->model.change{model.ttl=text}},label={Text("有效期（秒，300–28800）")},enabled=model.editable,modifier=Modifier.fillMaxWidth())
                if(model.kind=="exec"&&model.permits(model.kind)){OutlinedTextField(model.command,onValueChange={text->model.change{model.command=text}},label={Text("原云电脑终端命令")},enabled=model.editable,minLines=3,modifier=Modifier.fillMaxWidth());Text("固定 background=true；启动后只明确读取原工作状态，不重复启动。",style=MaterialTheme.typography.bodySmall)}
                if(model.kind.startsWith("copy_")&&model.permits(model.kind)){
                    OutlinedTextField(model.projectFile,onValueChange={text->model.change{model.projectFile=text}},label={Text(if(model.kind=="copy_to_computer")"原项目相对源文件路径" else "原项目相对目标文件路径")},enabled=model.editable,modifier=Modifier.fillMaxWidth())
                    OutlinedTextField(model.remoteFile,onValueChange={text->model.change{model.remoteFile=text}},label={Text(if(model.kind=="copy_to_computer")"云电脑目标文件（/home/user 或 /tmp）" else "云电脑源文件（/home/user 或 /tmp）")},enabled=model.editable,modifier=Modifier.fillMaxWidth())
                    Text("项目文件单个最大 2 GiB；私密目录拒绝，原不同项目文件保留。",style=MaterialTheme.typography.bodySmall)
                }
                if(model.kind.startsWith("phone_")&&model.permits(model.kind)){
                    OutlinedTextField(model.remoteFile,onValueChange={text->model.change{model.remoteFile=text}},label={Text("准确云端文件 /home/user/ 或 /tmp/")},enabled=model.editable,modifier=Modifier.fillMaxWidth())
                    if(model.kind=="phone_upload"){TextButton(onClick={pickPhone()},enabled=model.editable){Text("选择手机文件（最大 2 GiB）")};Text(model.pickedName.ifEmpty{"尚未选择文件"},style=MaterialTheme.typography.bodySmall)}
                    else OutlinedTextField(model.phoneName,onValueChange={text->model.change{model.phoneName=text}},label={Text("保存到手机的文件名")},enabled=model.editable,modifier=Modifier.fillMaxWidth())
                }
                Button(onClick={model.requestPreview()},enabled=model.editable&&model.permits(model.kind)){Text("预览"+cmAction(model.kind))}
            }}
            if(model.scopeId!=null&&model.state==null&&model.pending==null)item{Text("明确刷新，读取此原授权的当前状态后再发起新操作。")}
        }
        if(model.busy)LinearProgressIndicator(Modifier.fillMaxWidth())
    }
    model.preview?.let{preview->AlertDialog(onDismissRequest={if(!model.busy)model.preview=null},title={Text("确认"+cmAction(preview.cmText("kind")))},text={Column(Modifier.heightIn(max=520.dp).verticalScroll(rememberScrollState())){
        Text("原电脑 "+source.host.computer.id+"\n原授权 "+preview.cmText("scopeId"))
        Text("准确目标\n"+preview["target"].toString()+"\n实际影响\n"+preview["effects"].toString()+"\n原活跃工作\n"+preview["activeWork"].toString()+"\n完整输入\n"+preview["input"].toString())
        if(model.problem.isNotEmpty())Text(model.problem,color=MaterialTheme.colorScheme.error)
    }},confirmButton={TextButton(onClick={model.confirmPreview()},enabled=model.editable){Text("确认原目标与影响")}},dismissButton={TextButton(onClick={model.preview=null},enabled=!model.busy){Text("取消预览")}})}
    continuation?.let{command->AlertDialog(onDismissRequest={continuation=null},title={Text("续办同一原请求")},text={Column(Modifier.heightIn(max=520.dp).verticalScroll(rememberScrollState())){Text("原电脑 "+command.computerId+"\n原账号 "+command.accountId+"\n原设备 "+command.deviceId+"\n原配对 "+command.pairingId+"\n原授权 "+command.scopeId+"\n原请求 "+command.requestId);Text("继续原 "+cmAction(command.kind)+"\n原准确目标\n"+command.preview["target"].toString()+"\n原影响\n"+command.preview["effects"].toString()+"\n原活跃工作\n"+command.preview["activeWork"].toString()+"\n同一原请求及完整输入\n"+command.body.toString())}},confirmButton={TextButton(onClick={continuation=null;model.submit(command)},enabled=model.ready&&!model.busy&&model.pending==command){Text("确认续办原请求")}},dismissButton={TextButton(onClick={continuation=null}){Text("返回")}})}
}

@Composable private fun CloudManagementResult(ack:CloudManagementAck,onStatus:()->Unit,onSave:()->Unit,enabled:Boolean){
    val result=ack.command.result(ack.response)?:return
    Card{Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
        Text("最后观察的原记录 · "+cmAction(ack.command.kind));Text("原授权 "+ack.command.scopeId,style=MaterialTheme.typography.bodySmall)
        Text("原工作 / 操作 ID "+result.cmText("id"),style=MaterialTheme.typography.bodySmall);Text("状态 "+result.cmText("status"))
        if(ack.command.kind=="phone_upload"&&result.containsKey("receivedBytes"))Text("原宿主已收讫 "+ack.command.phoneReceivedBytes(result)+" / "+ack.command.body.getValue("input").jsonObject.getValue("bytes").toString()+" 字节",style=MaterialTheme.typography.bodySmall)
        val output=(result["result"] as? JsonObject)?:result
        if(output.containsKey("stdout"))Text("stdout\n"+output.cmText("stdout"),style=MaterialTheme.typography.bodySmall)
        if(output.containsKey("stderr"))Text("stderr\n"+output.cmText("stderr"),style=MaterialTheme.typography.bodySmall)
        if(output.containsKey("exitCode"))Text("原退出状态 "+output["exitCode"].toString(),style=MaterialTheme.typography.bodySmall)
        if(result["file"] is JsonObject)Text("原文件记录 "+result["file"].toString(),style=MaterialTheme.typography.bodySmall)
        Text(result.toString(),style=MaterialTheme.typography.bodySmall)
        if(ack.command.kind=="exec")TextButton(onClick=onStatus,enabled=enabled){Text("读取此原工作状态")}
        if(ack.command.kind=="phone_download"&&result.cmText("status")=="complete"&&result["file"] is JsonObject)TextButton(onClick=onSave,enabled=enabled){Text("保存原快照到手机")}
    }}
}
