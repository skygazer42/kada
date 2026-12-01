package app.kada.mobile

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import app.kada.mobile.core.*
import kotlinx.coroutines.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*

// Fixed OpenMaus package/import and Rakazo PageReviewComments flows, rendered in Compose.
// Reference maps: third_party/OpenMausBot/SHARE-SOURCES.json; third_party/Rakazo/SAVED-PAGE-SOURCES.json.
private fun JsonObject.libraryText(key:String)=(this[key] as? JsonPrimitive)?.contentOrNull.orEmpty()
private fun JsonObject.libraryYes(key:String)=(this[key] as? JsonPrimitive)?.booleanOrNull==true
private fun JsonObject.libraryRows(key:String)=(this[key] as? JsonArray)?.map{it.jsonObject}?:emptyList()
private fun JsonObject.libraryNumber(key:String)=requireNotNull((this[key] as? JsonPrimitive)?.longOrNull){"原版本不可用，请刷新。"}
private val libraryNames=linkedMapOf("agents" to "助手","skills" to "Skills","playbooks" to "操作手册","rooms" to "团队","routines" to "例行任务","connections" to "应用连接","presets" to "助手预设")
private val installStatuses=mapOf("pending" to "等待主人审批","approved" to "已批准，等待宿主安装","installed" to "已安装","declined" to "已拒绝","cancelled" to "已撤回")
private val libraryCommands=mapOf("template-install" to "申请安装模板","template-cancel" to "撤回安装申请","page-comment" to "添加页面评论","page-resolve" to "更新评论处理状态","page-data" to "保存页面数据")

@Serializable private data class LibraryEdit(val kind:String,val resourceId:String,val snapshot:JsonObject,val fields:JsonObject)
private fun LibraryEdit.body():JsonObject=when(kind){
    "template-install"->buildJsonObject{put("digest",snapshot.getValue("digest"));put("selection",fields.getValue("selection"))}
    "page-data"->buildJsonObject{for(key in listOf("revision","version","generation"))put(key,snapshot.getValue(key));put("value",Json.parseToJsonElement(fields.libraryText("dataText")))}
    else->buildJsonObject{put("version",snapshot.getValue("currentVersion"));put("section",fields.libraryText("section").trim());put("body",fields.libraryText("body").trim());val occurrence=fields.libraryText("occurrence");if(occurrence.isNotBlank())put("sectionOccurrence",occurrence.toInt())}
}
private fun LibraryEdit.matches(command:SharedLibraryCommand):Boolean{if(kind!=command.kind||resourceId!=command.resourceId)return false;return if(kind=="page-data"&&command.body["mode"]==JsonPrimitive("merge"))PageDataMerge.matchesDraft(command.body,snapshot,Json.parseToJsonElement(fields.libraryText("dataText")),(fields["mergeChoices"] as? JsonArray)?:JsonArray(emptyList()))else body()==JsonObject(command.body.filterKeys{it!="requestId"})}

