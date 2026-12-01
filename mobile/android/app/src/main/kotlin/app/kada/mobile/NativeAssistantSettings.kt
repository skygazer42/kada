package app.kada.mobile

import android.graphics.BitmapFactory
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import app.kada.mobile.core.*
import java.util.Base64
import kotlinx.coroutines.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*

// OpenMaus Identity/Model/Permissions sections adapted to original Kada role revisions in Compose.
// Fixed source/license map: third_party/OpenMausBot/NATIVE-ASSISTANT-ANDROID-SOURCES.json.
private fun JsonObject.settingText(key:String)=(this[key] as? JsonPrimitive)?.contentOrNull.orEmpty()
private fun JsonObject.settingYes(key:String)=(this[key] as? JsonPrimitive)?.booleanOrNull==true
private fun JsonObject.settingRows(key:String)=(this[key] as? JsonArray)?.map{it.jsonObject}?:emptyList()
private fun JsonObject.settingStrings(key:String)=(this[key] as? JsonArray)?.map{it.jsonPrimitive.content}?:emptyList()
private fun JsonObject.settingNumber(key:String)=requireNotNull((this[key] as? JsonPrimitive)?.longOrNull){"原修订不可用，请刷新。"}
private fun JsonElement.canonicalSetting():JsonElement=when(this){is JsonObject->JsonObject(toSortedMap().mapValues{it.value.canonicalSetting()});is JsonArray->JsonArray(map{it.canonicalSetting()});else->this}
private fun settingModelKey(value:JsonElement?)=(value as? JsonObject)?.let{it.settingText("provider")+"/"+it.settingText("modelId")}.orEmpty()
private fun settingsHash(value:String):String{require(Regex("[a-f0-9]{64}").matches(value)){"原项目身份不可用。"};return value}

@Serializable private data class AssistantEdit(val projectId:String,val roleId:String?,val original:JsonObject,val catalog:JsonObject,val fields:JsonObject){
    fun body():JsonObject{
        val settings=buildJsonObject{
            put("name",fields.settingText("name"));put("description",fields.settingText("description"));put("instructions",fields.settingText("instructions"))
            val tools=fields.settingText("toolsText").lines().map{it.trim()}.filter{it.isNotEmpty()};put("tools",JsonArray(tools.map(::JsonPrimitive)))
            for(name in listOf("model","memoryScope","skills","browserProfile","thinkingLevel","appearance"))put(name,fields[name]?:JsonNull)
        }
        return buildJsonObject{
            if(roleId!=null)put("revision",original.getValue("revision"))
            for((name,value)in settings){
                if(roleId==null){if(name in setOf("name","description","instructions","tools","model")||name=="memoryScope"&&value.jsonPrimitive.content!="shared"||name!="memoryScope"&&value !is JsonNull)put(name,value)}
                else{val prior=if(name=="memoryScope")original[name]?:JsonPrimitive("shared") else original[name]?:JsonNull;val normalized=if(name=="tools")JsonArray(value.jsonArray.sortedBy{it.jsonPrimitive.content}) else value;if(normalized.canonicalSetting()!=prior.canonicalSetting())put(name,value)}
            }
        }
    }
}

