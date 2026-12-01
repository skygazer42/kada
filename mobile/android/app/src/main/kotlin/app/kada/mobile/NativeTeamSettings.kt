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
import kotlinx.coroutines.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*

// Fixed Rakazo GroupPanel picker and OpenMaus original explicit group members, adapted to native definitions.
// Sources/Apache-2.0 map: third_party/Rakazo/NATIVE-TEAM-ANDROID-SOURCES.json.
private fun JsonObject.teamText(key:String)=(this[key] as? JsonPrimitive)?.contentOrNull.orEmpty()
private fun JsonObject.teamYes(key:String)=(this[key] as? JsonPrimitive)?.booleanOrNull==true
private fun JsonObject.teamRows(key:String)=(this[key] as? JsonArray)?.map{it.jsonObject}?:emptyList()
private fun JsonObject.teamNumber(key:String)=requireNotNull((this[key] as? JsonPrimitive)?.longOrNull){"原团队/助手版本不可用。"}
private fun JsonElement.teamCanonical():JsonElement=when(this){is JsonObject->JsonObject(toSortedMap().mapValues{it.value.teamCanonical()});is JsonArray->JsonArray(map{it.teamCanonical()});else->this}
private fun teamProjectId(value:String):String{require(Regex("[a-f0-9]{64}").matches(value)){"原团队项目身份不可用。"};return value}
private fun teamUUID(value:String):String{require(Regex("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}").matches(value)){"原团队/助手身份不可用。"};return value}
private fun teamMember(row:JsonObject)=buildJsonObject{put("id",teamUUID(row.teamText("id")));put("revision",row.teamNumber("revision"));put("name",row.teamText("name"))}