private class SharedLibraryState(val client:PortalClient,val pairingId:String,private val store:DeviceStore,private val scope:CoroutineScope){
    var category by mutableStateOf("");var capabilities by mutableStateOf<JsonObject>(buildJsonObject{});var directory by mutableStateOf<List<JsonObject>>(emptyList())
    var selected by mutableStateOf<String?>(null);var value by mutableStateOf<JsonObject?>(null);var comments by mutableStateOf<List<JsonObject>>(emptyList());var data by mutableStateOf<JsonObject?>(null);var pageVersion by mutableStateOf<Long?>(null)
    var busy by mutableStateOf(false);var problem by mutableStateOf("");var notice by mutableStateOf("");var pending by mutableStateOf<SharedLibraryCommand?>(null);var journalReady by mutableStateOf(true)
    var editor by mutableStateOf<LibraryEdit?>(null);var source by mutableStateOf<String?>(null);var preview by mutableStateOf<JsonObject?>(null)
    var mergePlan by mutableStateOf<JsonObject?>(null);private var mergeInput:JsonObject?=null;private var mergeText=""
    private var active=true;private var job:Job?=null
    private val key="shared-library:${client.host.computer.id}:${client.host.accountId}:${client.host.deviceId}:$pairingId"
    init{try{val raw=store.draft(key);if(raw.isNotEmpty())pending=Json.decodeFromString<SharedLibraryCommand>(raw)}catch(error:Throwable){journalReady=false;problem="原模板/页面待续记录不可读，保留记录并停止新写入。"}}
    val editable get()=active&&!busy&&journalReady&&pending==null
    val mergeReady get()=mergePlan!=null&&mergeInput!=null&&editor?.fields?.libraryText("dataText")==mergeText
    fun launch(work:suspend()->Unit){if(!active||busy)return;busy=true;problem=if(journalReady)"" else "原待续记录不可用，停止新写入。";job=scope.launch{try{work()}catch(error:CancellationException){throw error}catch(error:Throwable){if(active){problem=error.message?:"原模板/页面请求未完成";if(error is PortalHttpError&&error.status in listOf(401,403,404)){value=null;comments=emptyList();data=null;source=null;preview=null}}}finally{if(active)busy=false}}}
    fun attempt(work:()->Unit){try{work()}catch(error:Throwable){problem=error.message?:"核对原请求字段。"}}
    private suspend fun session():JsonObject{val reply=client.session();require(reply.libraryText("pairingId")==pairingId&&reply.libraryText("accountId")==client.host.accountId&&reply.libraryText("deviceId")==client.host.deviceId){"原配对已变化，不向新身份续办。"};return reply}
    private fun prefix()=when(category){"templates"->"/remote/api/shared-templates";"requests"->"/remote/api/template-install-requests";else->"/remote/api/shared-pages"}
    suspend fun refresh(){
        val current=session();if(!active)return;capabilities=current
        if(category.isEmpty())category=when{current.libraryYes("sharedTemplates")->"templates";current.libraryYes("templateInstalls")->"requests";else->"pages"}
        val path=prefix();val rows=client.request(path).jsonArray.map{it.jsonObject};if(!active)return;directory=rows
        val id=selected?:return;val detail=client.request("$path/$id").jsonObject
        val review=if(category=="pages")client.request("$path/$id/comments").jsonObject.libraryRows("items")else emptyList()
        val saved=if(category=="pages"&&detail.libraryYes("dataEnabled"))client.request("$path/$id/data").jsonObject else null
        if(active&&selected==id){value=detail;comments=review;data=saved;if(category=="pages"&&pageVersion==null)pageVersion=detail.libraryNumber("currentVersion")}
    }
    fun choose(next:String){if(busy)return;category=next;selected=null;value=null;comments=emptyList();data=null;pageVersion=null;preview=null;launch{refresh()}}
    fun open(id:String){if(busy)return;require(when(category){"templates"->Regex("[a-z0-9][a-z0-9-]{0,47}");"requests"->Regex("[a-f0-9]{64}");else->Regex("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}")}.matches(id));selected=id;value=null;comments=emptyList();data=null;pageVersion=null;preview=null;launch{refresh()}}
    fun directoryView(){if(busy)return;selected=null;value=null;comments=emptyList();data=null;pageVersion=null;preview=null}
    private fun draftKey(kind:String,id:String)="$key:editor:$kind:$id"
    fun edit(kind:String,snapshot:JsonObject){attempt{
        require(editable);val id=requireNotNull(selected);val raw=store.draft(draftKey(kind,id));val saved=if(raw.isEmpty())null else Json.decodeFromString<LibraryEdit>(raw)
        require(saved==null||saved.kind==kind&&saved.resourceId==id){"原草稿身份不匹配，保留原记录。"}
        mergePlan=null;mergeInput=null;mergeText="";if(saved!=null){editor=saved;return@attempt}
        val fields=when(kind){"template-install"->buildJsonObject{put("selection",buildJsonObject{SharedLibraryCommand.components.keys.forEach{put(it,JsonArray(emptyList()))}})};"page-data"->buildJsonObject{put("dataText",snapshot.getValue("value").toString())};else->buildJsonObject{put("section","");put("body","");put("occurrence","")}}
        val frozen=buildJsonObject{when(kind){"template-install"->{for(field in listOf("digest","release"))put(field,snapshot.getValue(field));for(component in SharedLibraryCommand.components.keys)put(component,JsonArray(snapshot.libraryRows(component).map{row->JsonObject(row.filterKeys{it in setOf("key","name","label")} )}))};"page-data"->{for(field in listOf("revision","version","generation","value"))put(field,snapshot.getValue(field));snapshot["baseToken"]?.let{put("baseToken",it)}};else->put("currentVersion",snapshot.getValue("currentVersion"))}}
        editor=LibraryEdit(kind,id,frozen,fields)
    }}
    fun saveEdit(edit:LibraryEdit){attempt{require(active&&editable&&editor?.kind==edit.kind&&editor?.resourceId==edit.resourceId);store.draft(draftKey(edit.kind,edit.resourceId),Json.encodeToString(edit));editor=edit;mergePlan=null;mergeInput=null}}
    fun previewMerge(){attempt{val edit=requireNotNull(editor);require(editable&&edit.kind=="page-data"&&selected==edit.resourceId);val text=edit.fields.libraryText("dataText");val choices=(edit.fields["mergeChoices"] as? JsonArray)?:JsonArray(emptyList());val input=PageDataMerge.previewInput(edit.snapshot,Json.parseToJsonElement(text),choices);launch{session();currentCoroutineContext().ensureActive();val plan=client.request("/remote/api/shared-pages/${edit.resourceId}/data","POST",input).jsonObject;PageDataMerge.validatePreview(input,plan);if(active&&editor==edit&&selected==edit.resourceId){mergeText=text;mergeInput=input;mergePlan=plan;notice="合并预览只读；核对完整结果后明确保存。"}}}}
    fun chooseMerge(path:String,choice:String){attempt{val edit=requireNotNull(editor);val oldPlan=mergePlan;require(editable&&edit.kind=="page-data"&&choice in setOf("local","remote")&&oldPlan?.libraryRows("conflicts")?.any{it.libraryText("path")==path}==true);val rows=(edit.fields["mergeChoices"] as? JsonArray)?.filter{it.jsonObject.libraryText("path")!=path}?:emptyList();val next=edit.copy(fields=buildJsonObject{edit.fields.forEach{(key,value)->put(key,value)};put("mergeChoices",JsonArray(rows+buildJsonObject{put("path",path);put("choose",choice)}))});saveEdit(next);mergePlan=oldPlan;notice="已更改冲突选择，请再次预览完整合并。"}}
    fun resetMergeChoices(){attempt{val edit=requireNotNull(editor);require(editable&&edit.kind=="page-data");saveEdit(edit.copy(fields=buildJsonObject{edit.fields.forEach{(key,value)->if(key!="mergeChoices")put(key,value)}}));notice="已清除本次冲突选择，原草稿和基准保留；请重新预览。"}}
    fun commitMerge(){attempt{val edit=requireNotNull(editor);val input=requireNotNull(mergeInput);val plan=requireNotNull(mergePlan);require(editable&&edit.kind=="page-data"&&edit.fields.libraryText("dataText")==mergeText){"草稿已变化，重新预览后再保存。"};val fields=PageDataMerge.commitFields(input,plan);submit(command("page-data",edit.resourceId,fields))}}
    fun command(kind:String,id:String,fields:JsonObject,commentId:String?=null):SharedLibraryCommand{require(editable&&selected==id){"原资源已变化，重新选择后再提交。"};val fingerprint=JsonObject(fields.toSortedMap()).toString();val request=store.sendId("$key:intent:$kind:$id:${commentId.orEmpty()}",fingerprint);return SharedLibraryCommand(client.host.computer.id,client.host.accountId,client.host.deviceId,pairingId,kind,id,request,buildJsonObject{fields.forEach{(key,value)->put(key,value)};put("requestId",request)},commentId)}
    private fun record(command:SharedLibraryCommand){require(journalReady);store.draft(key,Json.encodeToString(command));pending=command}
    private fun clear(command:SharedLibraryCommand){store.draft("$key:last",Json.encodeToString(command));store.draft(key,"");pending=null}
    private fun finish(command:SharedLibraryCommand){
        store.finishSendId("$key:intent:${command.kind}:${command.resourceId}:${command.commentId.orEmpty()}",command.requestId)
        val draft=draftKey(command.kind,command.resourceId);val raw=store.draft(draft)
        if(raw.isNotEmpty()){val saved=Json.decodeFromString<LibraryEdit>(raw);if(saved.matches(command)){store.draft(draft,"");if(editor==saved)editor=null}}
        editor?.let{edit->if(edit.matches(command))editor=null};mergePlan=null;mergeInput=null
        clear(command);notice=if(command.kind=="template-install")"原安装请求已记录，依赖组件以主人看到的完整计划为准。" else "已确认原请求记录。"
    }
    private suspend fun receipt(command:SharedLibraryCommand):JsonObject?{
        if(command.kind=="template-install")return client.request(command.receiptPath).jsonArray.map{it.jsonObject}.find{it.libraryText("requestId")==command.requestId}?.also{require(command.accepts(it)){"原安装请求内容不匹配。"}}
        if(command.kind=="template-cancel"){val row=client.request(command.receiptPath).jsonObject;return if(command.accepts(row))row else null}
        val row=client.request(command.receiptPath,"POST",command.query()).jsonObject;require(command.matchesReceipt(row)){"原页面回执身份不匹配。"};if(row["result"] is JsonNull)return null;require(command.acceptsReceipt(row)){"原页面回执不匹配。"};return row
    }
    fun submit(command:SharedLibraryCommand){launch{require(pending==null||pending==command){"先处理原待续请求。"};require(command.belongs(client.host,session()));currentCoroutineContext().ensureActive();record(command);currentCoroutineContext().ensureActive();try{require(command.accepts(client.request(command.path,"POST",command.body).jsonObject)){"原响应不匹配，结果待确认。"}}catch(error:PortalHttpError){if(error.status in 400..499&&error.status !in listOf(408,429)){val row=receipt(command);if(row==null){clear(command);throw error}}else throw error};if(!active)return@launch;finish(command);refresh()}}
    fun readReceipt(){val command=pending?:return;launch{require(command.belongs(client.host,session()));val row=receipt(command);if(!active)return@launch;if(row==null)notice="尚未找到匹配的原记录，保留原请求供核对或明确续办。" else{finish(command);refresh()}}}
    fun stopWaiting(){if(busy)return;pending?.let{attempt{clear(it);notice="仅结束本机等待；宿主原请求和未发送草稿保留。"}}}
    fun issuePreview(){val id=selected?:return;val version=pageVersion?:return;launch{session();val row=client.request("/remote/api/shared-pages/$id/preview","POST",buildJsonObject{put("version",version)}).jsonObject;SharedLibraryCommand.preview(client.host,row.libraryText("url"),row.libraryNumber("expiresAt"));if(active&&selected==id&&pageVersion==version)preview=row}}
    fun readSource(){val id=selected?:return;val version=pageVersion?:return;launch{session();val row=client.request("/remote/api/shared-pages/$id/source?version=$version").jsonObject;require(row.libraryText("id")==id&&row.libraryNumber("version")==version);if(active&&selected==id&&pageVersion==version)source=row.libraryText("source")}}
    fun close(){active=false;job?.cancel();client.close()}
}