private class AssistantSettingsState(val client:PortalClient,val pairingId:String,private val store:DeviceStore,private val scope:CoroutineScope){
    var directory by mutableStateOf<List<JsonObject>>(emptyList());var projectId by mutableStateOf<String?>(null);var state by mutableStateOf<JsonObject?>(null);var roleId by mutableStateOf<String?>(null);var role by mutableStateOf<JsonObject?>(null)
    var busy by mutableStateOf(false);var pending by mutableStateOf<AssistantSettingsCommand?>(null);var journalReady by mutableStateOf(true);var problem by mutableStateOf("");var notice by mutableStateOf("");var editor by mutableStateOf<AssistantEdit?>(null)
    private var active=true;private var job:Job?=null;private val key="assistant-settings:${client.host.computer.id}:${client.host.accountId}:${client.host.deviceId}:$pairingId"
    val editable get()=active&&!busy&&journalReady&&pending==null
    init{try{val raw=store.draft(key);if(raw.isNotEmpty())pending=Json.decodeFromString<AssistantSettingsCommand>(raw)}catch(error:Throwable){journalReady=false;problem="原助手设置待续记录不可读，保留记录并停止新写入。"}}
    fun launch(work:suspend()->Unit){if(!active||busy)return;busy=true;problem=if(journalReady)"" else "原待续记录不可用，停止新写入。";job=scope.launch{try{work()}catch(error:CancellationException){throw error}catch(error:Throwable){if(active){problem=error.message?:"原助手设置请求未完成";if(error is PortalHttpError&&error.status in listOf(401,403,404)){state=null;role=null}}}finally{if(active)busy=false}}}
    fun attempt(work:()->Unit){if(!active)return;try{work()}catch(error:Throwable){problem=error.message?:"核对原助手设置。"}}
    private suspend fun session():JsonObject{val current=client.session();require(current.settingText("pairingId")==pairingId&&current.settingText("accountId")==client.host.accountId&&current.settingText("deviceId")==client.host.deviceId){"原电脑或配对已变化，不向新身份续办。"};return current}
    suspend fun refresh(){
        session();val projects=client.request("/remote/api/assistant-projects").jsonArray.map{it.jsonObject};if(!active)return;directory=projects
        val id=projectId?:return;if(projects.none{it.settingText("id")==id}){state=null;role=null;error("原项目分享已撤回。")};val current=client.request("/remote/api/assistant-projects/${settingsHash(id)}/state").jsonObject
        val selected=roleId;val detail=selected?.let{require(Regex("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}").matches(it));client.request("/remote/api/assistant-projects/$id/roles/$it").jsonObject}
        if(active&&projectId==id){state=current;if(roleId==selected)role=detail}
    }
    fun project(id:String){if(busy)return;attempt{settingsHash(id);projectId=id;state=null;roleId=null;role=null;launch{refresh()}}}
    fun projects(){if(busy)return;projectId=null;state=null;roleId=null;role=null}
    fun openRole(id:String){if(busy)return;attempt{require(Regex("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}").matches(id));roleId=id;role=null;launch{refresh()}}}
    fun roles(){if(busy)return;roleId=null;role=null}
    private fun draftKey(project:String,role:String?)="$key:editor:$project:${role?:"new"}"
    fun edit(create:Boolean=false){attempt{
        require(editable);val project=requireNotNull(projectId);val catalog=requireNotNull(state);val original=if(create)buildJsonObject{}else requireNotNull(role);require(create||!original.settingYes("archived")&&!original.settingYes("editingBlocked")){"归档或含保护值的助手请回原宿主处理。"};val id=if(create)null else original.settingText("id")
        val raw=store.draft(draftKey(project,id));if(raw.isNotEmpty()){val saved=Json.decodeFromString<AssistantEdit>(raw);require(saved.projectId==project&&saved.roleId==id){"原草稿身份不匹配，保留记录。"};editor=saved;return@attempt}
        val frozen=buildJsonObject{for(name in listOf("models","defaultModel","skills","browserProfiles","windows","project"))catalog[name]?.let{put(name,it)}}
        val fields=buildJsonObject{for(name in listOf("name","description","instructions"))put(name,original.settingText(name));put("toolsText",original.settingStrings("tools").joinToString("\n"));put("model",original["model"]?:JsonNull);put("memoryScope",original["memoryScope"]?:JsonPrimitive("shared"));for(name in listOf("skills","browserProfile","thinkingLevel","appearance"))put(name,original[name]?:JsonNull)}
        editor=AssistantEdit(project,id,original,frozen,fields)
    }}
    fun update(edit:AssistantEdit){attempt{require(editable&&editor?.projectId==edit.projectId&&editor?.roleId==edit.roleId);store.draft(draftKey(edit.projectId,edit.roleId),Json.encodeToString(edit));editor=edit}}
    fun command(edit:AssistantEdit):AssistantSettingsCommand{
        require(editable&&projectId==edit.projectId&&(edit.roleId==null||roleId==edit.roleId)){"原编辑目标已变化，重新打开后再提交。"};val body=edit.body();require(edit.roleId==null||body.size>1){"没有需要保存的改动。"}
        val kind=if(edit.roleId==null)"create" else "update"
        val request=store.sendId("$key:intent:${edit.projectId}:$kind:${edit.roleId.orEmpty()}",body.canonicalSetting().toString())
        return AssistantSettingsCommand(client.host.computer.id,client.host.accountId,client.host.deviceId,pairingId,edit.projectId,kind,request,buildJsonObject{body.forEach{(name,value)->put(name,value)};put("requestId",request)},edit.roleId)
    }
    private fun record(command:AssistantSettingsCommand){require(journalReady);store.draft(key,Json.encodeToString(command));pending=command}
    private fun clear(command:AssistantSettingsCommand){store.draft("$key:last",Json.encodeToString(command));store.draft(key,"");pending=null}
    private fun finish(command:AssistantSettingsCommand){
        store.finishSendId("$key:intent:${command.projectId}:${command.kind}:${command.roleId.orEmpty()}",command.requestId)
        val body=JsonObject(command.body.filterKeys{it!="requestId"});val draft=draftKey(command.projectId,command.roleId);val raw=store.draft(draft)
        if(raw.isNotEmpty()){val saved=Json.decodeFromString<AssistantEdit>(raw);if(saved.body().canonicalSetting()==body.canonicalSetting())store.draft(draft,"")}
        editor?.let{edit->if(edit.projectId==command.projectId&&edit.roleId==command.roleId&&edit.body().canonicalSetting()==body.canonicalSetting())editor=null}
        clear(command);notice="原助手设置已记录；已有任务和会话仍使用其原固定版本。"
    }
    private suspend fun receipt(command:AssistantSettingsCommand):JsonObject{val result=client.request(command.receiptPath,"POST",command.query()).jsonObject;require(command.matchesReceipt(result)){"原助手设置回执身份不匹配，保留原命令。"};return result}
    fun submit(command:AssistantSettingsCommand){launch{
        require(pending==null||pending==command){"先处理原待续助手设置。"};require(command.belongs(client.host,session())){"原身份已变化。"}
        if(pending==null&&command.kind=="update"){val current=client.request(command.path).jsonObject;require(!current.settingYes("archived")&&!current.settingYes("editingBlocked")&&current["revision"]==command.body["revision"]){"原助手已归档、受保护或修订已变化；保留原草稿，不自动采用新修订。"}}
        currentCoroutineContext().ensureActive();record(command);currentCoroutineContext().ensureActive()
        try{require(command.accepts(client.request(command.path,command.method,command.body).jsonObject)){"原响应不匹配，结果待确认。"}}
        catch(error:PortalHttpError){if(error.status in 400..499&&error.status !in listOf(408,429)){val result=receipt(command);if(result["result"] is JsonNull){clear(command);throw error};require(command.acceptsReceipt(result)){"原助手设置回执不匹配。"}}else throw error}
        if(!active)return@launch;finish(command);refresh()
    }}
    fun saveEditor(){attempt{val edit=requireNotNull(editor);submit(command(edit))}}
    fun readReceipt(){val command=pending?:return;launch{require(command.belongs(client.host,session()));val result=receipt(command);if(!active)return@launch;if(command.acceptsReceipt(result)){finish(command);refresh()}else if(result["result"] is JsonNull)notice="尚无匹配原回执，保留请求；可核对后续办相同内容。" else error("原回执不匹配，保留请求。")}}
    fun stopWaiting(){if(busy)return;pending?.let{attempt{clear(it);notice="仅结束本机等待，原命令/草稿和宿主记录保留；未取消或重做。"}}}
    fun close(){active=false;job?.cancel();client.close()}
}