@Serializable private data class NativeTeamEdit(val projectId:String,val teamId:String?,val original:JsonObject,val roles:List<JsonObject>,val title:String,val members:List<JsonObject>){
    fun body()=buildJsonObject{if(teamId!=null)put("revision",original.getValue("revision"));put("title",title);put("members",JsonArray(members.map{member->buildJsonObject{put("id",member.getValue("id"));put("revision",member.getValue("revision"))}}))}
}
private class TeamSettingsState(val client:PortalClient,val pairingId:String,private val store:DeviceStore,private val scope:CoroutineScope){
    var directory by mutableStateOf<List<JsonObject>>(emptyList());var projectId by mutableStateOf<String?>(null);var state by mutableStateOf<JsonObject?>(null);var selected by mutableStateOf<String?>(null)
    var busy by mutableStateOf(false);var problem by mutableStateOf("");var notice by mutableStateOf("");var pending by mutableStateOf<TeamSettingsCommand?>(null);var journalReady by mutableStateOf(true);var editor by mutableStateOf<NativeTeamEdit?>(null)
    private var active=true;private var job:Job?=null;private val key="team-settings:${client.host.computer.id}:${client.host.accountId}:${client.host.deviceId}:$pairingId"
    val editable get()=active&&!busy&&pending==null&&journalReady
    init{try{val raw=store.draft(key);if(raw.isNotEmpty())pending=Json.decodeFromString<TeamSettingsCommand>(raw)}catch(error:Throwable){journalReady=false;problem="原团队设置待续记录不可读，保留原记录并停止新写入。"}}
    fun launch(work:suspend()->Unit){if(!active||busy)return;busy=true;problem=if(journalReady)"" else "原待续记录不可用，停止新写入。";job=scope.launch{try{work()}catch(error:CancellationException){throw error}catch(error:Throwable){if(active){problem=error.message?:"原团队定义操作未完成";if(error is PortalHttpError&&error.status in listOf(401,403,404)){state=null;selected=null}}}finally{if(active)busy=false}}}
    fun attempt(work:()->Unit){if(!active)return;try{work()}catch(error:Throwable){problem=error.message?:"核对原团队定义。"}}
    private suspend fun session():JsonObject{val current=client.session();require(current.teamText("pairingId")==pairingId&&current.teamText("accountId")==client.host.accountId&&current.teamText("deviceId")==client.host.deviceId){"原电脑/账户/配对已变化，不向新身份续办。"};return current}
    private fun safeState(value:JsonObject,id:String):JsonObject{
        require(value.teamText("projectId")==id&&value.teamNumber("minMembers")==2L&&value.teamNumber("maxMembers")==8L){"原团队项目合同已变化。"}
        val teams=value.teamRows("teams").map{row->val members=row.teamRows("members").map(::teamMember);require(row.teamNumber("revision")>0&&members.size in 2..8&&members.map{it.teamText("id")}.distinct().size==members.size);buildJsonObject{put("id",teamUUID(row.teamText("id")));put("title",row.teamText("title"));put("revision",row.getValue("revision"));put("control",row.getValue("control"));put("editable",row.teamYes("editable"));put("members",JsonArray(members))}}
        val roles=value.teamRows("roles").map{row->require(row.teamNumber("revision")>0);buildJsonObject{teamMember(row).forEach{(key,value)->put(key,value)};put("archived",row.teamYes("archived"))}}
        return buildJsonObject{put("projectId",id);put("minMembers",2);put("maxMembers",8);put("teams",JsonArray(teams));put("roles",JsonArray(roles))}
    }
    suspend fun refresh(){session();val projects=client.request("/remote/api/team-projects").jsonArray.map{row->val original=row.jsonObject;buildJsonObject{put("id",teamProjectId(original.teamText("id")));put("project",original.getValue("project"))}};if(!active)return;directory=projects;val id=projectId?:return;if(projects.none{it.teamText("id")==id}){state=null;selected=null;error("原团队定义项目权限已撤回。")};val current=safeState(client.request("/remote/api/team-projects/$id/state").jsonObject,id);if(active&&projectId==id){state=current;if(selected!=null&&current.teamRows("teams").none{it.teamText("id")==selected})selected=null}}
    fun project(id:String){if(busy)return;attempt{teamProjectId(id);projectId=id;state=null;selected=null;launch{refresh()}}}
    fun projects(){if(busy)return;projectId=null;state=null;selected=null}
    fun open(id:String){if(busy)return;attempt{teamUUID(id);require(state?.teamRows("teams")?.any{it.teamText("id")==id}==true);selected=id}}
    fun teams(){if(!busy)selected=null}
    private fun draftKey(project:String,team:String?)="$key:editor:$project:${team?:"new"}"
    fun edit(create:Boolean=false){attempt{
        require(editable);val project=requireNotNull(projectId);val current=requireNotNull(state);val original=if(create)buildJsonObject{}else requireNotNull(current.teamRows("teams").find{it.teamText("id")==selected});require(create||original.teamYes("editable")){"原团队跨项目或暂不能修改，只显示原定义。"};val team=if(create)null else original.teamText("id")
        val raw=store.draft(draftKey(project,team));if(raw.isNotEmpty()){val saved=Json.decodeFromString<NativeTeamEdit>(raw);require(saved.projectId==project&&saved.teamId==team){"原草稿身份不匹配，保留原记录。"};editor=saved;return@attempt}
        editor=NativeTeamEdit(project,team,original,current.teamRows("roles"),original.teamText("title"),original.teamRows("members"))
    }}
    fun update(edit:NativeTeamEdit){attempt{require(editable&&editor?.projectId==edit.projectId&&editor?.teamId==edit.teamId);store.draft(draftKey(edit.projectId,edit.teamId),Json.encodeToString(edit));editor=edit}}
    fun command(edit:NativeTeamEdit):TeamSettingsCommand{
        require(editable&&projectId==edit.projectId&&(edit.teamId==null||selected==edit.teamId)){"原团队目标已变化，请重新打开原编辑。"};val fields=edit.body();val kind=if(edit.teamId==null)"create" else "update";val request=store.sendId("$key:intent:${edit.projectId}:$kind:${edit.teamId.orEmpty()}",fields.teamCanonical().toString())
        return TeamSettingsCommand(client.host.computer.id,client.host.accountId,client.host.deviceId,pairingId,edit.projectId,kind,request,buildJsonObject{fields.forEach{(key,value)->put(key,value)};put("requestId",request)},edit.teamId)
    }
    private fun record(command:TeamSettingsCommand){require(journalReady);store.draft(key,Json.encodeToString(command));pending=command}
    private fun clear(command:TeamSettingsCommand){store.draft("$key:last",Json.encodeToString(command));store.draft(key,"");pending=null}
    private fun finish(command:TeamSettingsCommand){
        store.finishSendId("$key:intent:${command.projectId}:${command.kind}:${command.teamId.orEmpty()}",command.requestId);val fields=JsonObject(command.body.filterKeys{it!="requestId"});val draft=draftKey(command.projectId,command.teamId);val raw=store.draft(draft)
        if(raw.isNotEmpty()){val saved=Json.decodeFromString<NativeTeamEdit>(raw);if(saved.body().teamCanonical()==fields.teamCanonical())store.draft(draft,"")}
        editor?.let{edit->if(edit.projectId==command.projectId&&edit.teamId==command.teamId&&edit.body().teamCanonical()==fields.teamCanonical())editor=null}
        clear(command);notice="原团队定义已保存；没有派工、发送消息或开启执行。"
    }
    private suspend fun receipt(command:TeamSettingsCommand):JsonObject{val reply=client.request(command.receiptPath,"POST",command.query()).jsonObject;require(command.matchesReceipt(reply)){"原团队回执身份不匹配，保留原请求。"};return reply}
    fun submit(command:TeamSettingsCommand){launch{
        require(pending==null||pending==command){"先处理原团队待续请求。"};require(command.belongs(client.host,session()))
        if(pending==null){val projects=client.request("/remote/api/team-projects").jsonArray;require(projects.any{it.jsonObject.teamText("id")==command.projectId}){"原团队项目管理授权已撤回。"};if(command.kind=="update"){val current=safeState(client.request("/remote/api/team-projects/${command.projectId}/state").jsonObject,command.projectId).teamRows("teams").find{it.teamText("id")==command.teamId};require(current!=null&&current.teamYes("editable")&&current["revision"]==command.body["revision"]){"原团队修订或可编辑范围已变化，保留原草稿，不自动换成员版本。"}}}
        currentCoroutineContext().ensureActive();record(command);currentCoroutineContext().ensureActive()
        try{require(command.accepts(client.request(command.path,command.method,command.body).jsonObject)){"原团队响应没有匹配的请求回执，结果待确认。"}}
        catch(error:PortalHttpError){if(error.status in 400..499&&error.status !in listOf(408,429)){val original=receipt(command);if(original["result"] is JsonNull){clear(command);throw error};require(command.acceptsReceipt(original)){"原团队回执不匹配，保留请求。"}}else throw error}
        if(!active)return@launch;finish(command);refresh()
    }}
    fun saveEditor(){attempt{submit(command(requireNotNull(editor)))}}
    fun readReceipt(){val command=pending?:return;launch{require(command.belongs(client.host,session()));val original=receipt(command);if(!active)return@launch;if(command.acceptsReceipt(original)){finish(command);refresh()}else if(original["result"] is JsonNull)notice="尚无原记录，请保留同一请求，核对后明确续办。" else error("原回执不匹配，保留待续请求。")}}
    fun stopWaiting(){if(busy)return;pending?.let{attempt{clear(it);notice="仅结束本机等待；原命令、草稿和宿主记录保留，没有取消或重做。"}}}
    fun close(){active=false;job?.cancel();client.close()}
}

