package app.kada.mobile

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.kada.mobile.core.*
import kotlinx.coroutines.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*

// OpenMaus original Boat recovery controls on the existing paired client and encrypted command journal.
// Fixed source/license: third_party/OpenMausBot/NATIVE-CLOUD-RECOVERY-SOURCES.json.
private fun JsonObject.crText(key:String)=(this[key] as? JsonPrimitive)?.takeIf{it.isString}?.content.orEmpty()
private fun JsonObject.crRows(key:String)=(this[key] as? JsonArray)?.map{it.jsonObject}.orEmpty()
private fun recoveryName(kind:String)=when(kind){"adopt-create"->"接回原创建电脑";"rebind"->"重绑原电脑账号";"reconcile"->"对账原启停／删除";"release-local"->"仅解除原本机引用";else->kind}
@Serializable private data class CloudRecoveryAck(val command:CloudManagementCommand,val response:JsonObject)
private class CloudRecoveryState(val client:PortalClient,val pairingId:String,val scopeId:String,private val store:DeviceStore,private val scope:CoroutineScope){
    var state by mutableStateOf<JsonObject?>(null);var inventory by mutableStateOf<JsonObject?>(null);var preview by mutableStateOf<JsonObject?>(null)
    var pending by mutableStateOf<CloudManagementCommand?>(null);var last by mutableStateOf<CloudRecoveryAck?>(null)
    var kind by mutableStateOf("reconcile");var machineId by mutableStateOf("");var operationId by mutableStateOf("");var unproven by mutableStateOf(false);var acknowledged by mutableStateOf(false);var reason by mutableStateOf("")
    var busy by mutableStateOf(false);var ready by mutableStateOf(true);var problem by mutableStateOf("");var notice by mutableStateOf("")
    private var active=true;private var job:Job?=null;private val key="cloud-recovery:${client.host.computer.id}:${client.host.accountId}:${client.host.deviceId}:$pairingId:$scopeId"
    val editable get()=active&&ready&&!busy&&pending==null
    private fun same(a:CloudManagementCommand,b:CloudManagementCommand)=a.copy(action="apply")==b.copy(action="apply")
    init{try{store.draft(key).takeIf{it.isNotEmpty()}?.let{pending=Json.decodeFromString<CloudManagementCommand>(it)};store.draft("$key:last").takeIf{it.isNotEmpty()}?.let{last=Json.decodeFromString<CloudRecoveryAck>(it)}
        for(saved in listOfNotNull(pending,last?.command))require(saved.isRecovery&&saved.computerId==client.host.computer.id&&saved.accountId==client.host.accountId&&saved.deviceId==client.host.deviceId&&saved.pairingId==pairingId&&saved.scopeId==scopeId)
        last?.let{require(it.command.result(it.response)!=null)}
    }catch(error:Exception){ready=false;problem="原恢复日志不可读，保留记录并停止新操作。"}}
    fun launch(work:suspend()->Unit){if(!active||busy)return;busy=true;problem="";job=scope.launch{try{work()}catch(error:CancellationException){throw error}catch(error:Exception){if(active)problem=error.message?:"原恢复结果未确认，保留同一请求。"}finally{if(active)busy=false}}}
    fun change(work:()->Unit){if(editable){preview=null;work()}}
    private suspend fun session():JsonObject{val value=client.session();require(value.crText("accountId")==client.host.accountId&&value.crText("deviceId")==client.host.deviceId&&value.crText("pairingId")==pairingId){"原电脑或配对变化，不能改投恢复。"};return value}
    suspend fun load(){session();val value=client.request("/remote/api/cloud-management/$scopeId/recovery/state").jsonObject;require(value.crText("scopeId")==scopeId&&value["operations"] is JsonArray&&value["recoveries"] is JsonArray);if(active)state=value}
    fun readInventory(){launch{session();val value=client.request("/remote/api/cloud-management/$scopeId/recovery/inventory","POST",buildJsonObject{}).jsonObject;require(value.crText("scopeId")==scopeId&&value["machines"] is JsonArray);if(active){inventory=value;notice="已读取当前准确账号库存，尚未认领或改名任何电脑。"}}}
    private fun input()=buildJsonObject{put("kind",kind);when(kind){
        "rebind"->put("machineId",machineId)
        "adopt-create"->{put("operationId",operationId);put("machineId",machineId);if(unproven)put("confirmUnproven",true)}
        "reconcile"->put("operationId",operationId)
        "release-local"->{if(operationId.isNotEmpty())put("operationId",operationId);if(machineId.isNotEmpty())put("machineId",machineId);put("acknowledgeUnconfirmed",acknowledged);put("reason",reason)}
    }}.also{CloudManagementCommand.inputKind(it)}
    fun prepare(){if(!editable)return;launch{require(state!=null){"先读取原恢复状态。"};val input=input();session();val value=client.request("/remote/api/cloud-management/$scopeId/recovery/preview","POST",input).jsonObject;CloudManagementCommand.preview(scopeId,input,value);if(active)preview=value}}
    fun confirm(){if(!editable)return;launch{val value=requireNotNull(preview);val fields=buildJsonObject{put("revision",value.getValue("revision"));put("previewDigest",value.getValue("previewDigest"));put("input",value.getValue("input"))};val request=store.sendId("$key:intent:${value.crText("previewDigest")}",fields.toString());val body=buildJsonObject{put("requestId",request);fields.forEach{(name,item)->put(name,item)}}
        perform(CloudManagementCommand(client.host.computer.id,client.host.accountId,client.host.deviceId,pairingId,scopeId,value.crText("kind"),request,body,value))
    }}
    private fun clear(command:CloudManagementCommand){require(pending==command&&Json.decodeFromString<CloudManagementCommand>(store.draft(key))==command){"原日志已变化，不能结算其他恢复。"};store.finishSendId("$key:intent:${command.body.crText("previewDigest")}",command.requestId);store.draft(key,"");pending=null;preview=null}
    private suspend fun accept(command:CloudManagementCommand,response:JsonObject){val result=command.result(response);currentCoroutineContext().ensureActive();if(!active)return;if(result==null){notice="尚无原恢复回执；保留原命令，不能用当前机器状态推断成功。";return}
        last?.takeIf{same(it.command,command)}?.let{require(it.command.result(it.response)?.crText("id")==result.crText("id")){"原恢复 ID 已变化。"}}
        val ack=CloudRecoveryAck(command,response);store.draft("$key:last",Json.encodeToString(ack));last=ack
        if(command.terminal(result)){clear(command);notice="原恢复状态："+result.crText("status")+"。原云端未知事实保留；回到管理页读取原动作回执。"}
        else notice="原恢复状态："+result.crText("status")+"；续办原登记仅读已有记录，明确继续才推进同一恢复。"
    }
    private suspend fun perform(command:CloudManagementCommand){require(ready&&command.scopeId==scopeId&&command.isRecovery&&(pending==null||same(requireNotNull(pending),command))&&command.belongs(client.host,session())){"只能处理原配对的同一恢复。"}
        currentCoroutineContext().ensureActive();store.draft(key,Json.encodeToString(command));pending=command;preview=null
        val response=try{client.request(command.path,"POST",command.body).jsonObject}catch(error:PortalHttpError){
            if(command.action!="apply"||error.status !in 400..499||error.status in listOf(408,429))throw error
            val receipt=client.request(command.receiptPath,"POST",command.body).jsonObject
            if(command.result(receipt)==null){clear(command);notice="原登记被明确拒绝且没有受理记录，请重新预览。";throw error};receipt
        };accept(command,response)
    }
    fun submit(action:String){val original=pending?:return;launch{perform(original.copy(action=action))}}
    fun readReceipt(){val original=pending?:return;launch{require(original.belongs(client.host,session()));accept(original,client.request(original.receiptPath,"POST",original.body).jsonObject)}}
    fun close(){active=false;job?.cancel();client.close()}
}