@Composable fun NativeAssistantSettings(client:PortalClient,pairingId:String,store:DeviceStore,onBack:()->Unit,modifier:Modifier=Modifier){
    val scope=rememberCoroutineScope();val lifecycle=LocalLifecycleOwner.current.lifecycle;val model=remember(client,pairingId){AssistantSettingsState(client.fork(),pairingId,store,scope)}
    LaunchedEffect(model){model.launch{model.refresh()};while(true){delay(3500);if(lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)&&!model.busy&&model.editor==null)model.launch{model.refresh()}}};DisposableEffect(model){onDispose{model.close()}}
    Column(modifier,verticalArrangement=Arrangement.spacedBy(8.dp)){
        Row{TextButton(onClick=onBack){Text("原电脑")};Text("助手设置",style=MaterialTheme.typography.titleMedium);TextButton(onClick={model.launch{model.refresh()}},enabled=!model.busy){Text("刷新")}}
        if(model.problem.isNotEmpty())Text(model.problem,color=MaterialTheme.colorScheme.error);if(model.notice.isNotEmpty())Text(model.notice,style=MaterialTheme.typography.bodySmall)
        model.pending?.let{command->Card{Column(Modifier.padding(10.dp)){Text(if(command.kind=="create")"原助手创建待确认" else "原助手修改待确认");Text(command.requestId,style=MaterialTheme.typography.bodySmall);Row{TextButton(onClick={model.readReceipt()},enabled=!model.busy){Text("读原回执")};TextButton(onClick={model.submit(command)},enabled=!model.busy){Text("续办原请求")}};TextButton(onClick={model.stopWaiting()},enabled=!model.busy){Text("仅结束本机等待")}}}
        LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(10.dp)){
            val state=model.state;val role=model.role
            if(model.projectId==null){items(model.directory,key={it.settingText("id")}){project->OutlinedButton(onClick={model.project(project.settingText("id"))},enabled=!model.busy,modifier=Modifier.fillMaxWidth()){Text(project.settingText("project"))}};if(model.directory.isEmpty())item{Text(if(model.busy)"正在读取授权项目…" else "当前原配对未获助手设置项目授权。")}}
            else if(state==null){item{Text("原项目尚未读取。")}}
            else if(model.roleId==null||role==null){item{TextButton(onClick={model.projects()},enabled=!model.busy){Text("授权项目")};Text(state.settingText("project"),style=MaterialTheme.typography.titleMedium);TextButton(onClick={model.edit(true)},enabled=model.editable){Text("在此原项目新建助手")}};items(state.settingRows("roles"),key={it.settingText("id")}){row->OutlinedButton(onClick={model.openRole(row.settingText("id"))},enabled=!model.busy,modifier=Modifier.fillMaxWidth()){Column{Text(row.settingText("name")+if(row.settingYes("archived"))"（已归档）" else "");Text("修订 "+row.settingText("revision"),style=MaterialTheme.typography.bodySmall)}}};if(state.settingRows("roles").isEmpty())item{Text("此原项目还没有助手。")}}
            else{
                item{TextButton(onClick={model.roles()},enabled=!model.busy){Text("项目助手列表")};Text(role.settingText("name"),style=MaterialTheme.typography.titleLarge);Text("原修订 "+role.settingText("revision"));AssistantAppearance(role["appearance"] as? JsonObject,role.settingText("name"));Text(role.settingText("description"));if(role.settingYes("editingBlocked"))Text("此助手含宿主保护值，请回原宿主编辑。")else if(role.settingYes("archived"))Text("此助手已归档，请回原宿主处理。")else Button(onClick={model.edit()},enabled=model.editable){Text("编辑此原修订")}}
                item{Text("指令",style=MaterialTheme.typography.titleMedium);SelectionContainer{Text(role.settingText("instructions"))};Text("模型："+settingModelKey(role["model"]).ifEmpty{"项目默认"});Text("推理："+role.settingText("thinkingLevel").ifEmpty{"Pi 默认"});Text("记忆："+(if(role.settingText("memoryScope")=="isolated")"此助手私有" else "共享项目"));Text("浏览器："+role.settingText("browserProfile").ifEmpty{"项目默认"});Text("工具："+role.settingStrings("tools").joinToString("、"));Text("Skills："+(role["skills"] as? JsonArray)?.joinToString{it.jsonObject.settingText("name")+"@"+it.jsonObject.settingText("version").take(12)}.orEmpty())}
            }
        }
        if(model.busy)LinearProgressIndicator(Modifier.fillMaxWidth())
    }
    model.editor?.let{edit->AssistantSettingsEditor(model,edit)}
}

