package app.kada.mobile

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import app.kada.mobile.core.*
import java.io.File
import java.util.UUID
import kotlinx.coroutines.*
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*

// Native adaptation of fixed Rakazo Board/GroupPanel and existing Kada paired work flows.
// Source/Apache-2.0 notices: third_party/Rakazo/SHARED-WORK-SOURCES.json.
private fun JsonObject.workText(key:String)=(this[key] as? JsonPrimitive)?.contentOrNull.orEmpty()
private fun JsonObject.workYes(key:String)=(this[key] as? JsonPrimitive)?.booleanOrNull==true
private fun JsonObject.workRows(key:String)=(this[key] as? JsonArray)?.map{it.jsonObject}?:emptyList()
private fun JsonObject.workStrings(key:String)=(this[key] as? JsonArray)?.map{it.jsonPrimitive.content}?:emptyList()
private fun JsonObject.workNumber(key:String)=requireNotNull((this[key] as? JsonPrimitive)?.longOrNull){"原版本不可用，请刷新。"}
private fun workUUID(id:String):String{require(Regex("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}").matches(id));return id}
private val workStatusNames=mapOf("open" to "待办","parked" to "搁置","done" to "已完成")
private val workPriorityNames=mapOf("low" to "低","normal" to "普通","high" to "高","urgent" to "紧急")
private enum class WorkDirectoryView(val label:String){LIST("列表"),BOARD("看板"),TABLE("表格")}