@Composable fun NativeCloudRecovery(source:PortalClient,pairingId:String,scopeId:String,store:DeviceStore,onClose:()->Unit,modifier:Modifier=Modifier){
    val scope=rememberCoroutineScope();val model=remember(source,pairingId,scopeId){CloudRecoveryState(source.fork(),pairingId,scopeId,store,scope)};var control by remember(model){mutableStateOf<String?>(null)}
    LaunchedEffect(model){model.launch{model.load()}};DisposableEffect(model){onDispose{model.close()}}
    Column(modifier,verticalArrangement=Arrangement.spacedBy(8.dp)){
        Row{TextButton(onClick=onClose){Text("云电脑管理")};Text("恢复原云电脑",style=MaterialTheme.typography.titleMedium);TextButton(onClick={model.launch{model.load()}},enabled=!model.busy&&model.preview==null){Text("刷新")}}
        if(model.problem.isNotEmpty())Text(model.problem,color=MaterialTheme.colorScheme.error);if(model.notice.isNotEmpty())Text(model.notice,style=MaterialTheme.typography.bodySmall)
        LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(10.dp)){
            item{Text("只处理原账号、原配对与原请求；恢复不会新建云电脑，也不会自动开启桌面和工具权限。",style=MaterialTheme.typography.bodySmall)}
            model.pending?.let{pending->item{Card{Column(Modifier.padding(12.dp)){Text("原恢复待确认 · "+recoveryName(pending.kind));Text(pending.requestId,style=MaterialTheme.typography.bodySmall);Text(pending.preview.toString(),style=MaterialTheme.typography.bodySmall);TextButton(onClick={model.readReceipt()},enabled=!model.busy){Text("读取原回执")};Row{TextButton(onClick={control="apply"},enabled=!model.busy){Text("续办原登记")};TextButton(onClick={control="resume"},enabled=!model.busy&&model.last!=null){Text("继续同一恢复")};TextButton(onClick={control="stop"},enabled=!model.busy){Text("停止原恢复")}}}}}}
            model.last?.let{ack->item{Text("原恢复记录\n"+ack.response.toString(),style=MaterialTheme.typography.bodySmall)}}
            model.state?.let{state->item{Text("原绑定\n"+state["resource"].toString(),style=MaterialTheme.typography.bodySmall)}
                item{Row{for(kind in listOf("rebind","adopt-create","reconcile","release-local"))TextButton(onClick={model.change{model.kind=kind;model.operationId="";model.machineId="";model.unproven=false;model.acknowledged=false}},enabled=model.editable){Text(recoveryName(kind))}}}
                items(state.crRows("operations"),key={it.crText("id")}){row->TextButton(onClick={model.change{model.operationId=row.crText("id")}},enabled=model.editable){Text((if(model.operationId==row.crText("id"))"已选 · " else "")+row.crText("action")+" · "+row.crText("status")+" · "+row.crText("id"))}}
                item{if(model.kind!="rebind")OutlinedTextField(model.operationId,onValueChange={text->model.change{model.operationId=text}},label={Text("准确原操作 ID")},enabled=model.editable,modifier=Modifier.fillMaxWidth())
                    if(model.kind!="reconcile"){OutlinedTextField(model.machineId,onValueChange={text->model.change{model.machineId=text}},label={Text("准确既有电脑 ID")},enabled=model.editable,modifier=Modifier.fillMaxWidth());(state["resource"] as? JsonObject)?.let{resource->TextButton(onClick={model.change{model.machineId=resource.crText("machineId")}},enabled=model.editable){Text("采用当前显示的原绑定 ID")}}}
                    if(model.kind=="adopt-create")Row{Checkbox(model.unproven,onCheckedChange={flag->model.change{model.unproven=flag}},enabled=model.editable);Text("没有原 ID 证明时，我明确确认所选既有电脑是原创建。",style=MaterialTheme.typography.bodySmall)}
                    if(model.kind=="release-local"){Row{Checkbox(model.acknowledged,onCheckedChange={flag->model.change{model.acknowledged=flag}},enabled=model.editable);Text("仅解除本机引用，云电脑可能仍存在并继续计费。",style=MaterialTheme.typography.bodySmall)};OutlinedTextField(model.reason,onValueChange={text->model.change{model.reason=text}},label={Text("本次明确解除的原因")},enabled=model.editable,modifier=Modifier.fillMaxWidth())}
                    TextButton(onClick={model.readInventory()},enabled=model.editable){Text("只读当前准确账号库存")}
                    Button(onClick={model.prepare()},enabled=model.editable){Text("预览准确证据和影响")}
                }
            }
            model.inventory?.let{inventory->item{Text("原账号\n"+inventory["account"].toString(),style=MaterialTheme.typography.bodySmall)};items(inventory.crRows("machines"),key={it.crText("machineId")}){machine->TextButton(onClick={model.change{model.machineId=machine.crText("machineId")}},enabled=model.editable&&machine["claimedElsewhere"]?.jsonPrimitive?.booleanOrNull==false){Text(machine.crText("machineId")+" · "+machine.crText("name")+" · "+machine.crText("state"))}}}
        }
        if(model.busy)LinearProgressIndicator(Modifier.fillMaxWidth())
    }
    model.preview?.let{preview->AlertDialog(onDismissRequest={if(!model.busy)model.preview=null},title={Text("确认"+recoveryName(preview.crText("kind")))},text={Text(preview.toString(),Modifier.heightIn(max=500.dp).verticalScroll(rememberScrollState()))},confirmButton={TextButton(onClick={model.confirm()},enabled=model.editable){Text("确认原目标与证据")}},dismissButton={TextButton(onClick={model.preview=null},enabled=!model.busy&&model.pending==null){Text("取消预览")}})}
    control?.let{action->AlertDialog(onDismissRequest={control=null},title={Text(if(action=="stop")"停止同一原恢复" else "继续同一原请求")},text={Text((model.pending?.preview?.toString().orEmpty())+if(action=="stop")"\n仅停止原恢复；不撤销云端效果或解除原未知事实。" else "\n不更换原账号、机器、证据和请求编号。",Modifier.heightIn(max=500.dp).verticalScroll(rememberScrollState()))},confirmButton={TextButton(onClick={control=null;model.submit(action)},enabled=!model.busy){Text("确认")}},dismissButton={TextButton(onClick={control=null}){Text("返回")}})}
}