@Composable private fun SettingsChoice(label:String,rows:List<Pair<String,String>>,selected:String,enabled:Boolean,choose:(String)->Unit){var expanded by remember{mutableStateOf(false)};Column{Text(label,style=MaterialTheme.typography.labelLarge);Box{OutlinedButton(onClick={expanded=true},enabled=enabled){Text(rows.find{it.first==selected}?.second?:selected.ifEmpty{"明确选择"})};DropdownMenu(expanded,{expanded=false}){rows.forEach{(value,text)->DropdownMenuItem(text={Text(text)},onClick={choose(value);expanded=false})}}}}}
@Composable private fun AssistantAppearance(value:JsonObject?,name:String){
    if(value==null)return;val color=value.settingText("color");val avatar=value["avatar"] as? JsonObject;val bytes=remember(avatar){avatar?.let{nativeTemplateAvatarBytes(it)}};val image=remember(bytes){bytes?.let{val bounds=BitmapFactory.Options().apply{inJustDecodeBounds=true};BitmapFactory.decodeByteArray(it,0,it.size,bounds);if(bounds.outWidth>0&&bounds.outHeight>0&&bounds.outWidth<=16384&&bounds.outHeight<=16384&&bounds.outWidth.toLong()*bounds.outHeight<=64000000){val options=BitmapFactory.Options();var sample=1;while(bounds.outWidth/sample>256||bounds.outHeight/sample>256)sample*=2;options.inSampleSize=sample;BitmapFactory.decodeByteArray(it,0,it.size,options)}else null}}
    val shape=when(avatar?.settingText("crop")){"square"->RectangleShape;"rounded"->RoundedCornerShape(10.dp);else->CircleShape};Row(horizontalArrangement=Arrangement.spacedBy(10.dp)){Box(Modifier.size(48.dp).clip(shape).background(Color(templateAppearanceColors[color]?:0xff9ca3afL))){if(image!=null)Image(image.asImageBitmap(),"$name 的头像",Modifier.fillMaxSize(),contentScale=ContentScale.Crop)};Column{Text("颜色：$color");if(avatar!=null&&image==null)Text("原头像无法显示，数据仍保留。");Text(listOf(value.settingText("mascotExpression"),value.settingText("mascotBody")).filter{it.isNotEmpty()}.joinToString(" · "))}}
}