private class SharedWorkState(val client:PortalClient,val pairing:String,private val store:DeviceStore,private val context:Context,private val scope:CoroutineScope){
    var category by mutableStateOf("rooms");var directory by mutableStateOf<List<JsonObject>>(emptyList());var selected by mutableStateOf<String?>(null);var value by mutableStateOf<JsonObject?>(null)
    var planningProjects by mutableStateOf<List<JsonObject>>(emptyList())
    var workflowAvailable by mutableStateOf(false)
    var runId by mutableStateOf<String?>(null);var run by mutableStateOf<JsonObject?>(null);var before by mutableStateOf<Long?>(null)
    var busy by mutableStateOf(false);var problem by mutableStateOf("");var notice by mutableStateOf("");var pending by mutableStateOf<SharedWorkCommand?>(null);var journalReady by mutableStateOf(true)
    var message by mutableStateOf("");var member by mutableStateOf("");var roomRevision by mutableStateOf<Long?>(null);var draftReady by mutableStateOf(true)
    private var active=true;private var job:Job?=null;private val key="shared-work:${client.host.computer.id}:${client.host.accountId}:${client.host.deviceId}:$pairing"
    init{try{val raw=store.draft(key);if(raw.isNotEmpty())pending=Json.decodeFromString<SharedWorkCommand>(raw)}catch(error:Throwable){journalReady=false;problem="原共享工作待续记录无法读取，保留记录并停止新写入。"}}
    fun launch(work:suspend()->Unit){if(!active||busy)return;busy=true;problem=if(journalReady)"" else "原待续记录不可用，停止新写入。";job=scope.launch{try{work()}catch(error:CancellationException){throw error}catch(error:Throwable){if(active){problem=error.message?:"原共享工作未完成";if(error is PortalHttpError&&error.status in listOf(401,403,404)){value=null;run=null}}}finally{if(active)busy=false}}}
    fun attempt(action:()->Unit){if(!active||busy)return;try{action()}catch(error:Throwable){problem=error.message?:"原请求未准备，请核对当前目标。"}}
    private suspend fun session():JsonObject{val value=client.session();require(value.workText("pairingId")==pairing&&value.workText("accountId")==client.host.accountId&&value.workText("deviceId")==client.host.deviceId){"原电脑或配对已变化，不向新身份续办。"};return value}
    suspend fun refresh(){val current=session();val projects=if(category=="items"&&current.workYes("workPlanning"))client.request("/remote/api/work-projects").jsonArray.map{it.jsonObject}else emptyList();val prefix=if(category=="rooms")"/remote/api/shared-rooms" else "/remote/api/work-items";val list=client.request(prefix).jsonArray.map{it.jsonObject};if(!active)return;workflowAvailable=current.workYes("workflowEditors");planningProjects=projects;directory=list;val id=selected?:return;val detail=client.request(prefix+"/"+workUUID(id)+(if(category=="rooms"&&before!=null)"?before=$before" else "")).jsonObject;if(!active||selected!=id)return;value=detail;val execution=runId;if(execution!=null&&category=="items"){val record=client.request("$prefix/$id/runs/${workUUID(execution)}").jsonObject;if(active&&runId==execution)run=record}}
    fun chooseCategory(next:String){if(busy)return;category=next;selected=null;value=null;runId=null;run=null;before=null;launch{refresh()}}
    fun open(id:String){launch{workUUID(id);selected=id;value=null;runId=null;run=null;before=null;if(category=="rooms"){try{val raw=store.draft("$key:draft:$id");val draft=if(raw.isBlank())buildJsonObject{}else Json.parseToJsonElement(raw).jsonObject;message=draft.workText("text");member=draft.workText("memberId");roomRevision=(draft["roomRevision"] as? JsonPrimitive)?.longOrNull;draftReady=true}catch(error:Throwable){draftReady=false;message="";member="";roomRevision=null;problem="原团队草稿不可读，保留原记录。"}};refresh()}}
    fun openRun(id:String){launch{workUUID(id);runId=id;run=null;refresh()}}
    fun planningSnapshot(item:JsonObject):JsonObject=if(!item.workYes("canPlan"))item else buildJsonObject{item.forEach{(name,value)->put(name,value)};put("roles",planningProjects.find{it.workText("id")==item.workText("projectId")}?.get("roles")?:JsonArray(emptyList()))}
    fun saveDraft(){if(!active||!draftReady)return;val id=selected?:return;if(category!="rooms")return;if(roomRevision==null)roomRevision=(value?.get("revision") as? JsonPrimitive)?.longOrNull;store.draft("$key:draft:$id",buildJsonObject{put("text",message);put("memberId",member);roomRevision?.let{put("roomRevision",it)}}.toString())}
    fun command(kind:String,body:JsonObject,title:String,id:String,execution:String?=null):SharedWorkCommand{val fromBoard=kind=="item-edit"&&category=="items"&&selected==null&&directory.any{it.workText("id")==id&&it.workYes("canEdit")&&it["revision"]==body["revision"]};val creating=kind=="item-create"&&category=="items"&&selected==null&&pending==null&&planningProjects.any{it.workText("id")==id};require(journalReady&&active&&!busy&&(selected==id||fromBoard||creating)&&(execution==null||runId==execution)){"原共享目标已变化，重新选择后再提交。"};val request=store.sendId("$key:intent:$kind:$id:${execution.orEmpty()}",JsonObject(body.toSortedMap()).toString());val fields=buildJsonObject{body.forEach{(key,value)->put(key,value)};if(kind!="run-control")put("requestId",request)};return SharedWorkCommand(client.host.computer.id,client.host.accountId,client.host.deviceId,pairing,kind,id,request,title,fields,execution)}
    fun move(item:JsonObject,status:String){attempt{require(pending==null&&category=="items"&&selected==null&&status in workStatusNames&&status!=item.workText("status")&&!item.workYes("archived")){"先处理原请求，并选择当前工作项的目标状态。"};submit(command("item-edit",buildJsonObject{put("revision",item.workNumber("revision"));put("status",status)},"移动原工作项到"+workStatusNames.getValue(status),item.workText("id")))}}
    private fun record(command:SharedWorkCommand){require(journalReady);store.draft(key,Json.encodeToString(command));pending=command}
    private fun clear(command:SharedWorkCommand){store.draft("$key:last",Json.encodeToString(command));store.draft(key,"");pending=null}
    private suspend fun receipt(command:SharedWorkCommand):JsonObject{val reply=client.request("/remote/api/shared-work-receipts","POST",command.query()).jsonObject;check(command.matchesReceipt(reply)){"原回执的目标不匹配，保留请求。"};return reply}
    private fun adoptRun(command:SharedWorkCommand,reply:JsonObject){if(command.kind!="item-run"&&command.kind!="run-confirm")return;val original=if(command.kind=="item-run")reply.workText("taskId")else requireNotNull(command.runId);workUUID(original);category="items";selected=command.resourceId;runId=original;run=null;before=null}
    private fun finishIntent(command:SharedWorkCommand){store.finishSendId("$key:intent:${command.kind}:${command.resourceId}:${command.runId.orEmpty()}",command.requestId);if(command.kind=="room-message"){val raw=store.draft("$key:draft:${command.resourceId}");val original=if(raw.isBlank())null else Json.parseToJsonElement(raw).jsonObject;if(original!=null&&original["text"]==command.body["message"]&&original.get("memberId")==command.body["memberId"]&&original.get("roomRevision")==command.body["roomRevision"])store.draft("$key:draft:${command.resourceId}","{}");if(selected==command.resourceId&&category=="rooms"&&message==command.body.workText("message")&&member==command.body.workText("memberId")&&roomRevision==command.body.workNumber("roomRevision")){message="";roomRevision=null}}}
    fun submit(command:SharedWorkCommand,complete:()->Unit={}){launch{
        require(pending==null||pending==command){"先处理原请求，不替换目标或字段。"};require(command.belongs(client.host,session()));currentCoroutineContext().ensureActive();record(command);currentCoroutineContext().ensureActive()
        val accepted=try{val reply=client.request(command.path,command.method,command.body).jsonObject;check(command.accepts(reply)){"原响应没有匹配的请求回执，结果待确认。"};reply}
        catch(error:PortalHttpError){if(command.kind!="run-control"&&error.status in 400..499&&error.status !in listOf(408,429)){val outcome=receipt(command);if(outcome["result"] is JsonNull){clear(command);throw error};check(command.acceptsReceipt(outcome)){"原回执不匹配，保留原请求。"};outcome.getValue("result").jsonObject}else throw error}
        if(!active)return@launch;adoptRun(command,accepted);finishIntent(command);clear(command);notice=when(command.kind){"item-run"->"已发起原任务准备，生成计划后需明确确认。";"run-confirm"->"原计划已确认，实际结果见此原运行。";"item-create"->"原工作项已创建；尚未启动执行。";else->"原请求已记录；任务执行结果另行读取。"};complete();refresh()
    }}
    fun readReceipt(){val command=pending?:return;launch{require(command.belongs(client.host,session()));val reply=receipt(command);if(command.acceptsReceipt(reply)){adoptRun(command,reply.getValue("result").jsonObject);finishIntent(command);clear(command);notice="已找到原请求，未再次派工或答复。";refresh()}else if(command.kind=="run-control"){notice="原控制结果仍未知；当前状态："+(reply["observed"] as? JsonObject)?.workText("control").orEmpty()+"。核对原执行后再决定。"}else if(reply["result"] is JsonNull)notice="尚无原记录，保留同一请求再明确续办。" else error("原回执不匹配，保留原请求。")}}
    fun stopWaiting(){if(busy)return;val command=pending?:return;clear(command);notice="仅结束本机等待，原请求仍保留；没有取消或重做原工作。"}
    fun share(id:String,file:JsonObject){launch{session();require(file.workText("href").matches(Regex("/remote/api/shared-rooms/${workUUID(id)}/attachments/[0-9]+/[0-9]+")));val bytes=client.download(file);if(!active)return@launch;val name=UUID.randomUUID().toString()+"-"+file.workText("name").replace(Regex("[^\\p{L}\\p{N}._-]"),"_").take(128);val folder=File(context.cacheDir,"downloads").apply{mkdirs()};withContext(Dispatchers.IO){File(folder,name).writeBytes(bytes)};if(active){val uri=Uri.parse("content://${context.packageName}.downloads/${Uri.encode(name)}");context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("application/octet-stream").putExtra(Intent.EXTRA_STREAM,uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),"分享原团队文件"))}}}
    fun close(){active=false;job?.cancel();client.close()}
}