@Composable fun NativeTeamSettings(source:PortalClient,pairingId:String,store:DeviceStore,onClose:()->Unit,modifier:Modifier=Modifier){
    val scope=rememberCoroutineScope();val lifecycle=LocalLifecycleOwner.current.lifecycle;val model=remember(source,pairingId){TeamSettingsState(source.fork(),pairingId,store,scope)}
    LaunchedEffect(model){model.launch{model.refresh()};while(true){delay(3500);if(lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)&&!model.busy&&model.editor==null)model.launch{model.refresh()}}};DisposableEffect(model){onDispose{model.close()}}
    Column(modifier,verticalArrangement=Arrangement.spacedBy(8.dp)){
        Row{TextButton(onClick=onClose){Text("原电脑")};Text("团队设置",style=MaterialTheme.typography.titleMedium);TextButton(onClick={model.launch{model.refresh()}},enabled=!model.busy){Text("刷新")}}
        if(model.problem.isNotEmpty())Text(model.problem,color=MaterialTheme.colorScheme.error);if(model.notice.isNotEmpty())Text(model.notice,style=MaterialTheme.typography.bodySmall)
        model.pending?.let{command->Card{Column(Modifier.padding(10.dp)){Text(if(command.kind=="create")"原团队创建待确认" else "原团队修改待确认");Text(command.requestId,style=MaterialTheme.typography.bodySmall);Row{TextButton(onClick={model.readReceipt()},enabled=!model.busy){Text("读原回执")};TextButton(onClick={model.submit(command)},enabled=!model.busy){Text("续办原请求")}};TextButton(onClick={model.stopWaiting()},enabled=!model.busy){Text("仅结束本机等待")}}}
        LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(10.dp)){
            val state=model.state;val selected=state?.teamRows("teams")?.find{it.teamText("id")==model.selected}
            if(model.projectId==null){items(model.directory,key={it.teamText("id")}){project->OutlinedButton(onClick={model.project(project.teamText("id"))},enabled=!model.busy,modifier=Modifier.fillMaxWidth()){Text(project.teamText("project"))}};if(model.directory.isEmpty())item{Text(if(model.busy)"正在读取获授权的团队项目…" else "当前原配对尚未获团队定义项目管理授权。")}}
            else if(state==null)item{Text("原团队项目尚未读取。")}
            else if(selected==null){item{TextButton(onClick={model.projects()},enabled=!model.busy){Text("授权项目")};Text(model.directory.find{it.teamText("id")==model.projectId}?.teamText("project").orEmpty());TextButton(onClick={model.edit(true)},enabled=model.editable){Text("新建本项目团队")};Text("定义管理不授予团队消息、文件、历史、工作流或执行权限。",style=MaterialTheme.typography.bodySmall)};items(state.teamRows("teams"),key={it.teamText("id")}){team->OutlinedButton(onClick={model.open(team.teamText("id"))},enabled=!model.busy,modifier=Modifier.fillMaxWidth()){Column{Text(team.teamText("title"));Text("修订 "+team.teamText("revision")+" · "+team.teamRows("members").size+" 位成员"+if(team.teamYes("editable"))"" else " · 只读",style=MaterialTheme.typography.bodySmall)}}};if(state.teamRows("teams").isEmpty())item{Text("此原项目尚无团队定义。")}}
            else{item{TextButton(onClick={model.teams()},enabled=!model.busy){Text("本项目团队")};Text(selected.teamText("title"),style=MaterialTheme.typography.titleLarge);Text("原修订 "+selected.teamText("revision")+" · "+selected.teamText("control"));if(selected.teamYes("editable"))Button(onClick={model.edit()},enabled=model.editable){Text("编辑此原团队定义")}else Text("跨项目或当前不可编辑的原团队，只显示最小定义；请在原宿主处理。",style=MaterialTheme.typography.bodySmall)};items(selected.teamRows("members"),key={it.teamText("id")}){member->Text(member.teamText("name")+" · 修订 "+member.teamText("revision"))}}
        }
        if(model.busy)LinearProgressIndicator(Modifier.fillMaxWidth())
    }
    model.editor?.let{edit->TeamDefinitionEditor(edit,model)}
}