@Composable private fun AssistantSettingsEditor(model:AssistantSettingsState,edit:AssistantEdit){
    val context=LocalContext.current;val scope=rememberCoroutineScope();val fields=edit.fields;var localError by remember(edit.projectId,edit.roleId){mutableStateOf("")};var readingAvatar by remember{mutableStateOf(false)}
    fun set(name:String,value:JsonElement){model.update(edit.copy(fields=buildJsonObject{fields.forEach{(key,item)->put(key,item)};put(name,value)}))}
    fun appearance(change:(JsonObject)->JsonObject){val original=fields["appearance"] as? JsonObject?:buildJsonObject{};set("appearance",change(original))}
    val picker=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){uri:Uri?->if(uri!=null){readingAvatar=true;val targetProject=edit.projectId;val targetRole=edit.roleId;scope.launch{try{val avatar=withContext(Dispatchers.IO){val mime=context.contentResolver.getType(uri);require(mime in setOf("image/png","image/jpeg","image/webp")){"请选择 PNG、JPEG 或 WebP 原图片。"};val bytes=context.contentResolver.openInputStream(uri)?.use{input->val out=java.io.ByteArrayOutputStream();val buffer=ByteArray(8192);while(true){val count=input.read(buffer);if(count<0)break;require(out.size()+count<=65536){"头像最多 64 KiB。"};out.write(buffer,0,count)};out.toByteArray()}?:error("原图片不可读。" );buildJsonObject{put("mime",requireNotNull(mime));put("data",Base64.getEncoder().encodeToString(bytes));put("crop",((fields["appearance"] as? JsonObject)?.get("avatar") as? JsonObject)?.settingText("crop")?.takeIf{it in setOf("circle","rounded","square")}?:"circle")}.also{require(nativeTemplateAvatarBytes(it)!=null){"原图片字节与 MIME 不匹配。"}}};val current=model.editor;if(current!=null&&current.projectId==targetProject&&current.roleId==targetRole&&model.editable){val look=current.fields["appearance"] as? JsonObject?:buildJsonObject{};require(look.settingText("color") in AssistantSettingsCommand.colors){"先明确选择一个外观颜色。"};model.update(current.copy(fields=buildJsonObject{current.fields.forEach{(key,item)->put(key,item)};put("appearance",buildJsonObject{look.forEach{(key,item)->put(key,item)};put("avatar",avatar)})}))}}catch(error:CancellationException){throw error}catch(error:Throwable){localError=error.message?:"读取原头像失败。"}finally{readingAvatar=false}}}}
    val enabled=model.editable&&!readingAvatar
    AlertDialog(onDismissRequest={if(!model.busy&&!readingAvatar)model.editor=null},title={Text(if(edit.roleId==null)"新建项目助手" else "编辑原助手修订 "+edit.original.settingText("revision"))},text={Column(Modifier.heightIn(max=570.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
        if(localError.isNotEmpty())Text(localError,color=MaterialTheme.colorScheme.error);if(model.problem.isNotEmpty())Text(model.problem,color=MaterialTheme.colorScheme.error)
        Text("修改只保存此原项目定义；不改变已有任务的固定版本，也不启动执行。",style=MaterialTheme.typography.bodySmall)
        OutlinedTextField(fields.settingText("name"),{set("name",JsonPrimitive(it))},label={Text("名称")},enabled=enabled);OutlinedTextField(fields.settingText("description"),{set("description",JsonPrimitive(it))},label={Text("说明")},enabled=enabled,minLines=2);OutlinedTextField(fields.settingText("instructions"),{set("instructions",JsonPrimitive(it))},label={Text("指令")},enabled=enabled,minLines=4)
        val catalog=edit.catalog.settingRows("models");val currentModel=settingModelKey(fields["model"]);val models=mutableListOf("" to "使用项目默认模型");catalog.forEach{models+=settingModelKey(it) to (it.settingText("name")+" · "+it.settingText("provider"))};if(currentModel.isNotEmpty()&&models.none{it.first==currentModel})models+=currentModel to (currentModel+"（当前不可用）")
        SettingsChoice("模型",models,currentModel,enabled){key->set("model",catalog.find{settingModelKey(it)==key}?.let{buildJsonObject{put("provider",it.getValue("provider"));put("modelId",it.getValue("modelId"))}}?:if(key.isEmpty())JsonNull else fields.getValue("model"))}
        val effective=if(currentModel.isEmpty())settingModelKey(edit.catalog["defaultModel"])else currentModel;val levels=catalog.find{settingModelKey(it)==effective}?.settingStrings("thinkingLevels")?:emptyList();val effort=fields.settingText("thinkingLevel");val efforts=mutableListOf("" to "使用 Pi 默认");levels.forEach{efforts+=it to it};if(effort.isNotEmpty()&&effort !in levels)efforts+=effort to (effort+"（当前模型不支持）");SettingsChoice("推理级别",efforts,effort,enabled){set("thinkingLevel",if(it.isEmpty())JsonNull else JsonPrimitive(it))}
        val browsers=mutableListOf("" to "使用项目默认浏览器");edit.catalog.settingRows("browserProfiles").forEach{browsers+=it.settingText("name") to (it.settingText("name")+if(it.settingYes("connected"))"" else "（未连接）")};val browser=fields.settingText("browserProfile");if(browser.isNotEmpty()&&browsers.none{it.first==browser})browsers+=browser to (browser+"（当前不可用）");SettingsChoice("浏览器配置",browsers,browser,enabled){set("browserProfile",if(it.isEmpty())JsonNull else JsonPrimitive(it))}
        SettingsChoice("记忆范围",listOf("shared" to "共享项目记忆","isolated" to "此助手私有记忆"),fields.settingText("memoryScope"),enabled){set("memoryScope",JsonPrimitive(it))}
        OutlinedTextField(fields.settingText("toolsText"),{set("toolsText",JsonPrimitive(it))},label={Text("允许的工具，每行一个准确名称")},enabled=enabled,minLines=3);Text("没有自动勾选默认工具；输入是此定义的工具范围，每次动作仍由宿主原权限处理。",style=MaterialTheme.typography.bodySmall)
        val assigned=fields["skills"] !is JsonNull;SettingsChoice("Skills",listOf("project" to "使用项目默认 Skills","assigned" to "选择固定版本"),if(assigned)"assigned" else "project",enabled){set("skills",if(it=="project")JsonNull else JsonArray(emptyList()))}
        if(assigned){val selected=(fields["skills"] as? JsonArray)?.map{it.jsonObject}?:emptyList();val skills=edit.catalog.settingRows("skills").filter{it.settingYes("enabled")&&it["issue"].let{it==null||it is JsonNull}}.flatMap{skill->skill.settingStrings("versions").map{version->buildJsonObject{put("name",skill.getValue("name"));put("version",version)}}}.toMutableList();selected.forEach{pin->if(skills.none{it==pin})skills+=pin};skills.forEach{pin->val chosen=selected.any{it==pin};Row{Checkbox(chosen,{checked->set("skills",JsonArray((if(checked)selected.filterNot{it.settingText("name")==pin.settingText("name")}+pin else selected.filterNot{it==pin}).sortedBy{it.settingText("name")}))},enabled=enabled);Text(pin.settingText("name")+" · "+pin.settingText("version").take(12))}}}
        val look=fields["appearance"] as? JsonObject;AssistantAppearance(look,fields.settingText("name"));SettingsChoice("外观颜色",listOf("" to "默认外观")+AssistantSettingsCommand.colors.map{it to it},look?.settingText("color").orEmpty(),enabled){color->if(color.isEmpty())set("appearance",JsonNull)else appearance{old->buildJsonObject{old.forEach{(key,item)->put(key,item)};put("color",color)}}}
        if(look!=null){OutlinedTextField(look.settingText("mascotExpression"),{value->appearance{old->buildJsonObject{old.forEach{(key,item)->if(key!="mascotExpression")put(key,item)};if(value.isNotBlank())put("mascotExpression",value)}}},label={Text("形象表情说明（仅文字）")},enabled=enabled);OutlinedTextField(look.settingText("mascotBody"),{value->appearance{old->buildJsonObject{old.forEach{(key,item)->if(key!="mascotBody")put(key,item)};if(value.isNotBlank())put("mascotBody",value)}}},label={Text("形象身体说明（仅文字）")},enabled=enabled);TextButton(onClick={picker.launch(arrayOf("image/png","image/jpeg","image/webp"))},enabled=enabled){Text("选择本机头像，最多 64 KiB")};val avatar=look["avatar"] as? JsonObject;if(avatar!=null){SettingsChoice("头像裁剪",listOf("circle" to "圆形","rounded" to "圆角","square" to "方形"),avatar.settingText("crop"),enabled){crop->appearance{old->buildJsonObject{old.forEach{(key,item)->put(key,item)};put("avatar",buildJsonObject{avatar.forEach{(key,item)->put(key,item)};put("crop",crop)})}}};TextButton(onClick={appearance{old->JsonObject(old.filterKeys{it!="avatar"})}},enabled=enabled){Text("移除头像")}}}
        if(readingAvatar)Text("正在读取所选本机图片…")
    }},confirmButton={TextButton(onClick={model.saveEditor()},enabled=enabled){Text("保存原助手定义")}},dismissButton={TextButton(onClick={model.editor=null},enabled=!model.busy&&!readingAvatar){Text("返回，保留草稿")}})
}
