package app.kada.mobile

import android.content.Context
import android.content.Intent
import android.net.Uri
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
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import app.kada.mobile.core.PortalClient
import app.kada.mobile.core.PortalHttpError
import kotlinx.coroutines.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*
import java.io.File
import java.util.UUID
import kotlin.math.roundToLong

// Original Suparagent workflow interactions and Kada owner run form on existing native transport/journal.
// Source/license: third_party/Suparagent/NATIVE-WORKFLOW-RUNNER-SOURCES.json.
private fun JsonObject.runText(key:String)=(this[key] as? JsonPrimitive)?.contentOrNull.orEmpty()
private fun JsonObject.runRows(key:String)=(this[key] as? JsonArray)?.map{it.jsonObject}?:emptyList()
private val runUUID=Regex("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}")
private val runRequest=Regex("[A-Za-z0-9_-]{1,100}")
@Serializable private data class WorkflowRunIntent(val computerId:String,val accountId:String,val deviceId:String,val pairingId:String,val roomId:String,val grantId:String,val operation:String,val body:JsonObject,val version:Int=1){
    val requestId get()=body.runText("requestId")
    init{require(version==1&&Regex("[a-f0-9]{64}").matches(pairingId)&&runUUID.matches(roomId)&&runUUID.matches(grantId)&&runRequest.matches(requestId)&&body.toString().toByteArray().size<=1024*1024&&operation in setOf("run","stop","answer","decision"));if(operation=="run"){require(body.keys.all{it in setOf("requestId","revision","memberId","message","workflow","budget","scope","input")});require(body.getValue("revision").jsonPrimitive.long>0&&runUUID.matches(body.runText("memberId"))&&body.getValue("scope").jsonArray.size in 2..8);require(Regex("[a-z][a-z0-9-]{0,47}").matches(body.getValue("workflow").jsonObject.runText("id")))}else require(runRequest.matches(body.runText("runRequestId")))}
    fun belongs(client:PortalClient,pairing:String)=computerId==client.host.computer.id&&accountId==client.host.accountId&&deviceId==client.host.deviceId&&pairingId==pairing
    fun accepts(value:JsonObject):Boolean{val result=value["result"] as? JsonObject?:return false;if(value.runText("roomId")!=roomId||value.runText("grantId")!=grantId||value.runText("operation")!=operation||value.runText("requestId")!=requestId||result["recorded"]?.jsonPrimitive?.booleanOrNull!=true||result.runText("operation")!=operation||!Regex("browser-[a-f0-9]{64}").matches(result.runText("turnId")))return false;return when(operation){"run"->result["workflowId"]==body.getValue("workflow").jsonObject["id"]&&result["workflowRevision"]==body.getValue("workflow").jsonObject["revision"]&&result["roomRevision"]==body["revision"];"stop"->result["version"]==body["version"];"answer"->result["questionId"]==body["questionId"];else->result["approvalId"]==body["approvalId"]&&result["digest"]==body["digest"]&&result["decision"]==body["decision"]}}
}
private class WorkflowRunState(val client:PortalClient,val pairing:String,private val store:DeviceStore,private val context:Context,private val scope:CoroutineScope){
    var rows by mutableStateOf<List<JsonObject>>(emptyList());var target by mutableStateOf<JsonObject?>(null);var state by mutableStateOf<JsonObject?>(null);var outcome by mutableStateOf<JsonObject?>(null)
    var pending by mutableStateOf<WorkflowRunIntent?>(null);var latest by mutableStateOf<WorkflowRunIntent?>(null);var preparing by mutableStateOf(true);var busy by mutableStateOf(false);var journalReady by mutableStateOf(true);var problem by mutableStateOf("");var notice by mutableStateOf("")
    var flowId by mutableStateOf("");var message by mutableStateOf("");var cost by mutableStateOf("");var minutes by mutableStateOf("");var tokens by mutableStateOf("");var jsonInput by mutableStateOf(false);var confirmedScope by mutableStateOf(false)
    private val key="workflow-runs:${client.host.computer.id}:${client.host.accountId}:${client.host.deviceId}:$pairing";private var active=true;private var job:Job?=null
    init{try{val raw=store.draft(key);if(raw.isNotEmpty())pending=decode(raw)}catch(error:Exception){journalReady=false;problem="原流程操作记录不可读，保留记录并停止新写入。"}}
    private fun decode(raw:String)=Json.decodeFromString<WorkflowRunIntent>(raw).also{require(it.belongs(client,pairing)){"原流程操作属于其他电脑或配对。"}}
    fun launch(work:suspend()->Unit){if(!active||busy)return;busy=true;problem=if(journalReady)"" else "原操作记录不可用，停止新写入。";job=scope.launch{try{work()}catch(error:CancellationException){throw error}catch(error:Exception){if(active){problem=error.message?:"原流程操作未完成。";if(error is PortalHttpError&&error.status in listOf(401,403,404)){state=null;outcome=null}}}finally{if(active)busy=false}}}
    fun attempt(work:()->Unit){if(!active||busy)return;try{work()}catch(error:Exception){problem=error.message?:"核对原流程字段。"}}
    private suspend fun session(){val current=client.session();require(current.runText("accountId")==client.host.accountId&&current.runText("deviceId")==client.host.deviceId&&current.runText("pairingId")==pairing&&current["workflowRunners"]?.jsonPrimitive?.booleanOrNull==true){"原流程执行配对或入口已变化。"}}
    private fun path(room:String,grant:String):String{require(runUUID.matches(room)&&runUUID.matches(grant));return "/remote/api/workflow-runners/$room/$grant"}
    private suspend fun remote(room:String,grant:String,action:String,body:JsonObject=buildJsonObject{})=client.request(path(room,grant),"POST",buildJsonObject{put("action",action);put("body",body)}).jsonObject
    suspend fun refresh(){session();val values=client.request("/remote/api/workflow-runners").jsonArray.map{it.jsonObject};if(active)rows=values;target?.let{val current=remote(it.runText("roomId"),it.runText("grantId"),"state");if(active)state=current};if(latest!=null&&!preparing)loadResult()}
    fun open(row:JsonObject){launch{target=row;state=null;outcome=null;latest=null;session();state=remote(row.runText("roomId"),row.runText("grantId"),"state");val raw=store.draft("$key:latest:${row.runText("roomId")}:${row.runText("grantId")}");latest=if(raw.isEmpty())null else decode(raw).also{require(it.operation=="run"&&it.roomId==row.runText("roomId")&&it.grantId==row.runText("grantId"))};preparing=latest==null;flowId=state!!.runRows("workflows").firstOrNull()?.runText("id").orEmpty();confirmedScope=false;if(!preparing)loadResult()}}
    fun directory(){if(busy)return;target=null;state=null;outcome=null;latest=null;launch{refresh()}}
    suspend fun loadResult(){val run=latest?:return;val result=remote(run.roomId,run.grantId,"result",buildJsonObject{put("requestId",run.requestId)});if(active&&latest==run)outcome=result}
    fun newRound(){if(busy||pending!=null)return;preparing=true;confirmedScope=false}
    private fun intent(operation:String,fields:JsonObject):WorkflowRunIntent{require(active&&!busy&&journalReady&&pending==null);val chosen=requireNotNull(target);val request=store.sendId("$key:intent:${chosen.runText("roomId")}:${chosen.runText("grantId")}:$operation",JsonObject(fields.toSortedMap()).toString());return WorkflowRunIntent(client.host.computer.id,client.host.accountId,client.host.deviceId,pairing,chosen.runText("roomId"),chosen.runText("grantId"),operation,buildJsonObject{fields.forEach{(key,value)->put(key,value)};put("requestId",request)})}
    fun start(){attempt{val view=requireNotNull(state);val flow=view.runRows("workflows").first{it.runText("id")==flowId};require(confirmedScope&&view.runText("control")=="active"&&flow["roomRevision"]==view["revision"]){"核对当前流程、团队修订和本次成员范围。"};val amount=cost.toDouble();val duration=(minutes.toDouble()*60000).roundToLong();require(amount.isFinite()&&amount>0&&duration>0&&duration<=9007199254740991L&&message.isNotBlank());val fields=buildJsonObject{put("revision",view.getValue("revision"));put("memberId",flow.runRows("steps").firstOrNull()?.get("memberId")?:view.runRows("members").first().getValue("id"));put("message",message);put("workflow",buildJsonObject{put("id",flow.getValue("id"));put("revision",flow.getValue("revision"))});put("budget",buildJsonObject{put("maxEstimatedCostUsd",amount);put("maxDurationMs",duration);if(tokens.isNotBlank()){val limit=tokens.toLong();require(limit>0&&limit<=9007199254740991L);put("maxTotalTokens",limit)}});put("scope",JsonArray(view.runRows("members").map{member->buildJsonObject{put("id",member.getValue("id"));put("revision",member.getValue("revision"));put("workspace",member.getValue("workspace"))}}));if(jsonInput&&flow["context"]?.jsonPrimitive?.booleanOrNull==true)put("input",Json.parseToJsonElement(message).jsonObject)};submit(intent("run",fields))}}
    fun control(operation:String,fields:JsonObject,completed:()->Unit){attempt{val run=requireNotNull(latest);require(target?.runText("roomId")==run.roomId&&target?.runText("grantId")==run.grantId);submit(intent(operation,buildJsonObject{put("runRequestId",run.requestId);fields.forEach{(key,value)->put(key,value)}}),completed)}}
    private suspend fun receipt(command:WorkflowRunIntent)=remote(command.roomId,command.grantId,"receipt",buildJsonObject{put("operation",command.operation);put("input",command.body)})
    private fun clear(command:WorkflowRunIntent){require(pending==command){"原待续操作已变化，保留当前记录。"};store.draft("$key:last",Json.encodeToString(command));store.draft(key,"");pending=null}
    private fun finish(command:WorkflowRunIntent){if(command.operation=="run"){store.draft("$key:latest:${command.roomId}:${command.grantId}",Json.encodeToString(command));if(target?.runText("roomId")==command.roomId&&target?.runText("grantId")==command.grantId){latest=command;preparing=false}};store.finishSendId("$key:intent:${command.roomId}:${command.grantId}:${command.operation}",command.requestId);clear(command);notice="原操作已登记；流程是否完成以原结果为准。"}
    fun submit(command:WorkflowRunIntent,completed:()->Unit={}){launch{require(journalReady&&(pending==null||pending==command)&&command.belongs(client,pairing));session();store.draft(key,Json.encodeToString(command));pending=command;currentCoroutineContext().ensureActive()
        try{require(command.accepts(remote(command.roomId,command.grantId,command.operation,command.body))){"原操作响应没有匹配的实际回执，保留请求。"}}
        catch(error:PortalHttpError){if(error.status in 400..499&&error.status !in listOf(408,429)){val observed=receipt(command);if(observed["result"] is JsonNull){clear(command);throw error};require(command.accepts(observed)){"原操作回执与完整输入不匹配，保留请求。"}}else throw error}
        if(active){finish(command);completed();if(latest!=null&&!preparing)loadResult()}
    }}
    fun readReceipt(){val command=pending?:return;launch{session();val result=receipt(command);if(command.accepts(result)){finish(command);if(latest!=null&&!preparing)loadResult()}else if(result["result"] is JsonNull)notice="尚无原操作回执；保留同一请求，核对后明确续办。" else error("原操作回执不匹配，保留请求。")}}
    fun dismissPending(){if(busy)return;pending?.let{attempt{clear(it);notice="仅结束本机等待，原流程可能继续；原命令保留，没有取消或重做。"}}}
    fun share(file:JsonObject){launch{session();val run=requireNotNull(latest);require(outcome?.runRows("files")?.any{it==file}==true&&Regex("/remote/api/shared-rooms/${run.roomId}/attachments/[0-9]+/[0-9]+").matches(file.runText("href")));val bytes=client.download(file);val name=UUID.randomUUID().toString()+"-"+file.runText("name").replace(Regex("[^\\p{L}\\p{N}._-]"),"_").take(128);withContext(Dispatchers.IO){File(context.cacheDir,"downloads").apply{mkdirs()}.resolve(name).writeBytes(bytes)};if(active){val uri=Uri.parse("content://${context.packageName}.downloads/${Uri.encode(name)}");context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("application/octet-stream").putExtra(Intent.EXTRA_STREAM,uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),"保存 / 分享原流程文件"))}}}
    fun close(){active=false;job?.cancel();client.close()}
}
private data class WorkflowRunDialog(val operation:String,val value:JsonObject)
@Composable fun NativeWorkflowRunners(source:PortalClient,pairingId:String,store:DeviceStore,onBack:()->Unit,modifier:Modifier=Modifier){
    val scope=rememberCoroutineScope();val context=LocalContext.current;val lifecycle=LocalLifecycleOwner.current.lifecycle;val model=remember(source,pairingId){WorkflowRunState(source.fork(),pairingId,store,context,scope)};var dialog by remember{mutableStateOf<WorkflowRunDialog?>(null)}
    LaunchedEffect(model){model.launch{model.refresh()};while(true){delay(2500);if(lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)&&!model.busy&&dialog==null&&model.latest!=null&&!model.preparing)model.launch{model.loadResult()}}};DisposableEffect(model){onDispose{model.close()}}
    val editable=!model.busy&&model.pending==null&&model.journalReady
    Column(modifier,verticalArrangement=Arrangement.spacedBy(8.dp)){
        Row{TextButton(onClick=onBack){Text("流程编辑")};TextButton(onClick={if(model.target==null)model.launch{model.refresh()}else model.directory()},enabled=!model.busy){Text(if(model.target==null)"刷新目录" else "执行目录")}}
        if(model.problem.isNotEmpty())Text(model.problem,color=MaterialTheme.colorScheme.error);if(model.notice.isNotEmpty())Text(model.notice,style=MaterialTheme.typography.bodySmall)
        model.pending?.let{command->Card{Column(Modifier.padding(10.dp)){Text("原流程操作待确认："+command.operation);Text(command.requestId,style=MaterialTheme.typography.bodySmall);Row{TextButton(onClick={model.readReceipt()},enabled=!model.busy){Text("读原回执")};TextButton(onClick={model.submit(command)},enabled=!model.busy&&model.journalReady){Text("续办原操作")}};TextButton(onClick={model.dismissPending()},enabled=!model.busy){Text("仅结束本机等待")}}}
        val view=model.state;val result=model.outcome
        LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(10.dp)){
            if(model.target==null){items(model.rows,key={it.runText("grantId")}){row->OutlinedButton(onClick={model.open(row)},enabled=!model.busy&&row["available"]?.jsonPrimitive?.booleanOrNull==true){Text(row.runText("title"))}};if(model.rows.isEmpty())item{Text("当前没有获授权的流程执行范围。请在原电脑单独分享执行权限。")}}
            else if(view!=null&&model.preparing){item{Text(view.runText("title"),style=MaterialTheme.typography.titleLarge);RunChoice("保存的流程",view.runRows("workflows").map{it.runText("id") to (it.runText("title")+" · 修订 "+it.runText("revision"))},model.flowId,editable){model.flowId=it;model.confirmedScope=false};OutlinedTextField(model.message,{model.message=it},label={Text("流程输入")},enabled=editable,modifier=Modifier.fillMaxWidth(),minLines=3);val flow=view.runRows("workflows").find{it.runText("id")==model.flowId};if(flow?.get("context")?.jsonPrimitive?.booleanOrNull==true)Row{Checkbox(model.jsonInput,{model.jsonInput=it},enabled=editable);Text("按 JSON 对象输入")};OutlinedTextField(model.cost,{model.cost=it},label={Text("本次费用上限 USD")},enabled=editable);OutlinedTextField(model.minutes,{model.minutes=it},label={Text("本次时长上限（分钟）")},enabled=editable);OutlinedTextField(model.tokens,{model.tokens=it},label={Text("本次 token 上限（可选）")},enabled=editable);view.runRows("members").forEach{Text(it.runText("name")+" · "+it.runText("workspace")+" · 修订 "+it.runText("revision"),style=MaterialTheme.typography.bodySmall)};Row{Checkbox(model.confirmedScope,{model.confirmedScope=it},enabled=editable);Text("按本次列出的成员与项目范围执行")};Button(onClick={model.start()},enabled=editable&&model.confirmedScope&&view.runRows("workflows").isNotEmpty()){Text("开始本次流程")};if(model.latest!=null)TextButton(onClick={model.preparing=false;model.launch{model.loadResult()}},enabled=!model.busy){Text("返回原流程结果")}}}
            else if(result!=null){item{Text("原流程："+result.runText("status"),style=MaterialTheme.typography.titleLarge);Text(result.runText("summary"));TextButton(onClick={model.newRound()},enabled=editable){Text("新一轮流程")};if(result["stop"] !is JsonObject&&result.runText("status") in setOf("running","queued","waiting_user"))TextButton(onClick={dialog=WorkflowRunDialog("stop",result)},enabled=editable){Text("停止这个原流程")}}
                val workflow=result["workflow"] as? JsonObject
                items(workflow?.runRows("results")?:emptyList()){step->Text(step.runText("title")+" · "+step.runText("summary"))}
                (workflow?.get("approval") as? JsonObject)?.let{approval->item{Card{Column(Modifier.padding(12.dp)){Text(approval.runText("title"));Text(approval.runText("prompt"));val quote=(approval["image"] as? JsonObject)?.get("quote") as? JsonObject;if(quote!=null)Text(quote.runText("kind")+" · "+quote.runText("model")+" · 估算 USD "+quote.runText("estimatedCostUsd"));TextButton(onClick={dialog=WorkflowRunDialog("decision",approval)},enabled=editable){Text("答复本次人工节点")}}}}
                items(result.runRows("questions")){question->Card{Column(Modifier.padding(12.dp)){Text(question.runText("name"));Text(question.runText("text"));TextButton(onClick={dialog=WorkflowRunDialog("answer",question)},enabled=editable){Text("答复这个原问题")}}}}
                items(result.runRows("browserRequests")){request->Text(request.runText("name")+"："+request.runText("text")+"。请在原电脑的保护入口接管处理。")}
                items(result.runRows("files"),key={it.runText("id")}){file->TextButton(onClick={model.share(file)},enabled=!model.busy&&file.runText("href").isNotEmpty()){Text((if(file.runText("href").isEmpty())"原文件不可用：" else "保存 / 分享 ")+file.runText("name"))}}
            }
        }
        if(model.busy)LinearProgressIndicator(Modifier.fillMaxWidth())
    }
    dialog?.let{original->var text by remember(original){mutableStateOf("")};var decision by remember(original){mutableStateOf("approve")};AlertDialog(onDismissRequest={if(!model.busy)dialog=null},title={Text(if(original.operation=="stop")"停止原流程" else if(original.operation=="answer")"答复原问题" else "本次人工决定")},text={Column(Modifier.heightIn(max=480.dp).verticalScroll(rememberScrollState())){Text(original.value.runText(if(original.operation=="answer")"text" else "prompt"));if(original.operation=="stop")Text("按显示的原控制版本停止，不启动替代执行；已发生的外部效果仍需核对。")else{if(original.operation=="decision")RunChoice("决定",listOf("approve" to "批准本次节点","reject" to "拒绝本次节点"),decision,editable){decision=it};(original.value["options"] as? JsonArray)?.forEach{option->TextButton(onClick={text=option.jsonPrimitive.content},enabled=editable){Text(option.jsonPrimitive.content)}};OutlinedTextField(text,{text=it},label={Text(if(original.operation=="answer")"本次答复" else "说明（可选）")},enabled=editable)}}},confirmButton={TextButton(onClick={val fields=buildJsonObject{when(original.operation){"stop"->put("version",original.value.getValue("controlVersion"));"answer"->{put("questionId",original.value.getValue("id"));put("text",text)};else->{put("approvalId",original.value.getValue("id"));put("digest",original.value.getValue("digest"));put("decision",decision);if(text.isNotBlank())put("notes",text)}}};model.control(original.operation,fields){dialog=null}},enabled=editable&&(original.operation!="answer"||text.isNotBlank())){Text("提交本次原操作")}},dismissButton={TextButton(onClick={dialog=null},enabled=!model.busy){Text("返回")}})}
}
@Composable private fun RunChoice(label:String,rows:List<Pair<String,String>>,value:String,enabled:Boolean,choose:(String)->Unit){var expanded by remember{mutableStateOf(false)};Column{Text(label);Box{OutlinedButton(onClick={expanded=true},enabled=enabled){Text(rows.find{it.first==value}?.second?:"明确选择")};DropdownMenu(expanded,{expanded=false}){rows.forEach{(id,title)->DropdownMenuItem(text={Text(title)},onClick={expanded=false;choose(id)})}}}}}