@Composable fun NativeSharedLibrary(client:PortalClient,pairingId:String,store:DeviceStore,onBack:()->Unit,modifier:Modifier=Modifier){
    val scope=rememberCoroutineScope();val context=LocalContext.current;val lifecycle=LocalLifecycleOwner.current.lifecycle
    val model=remember(client,pairingId){SharedLibraryState(client.fork(),pairingId,store,scope)}
    var decision by remember{mutableStateOf<SharedLibraryCommand?>(null)}
    LaunchedEffect(model){model.launch{model.refresh()};while(true){delay(3500);if(lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)&&!model.busy&&model.editor==null&&decision==null)model.launch{model.refresh()}}}
    DisposableEffect(model){onDispose{model.close()}}
    Column(modifier,verticalArrangement=Arrangement.spacedBy(8.dp)){
        Row{TextButton(onClick=onBack){Text("原电脑")};for((kind,flag,label)in listOf(Triple("templates","sharedTemplates","模板"),Triple("requests","templateInstalls","安装请求"),Triple("pages","sharedPages","页面")))if(model.capabilities.libraryYes(flag))TextButton(onClick={model.choose(kind)},enabled=!model.busy){Text(label)}}
        if(model.problem.isNotEmpty())Text(model.problem,color=MaterialTheme.colorScheme.error);if(model.notice.isNotEmpty())Text(model.notice,style=MaterialTheme.typography.bodySmall)
        model.pending?.let{command->Card{Column(Modifier.padding(10.dp)){Text("原请求待确认：${libraryCommands[command.kind]}");Text(command.requestId,style=MaterialTheme.typography.bodySmall);Row{TextButton(onClick={model.readReceipt()},enabled=!model.busy){Text("读原记录")};TextButton(onClick={model.submit(command)},enabled=!model.busy){Text("续办原请求")}};TextButton(onClick={model.stopWaiting()},enabled=!model.busy){Text("仅结束本机等待")}}}
        LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(10.dp)){
            val value=model.value
            if(value==null||model.selected==null){items(model.directory,key={it.libraryText(if(model.category=="templates")"slug" else "id")}){row->OutlinedButton(onClick={model.attempt{model.open(row.libraryText(if(model.category=="templates")"slug" else "id"))}},enabled=!model.busy,modifier=Modifier.fillMaxWidth()){Column{Text(row.libraryText(if(model.category=="pages")"title" else "name"));if(model.category=="requests")Text(installStatuses[row.libraryText("status")]?:row.libraryText("status"));if(model.category=="templates"){Text(row.libraryText("tagline"));NativeTemplateAppearanceSummary(row)}}}};if(model.directory.isEmpty())item{Text(if(model.busy)"正在读取获授权的目录…" else "当前原配对没有可见资源。")}}
            else{
                item{TextButton(onClick={model.directoryView()},enabled=!model.busy){Text("返回目录")};Text(value.libraryText(if(model.category=="pages")"title" else "name"),style=MaterialTheme.typography.titleLarge)}
                when(model.category){
                    "templates"->{item{Text(value.libraryText("summary"));Text("版本 ${value.libraryText("release")} · ${value.libraryText("license")}",style=MaterialTheme.typography.bodySmall);Text("来源摘要：${value.libraryText("digest")}",style=MaterialTheme.typography.bodySmall);if(value.libraryYes("canRequestInstall")&&model.capabilities.libraryYes("templateInstalls"))Button(onClick={model.edit("template-install",value)},enabled=model.editable){Text("选择组件，请求主人安装")}};libraryNames.forEach{(kind,label)->val rows=value.libraryRows(kind);if(rows.isNotEmpty()){item{Text(label,style=MaterialTheme.typography.titleMedium)};items(rows){row->val name=row.libraryText("name").ifEmpty{row.libraryText("label")};Column(verticalArrangement=Arrangement.spacedBy(5.dp)){Text(name+" · "+row.libraryText(if(kind=="skills")"name" else "key"));if(kind=="agents"||kind=="presets")NativeTemplateAppearance(value,kind,row.libraryText("key"),name)}}}}}
                    "requests"->{item{Text(installStatuses[value.libraryText("status")]?:value.libraryText("status"));Text("模板 ${value.libraryText("slug")} · ${value.libraryText("release")}");Text(value.libraryText("error"));Text("安装请求只提交意图；凭据、模型和工具权限由主人逐项处理。",style=MaterialTheme.typography.bodySmall);if(value.libraryText("status")=="pending")Button(onClick={model.attempt{decision=model.command("template-cancel",value.libraryText("id"),buildJsonObject{put("revision",value.getValue("revision"))})}},enabled=model.editable){Text("撤回此原安装请求")}};val selection=value["selection"] as? JsonObject;if(selection!=null)libraryNames.forEach{(kind,label)->item{Text(label+"："+(selection[kind] as? JsonArray)?.joinToString{it.jsonPrimitive.content}.orEmpty())}}}
                    else->{
                        item{Row{TextButton(onClick={model.issuePreview()},enabled=!model.busy){Text("生成所选版本预览")};if(value.libraryYes("canReadSource"))TextButton(onClick={model.readSource()},enabled=!model.busy){Text("查看原源码")}};Text("交互预览需手机浏览器能连接原电脑的 HTTPS 地址；原生评论与数据继续使用所选直连/中继。",style=MaterialTheme.typography.bodySmall)
                            model.preview?.let{preview->TextButton(onClick={model.attempt{val uri=SharedLibraryCommand.preview(client.host,preview.libraryText("url"),preview.libraryNumber("expiresAt"));context.startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(uri.toString())))}}){Text("打开刚生成的隔离预览")}}
                            Row(Modifier.horizontalScroll(rememberScrollState())){value.libraryRows("versions").forEach{version->TextButton(onClick={model.pageVersion=version.libraryNumber("version");model.preview=null},enabled=!model.busy){Text((if(model.pageVersion==version.libraryNumber("version"))"✓ " else "")+"v"+version.libraryText("version"))}}}
                        item{if(value.libraryYes("canComment"))Button(onClick={model.edit("page-comment",value)},enabled=model.editable&&model.pageVersion==value.libraryNumber("currentVersion")){Text("评论当前版本")};Text("审阅评论",style=MaterialTheme.typography.titleMedium)}
                        items(model.comments,key={it.libraryText("id")}){comment->Card{Column(Modifier.padding(10.dp)){Text("v${comment.libraryText("version")} · ${comment.libraryText("section")} · ${comment.libraryText("author")}",style=MaterialTheme.typography.labelLarge);Text(comment.libraryText("body"));val resolved=comment["resolvedAt"] !is JsonNull;if(comment.libraryYes("canResolve")&&value.libraryYes("canComment"))TextButton(onClick={model.attempt{decision=model.command("page-resolve",value.libraryText("id"),buildJsonObject{put("revision",comment.getValue("revision"));put("resolved",!resolved)},comment.libraryText("id"))}},enabled=model.editable){Text(if(resolved)"重新打开此评论" else "标记此评论已处理")}}}}
                        model.data?.let{data->item{Text("页面数据 · 修订 ${data.libraryText("revision")}",style=MaterialTheme.typography.titleMedium);SelectionContainer{Text(data.getValue("value").toString())};if(value.libraryYes("canEditData"))Button(onClick={model.edit("page-data",data)},enabled=model.editable){Text("编辑原数据修订")}}}
                    }
                }
            }
        }
        if(model.busy)LinearProgressIndicator(Modifier.fillMaxWidth())
    }
    decision?.let{command->AlertDialog(onDismissRequest={if(!model.busy)decision=null},title={Text(if(command.kind=="template-cancel")"撤回原安装请求" else "更新这条原评论")},text={Text("只提交当前显示的原修订和决定。")},confirmButton={TextButton(onClick={model.submit(command);decision=null},enabled=model.editable){Text("确认本次操作")}},dismissButton={TextButton(onClick={decision=null},enabled=!model.busy){Text("返回")}})}
    model.editor?.let{edit->LibraryEditor(edit,model)}
    model.source?.let{source->AlertDialog(onDismissRequest={model.source=null},title={Text("获授权的原页面源码")},text={SelectionContainer{Text(source,Modifier.heightIn(max=500.dp).verticalScroll(rememberScrollState()))}},confirmButton={TextButton(onClick={model.source=null}){Text("返回")}})}
}