@Composable private fun TeamDefinitionEditor(edit:NativeTeamEdit,model:TeamSettingsState){
    var query by remember(edit.projectId,edit.teamId){mutableStateOf("")}
    fun members(next:List<JsonObject>){model.update(edit.copy(members=next))}
    val offered=edit.roles.filter{!it.teamYes("archived")};val choices=(offered+edit.members.filter{pin->offered.none{it["id"]==pin["id"]&&it["revision"]==pin["revision"]}}).distinctBy{it.teamText("id")+"@"+it.teamText("revision")}
    AlertDialog(onDismissRequest={if(!model.busy)model.editor=null},title={Text(if(edit.teamId==null)"新建团队定义" else "编辑原团队修订 "+edit.original.teamText("revision"))},text={Column(Modifier.heightIn(max=550.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
        if(model.problem.isNotEmpty())Text(model.problem,color=MaterialTheme.colorScheme.error)
        Text("明确选择 2–8 个不同助手及其原修订；不会自动采用后来修改的版本。只保存定义，不派工。",style=MaterialTheme.typography.bodySmall)
        OutlinedTextField(edit.title,{model.update(edit.copy(title=it))},label={Text("团队名称")},enabled=model.editable)
        Text("已选 ${edit.members.size} 位原成员",style=MaterialTheme.typography.titleSmall)
        edit.members.forEachIndexed{index,pin->Row{Text("${index+1}. "+pin.teamText("name")+" · r"+pin.teamText("revision"),Modifier.weight(1f));TextButton(onClick={members(edit.members.filterIndexed{i,_->i!=index})},enabled=model.editable){Text("移除")}}}
        OutlinedTextField(query,{query=it},label={Text("筛选原助手目录")},enabled=model.editable)
        choices.filter{query.isBlank()||(it.teamText("name")+" "+it.teamText("id")).contains(query,true)}.forEach{role->val selected=edit.members.any{it["id"]==role["id"]&&it["revision"]==role["revision"]};val old=edit.members.find{it["id"]==role["id"]};val available=offered.any{it["id"]==role["id"]&&it["revision"]==role["revision"]}
            Card{Column(Modifier.padding(8.dp)){Text(role.teamText("name")+" · 原修订 "+role.teamText("revision")+if(available)"" else "（保留旧固定版本，当前目录未列出）");Row{if(selected)Text("已选",style=MaterialTheme.typography.bodySmall)else TextButton(onClick={val next=teamMember(role);members(if(old==null)edit.members+next else edit.members.map{if(it["id"]==next["id"])next else it})},enabled=model.editable&&(old!=null||edit.members.size<8)&&available){Text(if(old==null)"选择此原版本" else "明确换为此版本")}}}}
        }
    }},confirmButton={TextButton(onClick={model.saveEditor()},enabled=model.editable&&edit.members.size in 2..8&&edit.title.isNotBlank()){Text("保存原团队定义")}},dismissButton={TextButton(onClick={model.editor=null},enabled=!model.busy){Text("返回，保留草稿")}})
}
