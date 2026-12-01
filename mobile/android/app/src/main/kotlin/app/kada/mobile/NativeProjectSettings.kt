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
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import app.kada.mobile.core.*
import java.security.MessageDigest
import kotlinx.coroutines.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*

// Fixed OpenMaus ModelSection/MCP selections adapted to existing native project grants and secure drafts.
// Source/license: third_party/OpenMausBot/NATIVE-PROJECT-SETTINGS-SOURCES.json.
private fun JsonObject.psText(key:String)=(this[key] as? JsonPrimitive)?.contentOrNull.orEmpty()
private fun JsonObject.psRows(key:String)=(this[key] as? JsonArray)?.map{it.jsonObject}?:emptyList()
private fun JsonElement.psCanonical():JsonElement=when(this){is JsonObject->JsonObject(toSortedMap().mapValues{it.value.psCanonical()});is JsonArray->JsonArray(map{it.psCanonical()});else->this}
private fun psHash(value:String)=MessageDigest.getInstance("SHA-256").digest(value.toByteArray()).joinToString(""){"%02x".format(it.toInt() and 255)}
@Serializable private data class ProjectSettingsEdit(val projectId:String,val kind:String,val snapshot:JsonObject,val fields:JsonObject)
private class ProjectSettingsState(val client:PortalClient,val pairingId:String,private val store:DeviceStore,private val scope:CoroutineScope){
    var directory by mutableStateOf<List<JsonObject>>(emptyList());var projectId by mutableStateOf<String?>(null);var state by mutableStateOf<JsonObject?>(null);var editor by mutableStateOf<ProjectSettingsEdit?>(null)
    var busy by mutableStateOf(false);var problem by mutableStateOf("");var notice by mutableStateOf("");var pending by mutableStateOf<ProjectSettingsCommand?>(null);var journalReady by mutableStateOf(true)
    private var active=true;private var job:Job?=null;private val key="project-settings:${client.host.computer.id}:${client.host.accountId}:${client.host.deviceId}:$pairingId"
    val editable get()=active&&!busy&&pending==null&&journalReady
    init{try{store.draft(key).takeIf{it.isNotEmpty()}?.let{pending=Json.decodeFromString<ProjectSettingsCommand>(it)}}catch(error:Exception){journalReady=false;problem="原项目配置日志不可读，保留记录并停止写入。"}}
    fun launch(work:suspend()->Unit){if(!active||busy)return;busy=true;problem="";job=scope.launch{try{work()}catch(error:CancellationException){throw error}catch(error:Exception){if(active)problem=error.message?:"原项目配置操作未完成"}finally{if(active)busy=false}}}
    fun attempt(work:()->Unit){try{work()}catch(error:Exception){problem=error.message?:"原配置不可用"}}
    private suspend fun session():JsonObject{val value=client.session();require(value.psText("pairingId")==pairingId&&value.psText("accountId")==client.host.accountId&&value.psText("deviceId")==client.host.deviceId){"原电脑或配对身份已变化。"};return value}
    suspend fun refresh(){session();val rows=client.request("/remote/api/settings-projects").jsonArray.map{it.jsonObject};require(rows.all{Regex("[a-f0-9]{64}").matches(it.psText("id"))});if(!active)return;directory=rows;val id=projectId?:return;require(rows.any{it.psText("id")==id}){"原项目配置授权已撤回。"};val next=client.request("/remote/api/settings-projects/$id/state").jsonObject;require(next.psText("projectId")==id);for(kind in listOf("model","mcp"))require(Regex("[a-f0-9]{64}").matches(next.getValue(kind).jsonObject.psText("version")));if(active&&projectId==id)state=next}
    fun choose(id:String){if(busy||editor!=null)return;projectId=id;state=null;launch{refresh()}}
    fun back(){if(!busy&&editor==null){projectId=null;state=null}}
    private fun draftKey(project:String,kind:String)="$key:editor:$project:$kind"
    fun edit(kind:String){attempt{require(editable);val project=requireNotNull(projectId);val snapshot=requireNotNull(state)[if(kind=="model")"model" else "mcp"]!!.jsonObject;val slot=draftKey(project,kind);val raw=store.draft(slot)
        if(raw.isNotEmpty()){val saved=Json.decodeFromString<ProjectSettingsEdit>(raw);require(saved.projectId==project&&saved.kind==kind);editor=saved}
        else{val fields=buildJsonObject{put("version",snapshot.getValue("version"));put(if(kind=="model")"model" else "tools",snapshot[if(kind=="model")"override" else "tools"]?:JsonNull)};val next=ProjectSettingsEdit(project,kind,snapshot,fields);store.draft(slot,Json.encodeToString(next));editor=next}
    }}
    fun change(name:String,value:JsonElement){attempt{require(editable);val previous=requireNotNull(editor);require(name==if(previous.kind=="model")"model" else "tools");val next=previous.copy(fields=buildJsonObject{previous.fields.forEach{(key,value)->put(key,value)};put(name,value)});store.draft(draftKey(next.projectId,next.kind),Json.encodeToString(next));editor=next}}
    private fun intent(project:String,kind:String,fields:JsonObject)="$key:intent:$project:$kind:"+psHash(fields.psCanonical().toString())
    fun save(){attempt{val edit=requireNotNull(editor);require(editable&&projectId==edit.projectId);val request=store.sendId(intent(edit.projectId,edit.kind,edit.fields),edit.fields.psCanonical().toString());val command=ProjectSettingsCommand(client.host.computer.id,client.host.accountId,client.host.deviceId,pairingId,edit.projectId,edit.kind,request,buildJsonObject{edit.fields.forEach{(key,value)->put(key,value)};put("requestId",request)});submit(command)}}
    private fun clear(command:ProjectSettingsCommand){store.draft("$key:last",Json.encodeToString(command));store.draft(key,"");pending=null}
    private fun finish(command:ProjectSettingsCommand){val fields=JsonObject(command.body.filterKeys{it!="requestId"});store.finishSendId(intent(command.projectId,command.kind,fields),command.requestId);val slot=draftKey(command.projectId,command.kind);store.draft(slot).takeIf{it.isNotEmpty()}?.let{val saved=Json.decodeFromString<ProjectSettingsEdit>(it);if(saved.fields.psCanonical()==fields.psCanonical())store.draft(slot,"")};editor?.let{if(it.projectId==command.projectId&&it.kind==command.kind&&it.fields.psCanonical()==fields.psCanonical())editor=null};clear(command);notice="原项目设置已记录，已有聊天和任务保持原模型与工具范围。"}
    private suspend fun receipt(command:ProjectSettingsCommand)=client.request(command.receiptPath,"POST",command.query()).jsonObject.also{require(command.matchesReceipt(it)){"原配置回执身份不匹配。"}}
    fun submit(command:ProjectSettingsCommand){launch{require(journalReady&&(pending==null||pending==command));require(command.belongs(client.host,session()));currentCoroutineContext().ensureActive();store.draft(key,Json.encodeToString(command));pending=command
        try{require(command.accepts(client.request(command.path,"POST",command.body).jsonObject)){"原设置响应未匹配，保留原请求。"}}catch(error:PortalHttpError){if(error.status in 400..499&&error.status !in listOf(408,429)){val original=receipt(command);if(original["result"] is JsonNull){clear(command);throw error};require(command.acceptsReceipt(original))}else throw error};if(active){finish(command);refresh()}
    }}
    fun readReceipt(){val command=pending?:return;launch{require(command.belongs(client.host,session()));val value=receipt(command);if(command.acceptsReceipt(value)){finish(command);refresh()}else{require(value["result"] is JsonNull);notice="尚无原记录，保留同一请求供明确续办。"}}}
    fun stopWaiting(){if(!busy)pending?.let{attempt{clear(it);notice="仅结束本机等待，原命令和草稿仍保留。"}}}
    fun discard(){attempt{require(editable);editor?.let{store.draft(draftKey(it.projectId,it.kind),"")};editor=null;launch{refresh()}}}
    fun close(){active=false;job?.cancel();client.close()}
}
@Composable fun NativeProjectSettings(source:PortalClient,pairingId:String,store:DeviceStore,onClose:()->Unit,modifier:Modifier=Modifier){
    val scope=rememberCoroutineScope();val lifecycle=LocalLifecycleOwner.current.lifecycle;val model=remember(source,pairingId){ProjectSettingsState(source.fork(),pairingId,store,scope)}
    LaunchedEffect(model){model.launch{model.refresh()};while(true){delay(3500);if(lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)&&!model.busy&&model.editor==null)model.launch{model.refresh()}}};DisposableEffect(model){onDispose{model.close()}}
    Column(modifier,verticalArrangement=Arrangement.spacedBy(8.dp)){
        Row{TextButton(onClick=onClose){Text("原电脑")};Text("项目配置",style=MaterialTheme.typography.titleMedium);TextButton(onClick={model.launch{model.refresh()}},enabled=!model.busy&&model.editor==null){Text("刷新")}}
        if(model.problem.isNotEmpty())Text(model.problem,color=MaterialTheme.colorScheme.error);if(model.notice.isNotEmpty())Text(model.notice,style=MaterialTheme.typography.bodySmall)
        model.pending?.let{command->Card{Column(Modifier.padding(10.dp)){Text("原设置结果待确认 · "+command.kind);Text(command.requestId);Row{TextButton(onClick={model.readReceipt()},enabled=!model.busy){Text("读原回执")};TextButton(onClick={model.submit(command)},enabled=!model.busy){Text("续办原请求")}};TextButton(onClick={model.stopWaiting()},enabled=!model.busy){Text("仅结束本机等待")}}}}
        LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(10.dp)){
            if(model.projectId==null){items(model.directory,key={it.psText("id")}){row->OutlinedButton(onClick={model.choose(row.psText("id"))},enabled=!model.busy){Text(row.psText("project"))}};if(model.directory.isEmpty())item{Text("当前配对尚无项目配置授权。")}}
            else{item{TextButton(onClick={model.back()},enabled=!model.busy){Text("授权项目")};Text(model.directory.find{it.psText("id")==model.projectId}?.psText("project").orEmpty())};model.state?.let{state->item{val value=state.getValue("model").jsonObject;Text("默认模型："+value["selected"].toString());TextButton(onClick={model.edit("model")},enabled=model.editable){Text("选择原项目模型")};Text("仅使用宿主已有成功检查记录；不会自动探测或切换现有会话。",style=MaterialTheme.typography.bodySmall)};item{val value=state.getValue("mcp").jsonObject;Text(if(value["tools"] is JsonNull)"MCP：跟随宿主已启用工具" else "MCP：明确选择 ${(value["tools"] as? JsonArray)?.size?:0} 项");TextButton(onClick={model.edit("mcp-tools")},enabled=model.editable){Text("选择项目 MCP 范围")}}}}
        }
        if(model.busy)LinearProgressIndicator(Modifier.fillMaxWidth())
    }
    model.editor?.let{edit->AlertDialog(onDismissRequest={if(!model.busy)model.editor=null},title={Text(if(edit.kind=="model")"原项目模型" else "原项目 MCP 工具")},text={Column(Modifier.heightIn(max=520.dp).verticalScroll(rememberScrollState())){
        if(model.problem.isNotEmpty())Text(model.problem,color=MaterialTheme.colorScheme.error)
        if(edit.kind=="model"){
            Text("原选择："+edit.fields["model"].toString(),style=MaterialTheme.typography.bodySmall)
            TextButton(onClick={model.change("model",JsonNull)},enabled=model.editable){Text("使用宿主默认模型")}
            edit.snapshot.psRows("catalog").forEach{row->val value=buildJsonObject{put("provider",row.getValue("provider"));put("modelId",row.getValue("modelId"))};val available=row.psText("checkStatus")=="available";Row{RadioButton(edit.fields["model"]==value,onClick={model.change("model",value)},enabled=model.editable&&available);Text(row.psText("name")+" · "+row.psText("provider")+if(available)"" else "（需宿主检查）")}}
        }else{
            val selection=edit.fields["tools"]?:JsonNull
            Row{Checkbox(selection is JsonNull,onCheckedChange={follow->model.change("tools",if(follow)JsonNull else JsonArray(emptyList()))},enabled=model.editable);Text("跟随宿主当前及以后明确启用的工具")}
            if(selection !is JsonNull){val selected=selection.jsonArray
                selected.forEach{row->TextButton(onClick={model.change("tools",JsonArray(selected.filter{it!=row}))},enabled=model.editable){Text("移除 "+row.jsonObject.psText("id")+" / "+row.jsonObject.psText("tool"))}}
                edit.snapshot.psRows("connections").forEach{connection->Text(connection.psText("id"),style=MaterialTheme.typography.titleSmall);connection.psRows("tools").forEach{row->val ref=buildJsonObject{put("id",connection.getValue("id"));put("tool",row.getValue("name"))};Row{Checkbox(selected.contains(ref),onCheckedChange={checked->model.change("tools",JsonArray(if(checked)selected+ref else selected.filter{it!=ref}))},enabled=model.editable);Text(row.psText("name")+if(row["requiresApproval"]?.jsonPrimitive?.booleanOrNull==true)" · 原逐次审批" else if(row["readOnly"]?.jsonPrimitive?.booleanOrNull==true)" · 只读" else "")}}}
                Text("空选择表示不分配 MCP 工具。旧连接或权限变化会拒绝保存，不自动替换。",style=MaterialTheme.typography.bodySmall)
            }
        }
        TextButton(onClick={model.discard()},enabled=model.editable){Text("放弃此草稿，读取当前设置")}
    }},confirmButton={TextButton(onClick={model.save()},enabled=model.editable){Text("保存原请求")}},dismissButton={TextButton(onClick={model.editor=null},enabled=!model.busy){Text("返回，保留草稿")}})}
}