@Composable private fun LibraryEditor(edit:LibraryEdit,model:SharedLibraryState){
    fun update(name:String,value:JsonElement){model.saveEdit(edit.copy(fields=buildJsonObject{edit.fields.forEach{(key,field)->put(key,field)};put(name,value)}))}
    AlertDialog(onDismissRequest={if(!model.busy)model.editor=null},title={Text(when(edit.kind){"template-install"->"选择原模板组件";"page-data"->"编辑页面数据";else->"评论当前页面"})},text={Column(Modifier.heightIn(max=520.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
        if(model.problem.isNotEmpty())Text(model.problem,color=MaterialTheme.colorScheme.error)
        Text("原版本："+edit.snapshot.libraryText(if(edit.kind=="template-install")"release" else if(edit.kind=="page-data")"version" else "currentVersion")+if(edit.kind=="page-data")" · 数据修订 "+edit.snapshot.libraryText("revision") else "",style=MaterialTheme.typography.bodySmall)
        if(edit.kind=="template-install"){
            Text("所需依赖会由宿主展开，主人审批完整安装计划；例行任务暂停、应用连接关闭。",style=MaterialTheme.typography.bodySmall)
            val selection=edit.fields.getValue("selection").jsonObject
            libraryNames.forEach{(kind,label)->val rows=edit.snapshot.libraryRows(kind);if(rows.isNotEmpty())Text(label,style=MaterialTheme.typography.titleMedium);rows.forEach{row->val key=row.libraryText(if(kind=="skills")"name" else "key");val names=selection.getValue(kind).jsonArray.map{it.jsonPrimitive.content};Row{Checkbox(key in names,{checked->val next=if(checked)names+key else names-key;update("selection",buildJsonObject{selection.forEach{(name,items)->put(name,if(name==kind)JsonArray(next.sorted().map(::JsonPrimitive))else items)})},enabled=model.editable);Text(row.libraryText("name").ifEmpty{row.libraryText("label")}+" · "+key)}}}
        }else if(edit.kind=="page-data"){Text("保存原版本、数据代次与修订；冲突后保留草稿，不自动覆盖。",style=MaterialTheme.typography.bodySmall);OutlinedTextField(edit.fields.libraryText("dataText"),{update("dataText",JsonPrimitive(it))},label={Text("JSON 数据")},enabled=model.editable,minLines=8,maxLines=15);LibraryMergeControls(edit,model)}
        else{OutlinedTextField(edit.fields.libraryText("section"),{update("section",JsonPrimitive(it))},label={Text("段落名称")},enabled=model.editable);OutlinedTextField(edit.fields.libraryText("occurrence"),{update("occurrence",JsonPrimitive(it))},label={Text("同名段落位置（0–79，可留空）")},enabled=model.editable);OutlinedTextField(edit.fields.libraryText("body"),{update("body",JsonPrimitive(it))},label={Text("评论")},enabled=model.editable,minLines=3)}
    }},confirmButton={TextButton(onClick={model.attempt{model.submit(model.command(edit.kind,edit.resourceId,edit.body()))}},enabled=model.editable){Text(if(edit.kind=="template-install")"提交安装申请" else "保存这个原请求")}},dismissButton={TextButton(onClick={model.editor=null},enabled=!model.busy){Text("返回，保留草稿")}})
}

@Composable private fun LibraryMergeControls(edit:LibraryEdit,model:SharedLibraryState){
    if(edit.snapshot["baseToken"]==null||edit.snapshot["value"]==null){Text("此旧草稿没有原基准凭证，保留 JSON；不能自动采用当前版本进行合并。",style=MaterialTheme.typography.bodySmall);return}
    Text("三方合并只组合原基准、此草稿与当前已保存数据。数组作为整体冲突，不猜测元素身份。",style=MaterialTheme.typography.bodySmall)
    if(model.notice.isNotEmpty())Text(model.notice,style=MaterialTheme.typography.bodySmall)
    Button(onClick={model.previewMerge()},enabled=model.editable){Text("预览三方合并")}
    if((edit.fields["mergeChoices"] as? JsonArray)?.isNotEmpty()==true)TextButton(onClick={model.resetMergeChoices()},enabled=model.editable){Text("清除冲突选择后重新预览")}
    model.mergePlan?.let{plan->
        Text("当前修订 ${plan.libraryText("revision")} · 未选择 ${plan.getValue("unresolved").jsonArray.size} 项",style=MaterialTheme.typography.titleSmall)
        val choices=(edit.fields["mergeChoices"] as? JsonArray)?.map{it.jsonObject}?:emptyList()
        plan.libraryRows("conflicts").forEach{conflict->Card{Column(Modifier.padding(10.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            val path=conflict.libraryText("path");Text(path.ifEmpty{"根节点"},style=MaterialTheme.typography.labelLarge)
            for((key,label)in listOf("base" to "原基准","local" to "本地草稿","remote" to "当前已保存")){val side=conflict.getValue(key).jsonObject;Text(label,style=MaterialTheme.typography.labelMedium);SelectionContainer{Text(if(side.libraryYes("exists"))side.getValue("value").toString()else "（此属性不存在）",style=MaterialTheme.typography.bodySmall)}}
            Row{for((choice,label)in listOf("local" to "保留草稿","remote" to "采用当前值"))TextButton(onClick={model.chooseMerge(path,choice)},enabled=model.editable){Text((if(choices.any{it.libraryText("path")==path&&it.libraryText("choose")==choice})"✓ "else "")+label)}}
        }}}
        if(plan.containsKey("value")){Text("完整合并结果",style=MaterialTheme.typography.labelLarge);SelectionContainer{Text(plan.getValue("value").toString(),style=MaterialTheme.typography.bodySmall)}}
        Button(onClick={model.commitMerge()},enabled=model.editable&&model.mergeReady&&plan.getValue("unresolved").jsonArray.isEmpty()){Text("确认保存这个合并")}
    }
    model.pending?.takeIf{it.kind=="page-data"&&it.resourceId==edit.resourceId}?.let{pending->Text("原请求结果待确认，返回后可读取原记录或续办；草稿保留。",style=MaterialTheme.typography.bodySmall);TextButton(onClick={model.readReceipt()},enabled=!model.busy){Text("读取原合并记录")}}
}