private data class WorkEditor(val kind:String,val snapshot:JsonObject,val child:JsonObject?=null,val resourceId:String,val runId:String?=null)
@Composable fun NativeSharedWork(client:PortalClient,pairingId:String,store:DeviceStore,onBack:()->Unit,modifier:Modifier=Modifier){
    val scope=rememberCoroutineScope();val context=LocalContext.current;val lifecycle=LocalLifecycleOwner.current.lifecycle;val model=remember(client,pairingId){SharedWorkState(client.fork(),pairingId,store,context,scope)}
    var editor by remember{mutableStateOf<WorkEditor?>(null)};var control by remember{mutableStateOf<SharedWorkCommand?>(null)}
    var directoryView by remember{mutableStateOf(WorkDirectoryView.LIST)}
    var createMenu by remember{mutableStateOf(false)}
    var workflows by remember{mutableStateOf(false)}
    LaunchedEffect(model){model.launch{model.refresh()};while(true){delay(2500);if(lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)&&!model.busy&&editor==null&&!workflows)model.launch{model.refresh()}}};DisposableEffect(model){onDispose{model.close()}}
    if(workflows){NativeWorkflowEditors(model.client,pairingId,store,{workflows=false;model.launch{model.refresh()}},modifier);return}
    val editable=!model.busy&&model.pending==null&&model.journalReady
    Column(modifier,verticalArrangement=Arrangement.spacedBy(8.dp)){
        Row{TextButton(onClick=onBack){Text("原电脑")};TextButton(onClick={model.chooseCategory("rooms")},enabled=!model.busy){Text("共享团队")};TextButton(onClick={model.chooseCategory("items")},enabled=!model.busy){Text("工作项")};if(model.workflowAvailable)TextButton(onClick={workflows=true},enabled=!model.busy){Text("流程画布")};TextButton(onClick={model.launch{model.refresh()}},enabled=!model.busy){Text("刷新")}}
        if(model.problem.isNotEmpty())Text(model.problem,color=MaterialTheme.colorScheme.error);if(model.notice.isNotEmpty())Text(model.notice,style=MaterialTheme.typography.bodySmall)
        model.pending?.let{command->Card{Column(Modifier.padding(10.dp)){Text("原结果待确认：${command.title}");Text(command.requestId,style=MaterialTheme.typography.bodySmall);Row{TextButton(onClick={model.readReceipt()},enabled=!model.busy){Text("读原记录")};TextButton(onClick={model.submit(command)},enabled=!model.busy){Text("续办原请求")}};TextButton(onClick={model.stopWaiting()},enabled=!model.busy){Text("仅结束本机等待，原记录保留")}}}
        val view=model.value;val run=model.run
        LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(10.dp)){
            if(model.selected==null||view==null){
                if(model.category=="items")item{Column{Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){WorkDirectoryView.entries.forEach{mode->FilterChip(selected=directoryView==mode,onClick={directoryView=mode},label={Text(mode.label)})}};if(model.planningProjects.isNotEmpty())Box{TextButton(onClick={createMenu=true},enabled=editable){Text("创建工作项")};DropdownMenu(createMenu,{createMenu=false}){model.planningProjects.forEach{project->DropdownMenuItem(text={Text(project.workText("project"))},onClick={createMenu=false;editor=WorkEditor("item-create",buildJsonObject{put("title","");put("objective","");put("status","open");put("priority","normal");put("dueDate",JsonNull);put("dueAt",JsonNull);put("timeZone",java.util.TimeZone.getDefault().id);put("roles",project["roles"]?:JsonArray(emptyList()))},resourceId=project.workText("id"))})}}}}
                if(model.category=="items"&&directoryView!=WorkDirectoryView.LIST){item{if(directoryView==WorkDirectoryView.BOARD)WorkBoard(model.directory,!model.busy,editable,model::open,model::move)else WorkTable(model.directory,!model.busy,editable,model::open,model::move)}}
                else items(model.directory,key={it.workText("id")}){row->OutlinedButton(onClick={model.open(row.workText("id"))},enabled=!model.busy,modifier=Modifier.fillMaxWidth()){Column{Text(row.workText("title"));if(model.category=="items")Text((workStatusNames[row.workText("status")]?:row.workText("status"))+" · "+(workPriorityNames[row.workText("priority")]?:""),style=MaterialTheme.typography.bodySmall)}}}
                if(model.directory.isEmpty())item{Text("当前原配对没有获授权的共享资源。")}
            }
            else if(model.category=="rooms"){
                item{TextButton(onClick={model.selected=null;model.value=null},enabled=!model.busy){Text("团队目录")};Text(view.workText("title"),style=MaterialTheme.typography.titleLarge);Text("上次读取团队修订 ${view.workText("revision")}",style=MaterialTheme.typography.bodySmall)}
                items(view.workRows("messages"),key={it.workText("id")}){message->Card{Column(Modifier.padding(12.dp)){Text(message.workText("name"),style=MaterialTheme.typography.labelLarge);Text(message.workText("text"));message.workRows("attachments").filter{it.workText("href").isNotEmpty()}.forEach{file->TextButton(onClick={model.share(view.workText("id"),file)},enabled=!model.busy){Text("下载 / 分享 "+file.workText("name"))}}}}
                item{Row{val older=(view["nextBefore"] as? JsonPrimitive)?.longOrNull;if(older!=null)TextButton(onClick={model.before=older;model.launch{model.refresh()}},enabled=!model.busy){Text("更早消息")};TextButton(onClick={model.before=null;model.launch{model.refresh()}},enabled=!model.busy){Text("最新消息")}}}
            }else if(run==null){
                item{TextButton(onClick={model.selected=null;model.value=null},enabled=!model.busy){Text("工作项目录")};Text(view.workText("title"),style=MaterialTheme.typography.titleLarge);Text(view.workText("objective"));Text((workStatusNames[view.workText("status")]?:"")+" · "+(workPriorityNames[view.workText("priority")]?:"")+(if(view.workYes("overdue"))" · 已逾期" else ""));Text("截止："+view.workText("dueDate").ifEmpty{view.workText("dueAt")}+" · "+view.workText("timeZone"));if(view.workYes("canEdit"))TextButton(onClick={editor=WorkEditor("item-edit",model.planningSnapshot(view),resourceId=view.workText("id"))},enabled=editable){Text("编辑原工作项")};Text("工作项完成是规划状态，关联执行以各自实际结果为准。",style=MaterialTheme.typography.bodySmall)}
                if(view.workYes("canStart"))item{Button(onClick={model.attempt{model.submit(model.command("item-run",buildJsonObject{put("revision",view.workNumber("revision"))},"为此工作项生成执行计划",view.workText("id"))) }},enabled=editable){Text("生成执行计划")};Text("先准备原任务计划；明确确认计划和预算后才执行。",style=MaterialTheme.typography.bodySmall)}
                items(view.workRows("runs"),key={it.workText("id")}){execution->OutlinedButton(onClick={model.openRun(execution.workText("id"))},enabled=!model.busy,modifier=Modifier.fillMaxWidth()){Column{Text(execution.workText("status")+" · 原工作项修订 "+execution.workText("revision"));Text(execution.workText("summary").ifEmpty{execution.workText("question").ifEmpty{execution.workText("reason")}})}}
            }else{
                item{TextButton(onClick={model.runId=null;model.run=null},enabled=!model.busy){Text("原工作项")};Text(run.workText("status"),style=MaterialTheme.typography.titleLarge);Text(run.workText("objective"));Text(run.workText("summary").ifEmpty{run.workText("reason")});Text(run.workText("question"));val question=run["userQuestion"] as? JsonObject;val protected=question?.get("credential")?.takeUnless{it is JsonNull}!=null||question?.get("browserSignIn")?.takeUnless{it is JsonNull}!=null;if(protected)Text("受保护输入和网页登录在原本机主人入口处理。")else if(run.workText("answerVersion").isNotEmpty())TextButton(onClick={editor=WorkEditor("run-answer",run,resourceId=view.workText("id"),runId=run.workText("id"))},enabled=editable){Text("答复这个原问题")}}
                (run["brief"] as? JsonObject)?.let{brief->item{Card{Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){Text("原执行计划 · 修订 "+brief.workText("revision"),style=MaterialTheme.typography.titleMedium);Text(brief.workText("outcome"));for((key,label)in listOf("deliverables" to "交付","inputs" to "输入","scope" to "范围","assumptions" to "假设","questions" to "待澄清")){val values=brief.workStrings(key);if(values.isNotEmpty()){Text(label,style=MaterialTheme.typography.labelLarge);values.forEach{Text("• "+it)}}};brief.workRows("criteria").forEach{Text("验收："+it.workText("text"))};(brief["budget"] as? JsonObject)?.let{budget->Text("总预算 USD "+budget.workText("maxEstimatedCostUsd")+" · "+budget.workText("maxDurationMs")+" ms"+budget.workText("maxTotalTokens").let{if(it.isEmpty())"" else " · $it tokens"})};if(run.workYes("canConfirm"))Button(onClick={model.attempt{model.submit(model.command("run-confirm",buildJsonObject{put("revision",brief.getValue("revision"));put("digest",run.getValue("briefDigest"))},"确认本次原计划与预算",view.workText("id"),run.workText("id"))) }},enabled=editable){Text("确认此计划与总预算，开始执行")}}}}}
                items(run.workRows("steps"),key={it.workText("id")}){step->Text(step.workText("title")+" · "+step.workText("status"))}
                items(run.workRows("childQuestions")){question->Card{Column(Modifier.padding(12.dp)){Text(question.workText("name"));Text(question.workText("text"));if(question["childId"]!=null&&question["questionId"]!=null)TextButton(onClick={editor=WorkEditor("child-answer",run,question,view.workText("id"),run.workText("id"))},enabled=editable){Text("答复此子任务")}}}
                item{Row{run.workStrings("controls").filter{it in setOf("pause","continue","cancel")}.forEach{action->TextButton(onClick={model.attempt{control=model.command("run-control",buildJsonObject{put("action",action);put("version",run.getValue("controlVersion"))},"控制原执行",view.workText("id"),run.workText("id"))}},enabled=editable){Text(mapOf("pause" to "暂停","continue" to "继续","cancel" to "取消原执行").getValue(action))}}}
            }
        }
        if(model.category=="rooms"&&view!=null&&model.selected!=null&&view.workYes("canSend")){
            WorkChoice("原接收成员",view.workRows("members").map{it.workText("id") to (it.workText("name")+" · 修订 "+it.workText("revision"))},model.member,editable&&model.draftReady){model.member=it;model.roomRevision=view.workNumber("revision");model.saveDraft()}
            OutlinedTextField(model.message,{model.message=it;model.saveDraft()},label={Text("给这个原团队的消息")},enabled=editable&&model.draftReady,modifier=Modifier.fillMaxWidth(),maxLines=4)
            val sameRevision=model.roomRevision==view.workNumber("revision");if(model.roomRevision!=null&&!sameRevision){Text("团队已变化，核对当前成员后再采用当前修订。",style=MaterialTheme.typography.bodySmall);TextButton(onClick={model.roomRevision=view.workNumber("revision");model.saveDraft()},enabled=editable){Text("已核对，使用当前团队修订")}}
            Button(onClick={model.attempt{model.submit(model.command("room-message",buildJsonObject{put("memberId",model.member);put("roomRevision",requireNotNull(model.roomRevision));put("message",model.message)},"向原团队发送",view.workText("id")))}},enabled=editable&&model.draftReady&&sameRevision&&model.message.isNotBlank()&&view.workRows("members").any{it.workText("id")==model.member}){Text("交给所选原成员")}
        }
        if(model.busy)LinearProgressIndicator(Modifier.fillMaxWidth())
    }
    control?.let{command->AlertDialog(onDismissRequest={if(!model.busy)control=null},title={Text(command.title)},text={Text("只对所选原执行的当前控制版本操作，不启动替代执行；取消可能停止尚未交付的工作。")},confirmButton={TextButton(onClick={model.submit(command){control=null}},enabled=editable){Text("确认本次控制")}},dismissButton={TextButton(onClick={control=null},enabled=!model.busy){Text("返回")}})}
    editor?.let{edit->WorkEditDialog(edit,model.busy,model.pending!=null||!model.journalReady,model.problem,{editor=null}){fields->model.submit(model.command(edit.kind,fields,when(edit.kind){"item-create"->"创建原项目工作项";"item-edit"->"编辑原工作项";else->"答复原执行问题"},edit.resourceId,edit.runId)){editor=null}}}
}

// Rakazo board-views.tsx BoardColumns/TicketTable on the original paired work-item metadata and edit receipts.
@Composable private fun WorkMove(item:JsonObject,editable:Boolean,move:(JsonObject,String)->Unit){
    var expanded by remember(item.workText("id")){mutableStateOf(false)}
    Box{TextButton(onClick={expanded=true},enabled=editable&&item.workYes("canEdit")&&!item.workYes("archived")){Text("移动到")};DropdownMenu(expanded,{expanded=false}){workStatusNames.forEach{(status,title)->DropdownMenuItem(text={Text(title)},enabled=status!=item.workText("status"),onClick={expanded=false;move(item,status)})}}}
}
@Composable private fun WorkBoard(rows:List<JsonObject>,readable:Boolean,editable:Boolean,open:(String)->Unit,move:(JsonObject,String)->Unit){
    Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(12.dp)){
        workStatusNames.forEach{(status,title)->val cards=rows.filter{it.workText("status")==status};Column(Modifier.width(248.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(title+" · "+cards.size,style=MaterialTheme.typography.titleMedium)
            cards.forEach{card->key(card.workText("id")){Card(Modifier.fillMaxWidth()){Column(Modifier.padding(10.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                TextButton(onClick={open(card.workText("id"))},enabled=readable){Text(card.workText("title"),maxLines=3,overflow=TextOverflow.Ellipsis)}
                Text(workPriorityNames[card.workText("priority")].orEmpty()+(if(card.workYes("overdue"))" · 已逾期" else "")+(if(card.workYes("archived"))" · 已归档" else ""),style=MaterialTheme.typography.bodySmall)
                (card["assignee"] as? JsonObject)?.let{Text(it.workText("name"),style=MaterialTheme.typography.bodySmall)}
                val deadline=card.workText("dueDate").ifEmpty{card.workText("dueAt")};if(deadline.isNotEmpty())Text(deadline+" · "+card.workText("timeZone"),style=MaterialTheme.typography.bodySmall)
                WorkMove(card,editable,move)
            }}}}
            if(cards.isEmpty())Text("此状态暂无工作项",style=MaterialTheme.typography.bodySmall)
        }}
    }
}
@Composable private fun WorkTable(rows:List<JsonObject>,readable:Boolean,editable:Boolean,open:(String)->Unit,move:(JsonObject,String)->Unit){
    Column(Modifier.horizontalScroll(rememberScrollState()).width(760.dp)){
        Row(Modifier.padding(horizontal=12.dp,vertical=8.dp)){Text("工作项",Modifier.weight(3f));Text("状态",Modifier.weight(1.2f));Text("负责人",Modifier.weight(1.2f));Text("优先级",Modifier.weight(1f));Text("截止",Modifier.weight(2f));Spacer(Modifier.width(80.dp))}
        rows.forEach{card->key(card.workText("id")){HorizontalDivider();Row(Modifier.padding(horizontal=12.dp,vertical=4.dp),horizontalArrangement=Arrangement.spacedBy(8.dp)){
            TextButton(onClick={open(card.workText("id"))},enabled=readable,modifier=Modifier.weight(3f)){Text(card.workText("title"),maxLines=2,overflow=TextOverflow.Ellipsis)}
            Text((workStatusNames[card.workText("status")]?:card.workText("status"))+(if(card.workYes("archived"))" · 已归档" else ""),Modifier.weight(1.2f))
            Text((card["assignee"] as? JsonObject)?.workText("name").orEmpty().ifEmpty{"—"},Modifier.weight(1.2f))
            Text(workPriorityNames[card.workText("priority")].orEmpty(),Modifier.weight(1f))
            Text(card.workText("dueDate").ifEmpty{card.workText("dueAt")}.ifEmpty{"—"}+(if(card.workYes("overdue"))" · 已逾期" else ""),Modifier.weight(2f))
            Box(Modifier.width(80.dp)){WorkMove(card,editable,move)}
        }}}
    }
}

@Composable private fun WorkChoice(label:String,rows:List<Pair<String,String>>,selected:String,enabled:Boolean,choose:(String)->Unit){var expanded by remember{mutableStateOf(false)};Column{Text(label,style=MaterialTheme.typography.labelLarge);Box{OutlinedButton(onClick={expanded=true},enabled=enabled){Text(rows.find{it.first==selected}?.second?:"明确选择")};DropdownMenu(expanded,{expanded=false}){rows.forEach{(id,name)->DropdownMenuItem(text={Text(name)},onClick={choose(id);expanded=false})}}}}}
@Composable private fun WorkEditDialog(edit:WorkEditor,working:Boolean,waiting:Boolean,problem:String,dismiss:()->Unit,save:(JsonObject)->Unit){
    val value=edit.snapshot;var title by remember(edit){mutableStateOf(value.workText("title"))};var objective by remember(edit){mutableStateOf(value.workText("objective"))};var status by remember(edit){mutableStateOf(value.workText("status"))};var priority by remember(edit){mutableStateOf(value.workText("priority"))};var deadline by remember(edit){mutableStateOf(value.workText("dueDate").ifEmpty{value.workText("dueAt")})};var zone by remember(edit){mutableStateOf(value.workText("timeZone"))};var answer by remember(edit){mutableStateOf("")};var localError by remember(edit){mutableStateOf("")};val enabled=!working&&!waiting
    var assigned by remember(edit){mutableStateOf(value["assignee"] as? JsonObject)};var archived by remember(edit){mutableStateOf(value.workYes("archived"))};val planning=edit.kind=="item-create"||value.workYes("canPlan");val roles=value.workRows("roles").toMutableList();(value["assignee"] as? JsonObject)?.let{original->if(roles.none{it["id"]==original["id"]&&it["revision"]==original["revision"]})roles.add(original)};val roleKey:(JsonObject)->String={it.workText("id")+":"+it.workText("revision")}
    AlertDialog(onDismissRequest={if(!working)dismiss()},title={Text(when(edit.kind){"item-create"->"创建工作项";"item-edit"->"编辑这个原修订";else->"答复这个原问题"})},text={Column(Modifier.heightIn(max=520.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){if(problem.isNotEmpty())Text(problem,color=MaterialTheme.colorScheme.error);if(localError.isNotEmpty())Text(localError,color=MaterialTheme.colorScheme.error)
        if(planning){WorkChoice("分派助手",listOf("" to "未分派")+roles.map{roleKey(it) to (it.workText("name")+" · 修订 "+it.workText("revision"))},assigned?.let(roleKey).orEmpty(),enabled){selected->assigned=roles.find{roleKey(it)==selected}};if(edit.kind=="item-edit")Row{Text("归档");Switch(checked=archived,onCheckedChange={archived=it},enabled=enabled)}}
        if(edit.kind=="item-edit"||edit.kind=="item-create"){OutlinedTextField(title,{title=it},label={Text("名称")},enabled=enabled);OutlinedTextField(objective,{objective=it},label={Text("工作要求")},enabled=enabled);WorkChoice("规划状态",workStatusNames.toList(),status,enabled){status=it};WorkChoice("优先级",workPriorityNames.toList(),priority,enabled){priority=it};OutlinedTextField(deadline,{deadline=it},label={Text("截止日期或带时区的时刻；空白清除")},enabled=enabled);OutlinedTextField(zone,{zone=it},label={Text("IANA 时区")},enabled=enabled);Text(if(edit.kind=="item-create")"只保存工作项规划；不会启动执行。" else "保留原修订保存；冲突时不会覆盖他人改动。",style=MaterialTheme.typography.bodySmall)}else{Text(edit.child?.workText("text")?:value.workText("question"));OutlinedTextField(answer,{answer=it},label={Text("本次原答复")},enabled=enabled,minLines=3)}
    }},confirmButton={TextButton(onClick={try{localError="";val fields=buildJsonObject{when(edit.kind){"item-edit","item-create"->{require(title.isNotBlank()&&objective.isNotBlank());if(edit.kind=="item-edit")put("revision",value.workNumber("revision"));put("title",title);put("objective",objective);put("status",status);put("priority",priority);val day=Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}").matches(deadline);put("dueDate",if(day)JsonPrimitive(deadline)else JsonNull);put("dueAt",if(deadline.isNotBlank()&&!day)JsonPrimitive(deadline)else JsonNull);put("timeZone",zone);if(planning){put("assignee",assigned?.let{ref->buildJsonObject{put("id",ref.getValue("id"));put("revision",ref.getValue("revision"))}}?:JsonNull);if(edit.kind=="item-edit")put("archived",archived)}};"run-answer"->{put("answer",answer);put("version",value.getValue("answerVersion"))};else->{put("answer",answer);put("childId",edit.child!!.getValue("childId"));put("questionId",edit.child.getValue("questionId"))}}};save(fields)}catch(error:Throwable){localError=error.message?:"核对原字段。"}},enabled=enabled){Text("提交这个原请求")}},dismissButton={TextButton(onClick=dismiss,enabled=!working){Text("返回；未知请求仍保留")}})
}
