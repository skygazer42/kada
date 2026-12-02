package app.kada.mobile

import android.webkit.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import app.kada.mobile.core.PortalClient
import app.kada.mobile.core.PortalHttpError
import kotlinx.coroutines.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*
import java.io.ByteArrayInputStream
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.atomic.AtomicInteger

// Existing native protected journal and isolated desktop-page bridge, hosting the shared Suparagent-derived canvas.
// Source/license: third_party/Suparagent/NATIVE-WORKFLOW-EDITOR-SOURCES.json.
private fun JsonObject.canvasText(key:String)=(this[key] as? JsonPrimitive)?.contentOrNull.orEmpty()
private fun editorKey(client:PortalClient,pairing:String,schedules:Boolean=false)="${if(schedules)"workflow-schedules" else "workflow-editors"}:${client.host.computer.id}:${client.host.accountId}:${client.host.deviceId}:$pairing"
private val editorUUID=Regex("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}")
@Serializable private data class WorkflowSaveIntent(val computerId:String,val accountId:String,val deviceId:String,val pairingId:String,val roomId:String,val grantId:String,val body:JsonObject,val version:Int=1,val schedules:Boolean=false){
    init{require(version==1&&Regex("[a-f0-9]{64}").matches(pairingId)&&editorUUID.matches(roomId)&&editorUUID.matches(grantId)&&body.toString().toByteArray().size<=1024*1024);require(Regex("[A-Za-z0-9_-]{1,100}").matches(body.canvasText("requestId"))&&Regex("[a-z][a-z0-9-]{0,47}").matches(body.canvasText("id")));require((body["revision"]?.jsonPrimitive?.longOrNull?:-1)>=0&&(body["room_revision"]?.jsonPrimitive?.longOrNull?:0)>0)}
    fun belongs(client:PortalClient,pairing:String)=computerId==client.host.computer.id&&accountId==client.host.accountId&&deviceId==client.host.deviceId&&pairingId==pairing
    private fun revisionMatches(value:JsonObject):Boolean{val original=body.getValue("revision").jsonPrimitive.long;val actual=value["revision"]?.jsonPrimitive?.longOrNull?:return false;return if(!schedules)actual==original+1 else when(body.canvasText("operation")){"create","update"->actual==original+1;"run"->actual==original;"pause","resume","cancel"->actual==original||actual==original+1;else->false}}
    fun accepted(value:JsonObject)=value.canvasText("roomId")==roomId&&value.canvasText("grantId")==grantId&&value.canvasText("requestId")==body.canvasText("requestId")&&value.canvasText("id")==body.canvasText("id")&&revisionMatches(value)&&(!schedules||value["recorded"]?.jsonPrimitive?.booleanOrNull==true&&value["roomRevision"]==body["room_revision"]&&value["operation"]==body["operation"])
    fun receipt(value:JsonObject):Boolean{val result=value["result"] as? JsonObject?:return false;return value.canvasText("roomId")==roomId&&value.canvasText("grantId")==grantId&&value.canvasText("requestId")==body.canvasText("requestId")&&result["recorded"]?.jsonPrimitive?.booleanOrNull==true&&result.canvasText("id")==body.canvasText("id")&&revisionMatches(result)&&(!schedules||accepted(result))}
}
private class WorkflowCanvasBridge(val client:PortalClient,val pairing:String,val roomId:String,val grantId:String,private val store:DeviceStore,val schedules:Boolean){
    val secret=ByteArray(32).also{SecureRandom().nextBytes(it)}.let{Base64.getUrlEncoder().withoutPadding().encodeToString(it)}
    private val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main.immediate);private val count=AtomicInteger();@Volatile private var active=true
    private val key=editorKey(client,pairing,schedules);private val path="/remote/api/${if(schedules)"workflow-schedules" else "workflow-editors"}/$roomId/$grantId";private var saving=false;var browser:WebView?=null
    init{require(editorUUID.matches(roomId)&&editorUUID.matches(grantId))}
    suspend fun ready(){val session=client.session();require(session.canvasText("accountId")==client.host.accountId&&session.canvasText("deviceId")==client.host.deviceId&&session.canvasText("pairingId")==pairing&&session[if(schedules)"workflowSchedules" else "workflowEditors"]?.jsonPrimitive?.booleanOrNull==true){"原流程配对身份或入口已变化。"}}
    private fun pending():WorkflowSaveIntent?{val raw=store.draft(key);return if(raw.isEmpty())null else Json.decodeFromString<WorkflowSaveIntent>(raw).also{require(it.belongs(client,pairing)&&it.schedules==schedules){"原流程保存记录属于其他身份或入口，保留原记录。"}}}
    private fun original():WorkflowSaveIntent{val value=requireNotNull(pending()){"当前没有原保存待续。"};require(value.roomId==roomId&&value.grantId==grantId){"先从原保存入口接回，不替换团队或授权。"};return value}
    private fun clear(value:WorkflowSaveIntent){require(pending()==value);store.draft("$key:last",Json.encodeToString(value));store.draft(key,"")}
    private suspend fun remote(action:String,body:JsonObject=buildJsonObject{})=client.request(path,"POST",buildJsonObject{put("action",action);put("body",body)})
    private suspend fun receipt(value:WorkflowSaveIntent)=remote("receipt",buildJsonObject{if(schedules)put("input",value.body)else put("requestId",value.body.getValue("requestId"))}).jsonObject
    private suspend fun save(value:WorkflowSaveIntent):JsonObject{
        require(!saving){"原保存仍在处理。"};saving=true
        try{ready();val prior=pending();require(prior==null||prior==value){"先读取或续办原保存，不替换请求。"};store.draft(key,Json.encodeToString(value));currentCoroutineContext().ensureActive()
            try{val result=remote("save",value.body).jsonObject;require(value.accepted(result)){"原保存响应没有匹配原定义修订，保留请求。"};if(active)clear(value);return result}
            catch(error:PortalHttpError){if(error.status in 400..499&&error.status !in listOf(408,429)){val observed=receipt(value);if(value.receipt(observed)){if(active)clear(value);return observed.getValue("result").jsonObject}else if(observed["result"] is JsonNull){if(active)clear(value);throw error}};throw error}
        }finally{saving=false}
    }
    fun resource():WebResourceResponse=try{val reply=runBlocking(Dispatchers.IO){client.bytes(if(schedules)"/remote/api/workflow-schedules-page" else "/remote/api/workflow-editor-page")};require(reply.status==200&&reply.body.size<=1024*1024);val bytes=reply.body.decodeToString().replace("__KADA_WORKFLOW_SECRET__",secret).toByteArray();WebResourceResponse("text/html","utf-8",200,"OK",mapOf("Cache-Control" to "no-store","X-Content-Type-Options" to "nosniff"),ByteArrayInputStream(bytes))}catch(error:Exception){refused()}
    fun refused()=WebResourceResponse("text/plain","utf-8",403,"Original workflow unavailable",emptyMap(),ByteArrayInputStream("Reopen the original workflow editor".toByteArray()))
    @JavascriptInterface fun postMessage(raw:String){if(!active||raw.toByteArray().size>1024*1024)return;if(count.incrementAndGet()>4){count.decrementAndGet();return};scope.launch{var id:Long?=null;try{
        val value=Json.parseToJsonElement(raw).jsonObject;require(value.keys==setOf("id","secret","action","body")&&value.canvasText("secret")==secret);id=value["id"]?.jsonPrimitive?.longOrNull;require(id!=null&&id!!>0&&id!!<=9007199254740991L);val action=value.canvasText("action");val body=value.getValue("body").jsonObject
        val result:JsonElement=when(action){
            "context"->{require(body.isEmpty());buildJsonObject{put("roomId",roomId);put("grantId",grantId)}}
            "pending"->{require(body.isEmpty());pending()?.let{require(it.roomId==roomId&&it.grantId==grantId){"先接回原保存入口。"};Json.encodeToJsonElement(it)}?:JsonNull}
            "save"->save(WorkflowSaveIntent(client.host.computer.id,client.host.accountId,client.host.deviceId,pairing,roomId,grantId,body,schedules=schedules))
            "resume"->{require(body.isEmpty());save(original())}
            "receipt"->{require(body.isEmpty()&&!saving);val intent=original();val observed=receipt(intent);if(intent.receipt(observed)&&active)clear(intent);observed}
            "dismiss"->{require(body.isEmpty()&&!saving);clear(original());buildJsonObject{put("localOnly",true)}}
            "state","models","media","definition","detail"->{require(action in if(schedules)setOf("state","detail")else setOf("state","models","media","definition"));ready();remote(action,body)}
            else->error("未开放这个流程动作。")
        };reply(buildJsonObject{put("id",id!!);put("ok",true);put("value",result)})
    }catch(error:CancellationException){throw error}catch(error:Exception){id?.let{reply(buildJsonObject{put("id",it);put("ok",false);put("error",error.message?:"原流程请求未确认。");if(error is PortalHttpError)put("status",error.status)})}}finally{count.decrementAndGet()}}}
    private fun reply(value:JsonObject){browser?.post{if(active)browser?.evaluateJavascript("window.kadaWorkflowReply("+value.toString()+")",null)}}
    fun close(){active=false;browser?.removeJavascriptInterface("KadaWorkflow");browser=null;scope.cancel();client.close()}
}
@Composable private fun WorkflowCanvasPage(source:PortalClient,pairing:String,room:String,grant:String,store:DeviceStore,modifier:Modifier,schedules:Boolean){
    val bridge=remember(source,pairing,room,grant,schedules){WorkflowCanvasBridge(source.fork(),pairing,room,grant,store,schedules)};var ready by remember(bridge){mutableStateOf(false)};var problem by remember(bridge){mutableStateOf("")};var browser by remember(bridge){mutableStateOf<WebView?>(null)}
    LaunchedEffect(bridge){try{bridge.ready();ready=true}catch(error:CancellationException){throw error}catch(error:Exception){problem=error.message?:"原流程配对不可用。"}}
    DisposableEffect(bridge){onDispose{bridge.close();browser?.stopLoading();browser?.destroy();browser=null}}
    if(!ready){Text(if(problem.isEmpty())"正在读取原流程画布…" else problem,modifier);return}
    AndroidView(modifier=modifier,factory={context->WebView(context).apply{
        browser=this;bridge.browser=this;settings.javaScriptEnabled=true;settings.domStorageEnabled=false;settings.allowFileAccess=false;settings.allowContentAccess=false;settings.javaScriptCanOpenWindowsAutomatically=false;settings.setSupportMultipleWindows(false);settings.mixedContentMode=WebSettings.MIXED_CONTENT_NEVER_ALLOW;settings.cacheMode=WebSettings.LOAD_NO_CACHE;addJavascriptInterface(bridge,"KadaWorkflow")
        webViewClient=object:WebViewClient(){private fun allowed(request:WebResourceRequest)=request.method=="GET"&&request.url.scheme=="https"&&request.url.host=="kada-workflows.invalid"&&request.url.port in listOf(-1,443)&&request.url.path=="/index.html"&&request.url.userInfo==null&&request.url.query==null&&request.url.fragment==null;override fun shouldOverrideUrlLoading(view:WebView,request:WebResourceRequest)=!allowed(request);override fun shouldInterceptRequest(view:WebView,request:WebResourceRequest)=if(allowed(request))bridge.resource()else bridge.refused()};loadUrl("https://kada-workflows.invalid/index.html")
    }})
}
@Composable fun NativeWorkflowEditors(source:PortalClient,pairingId:String,store:DeviceStore,onBack:()->Unit,modifier:Modifier=Modifier,schedules:Boolean=false){
    val client=remember(source,pairingId){source.fork()};val scope=rememberCoroutineScope();var rows by remember{mutableStateOf<List<JsonObject>>(emptyList())};var pending by remember{mutableStateOf<WorkflowSaveIntent?>(null)};var target by remember{mutableStateOf<Pair<String,String>?>(null)};var busy by remember{mutableStateOf(false)};var problem by remember{mutableStateOf("")}
    var running by remember{mutableStateOf(false)};var runAvailable by remember{mutableStateOf(false)}
    fun refresh(){if(busy)return;busy=true;scope.launch{try{val session=client.session();require(session.canvasText("pairingId")==pairingId&&session.canvasText("accountId")==client.host.accountId&&session.canvasText("deviceId")==client.host.deviceId);runAvailable=session["workflowRunners"]?.jsonPrimitive?.booleanOrNull==true;val raw=store.draft(editorKey(client,pairingId,schedules));pending=if(raw.isEmpty())null else Json.decodeFromString<WorkflowSaveIntent>(raw).also{require(it.belongs(client,pairingId)&&it.schedules==schedules)};rows=client.request(if(schedules)"/remote/api/workflow-schedules" else "/remote/api/workflow-editors").jsonArray.map{it.jsonObject};problem=""}catch(error:CancellationException){throw error}catch(error:Exception){problem=error.message?:"原流程目录不可用。"}finally{busy=false}}}
    LaunchedEffect(client){refresh()};DisposableEffect(client){onDispose{client.close()}}
    if(running){NativeWorkflowRunners(client,pairingId,store,{running=false;refresh()},modifier);return}
    Column(modifier,verticalArrangement=Arrangement.spacedBy(8.dp)){
        Row{TextButton(onClick={if(target==null)onBack()else{target=null;refresh()}}){Text(if(target==null)"共享工作" else "流程目录")};TextButton(onClick={refresh()},enabled=!busy&&target==null){Text("刷新")};if(runAvailable&&!schedules)TextButton(onClick={running=true},enabled=!busy&&target==null){Text("执行流程")}}
        if(problem.isNotEmpty())Text(problem,color=MaterialTheme.colorScheme.error)
        val selected=target
        if(selected!=null)WorkflowCanvasPage(client,pairingId,selected.first,selected.second,store,Modifier.weight(1f),schedules)
        else{pending?.let{intent->OutlinedButton(onClick={target=intent.roomId to intent.grantId}){Text("接回原保存："+intent.body.canvasText("id"))}};LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(8.dp)){items(rows,key={it.canvasText("grantId")}){row->OutlinedButton(onClick={target=row.canvasText("roomId") to row.canvasText("grantId")},enabled=!busy&&row["available"]?.jsonPrimitive?.booleanOrNull==true&&(pending==null||pending?.roomId==row.canvasText("roomId")&&pending?.grantId==row.canvasText("grantId"))){Text(row.canvasText("title"))}};if(rows.isEmpty())item{Text(if(schedules)"当前没有获授权的自动运行范围，请在原电脑单独分享流程定时与事件触发权限。" else "当前没有获授权的流程编辑器，请在原电脑分享团队的流程编辑范围。")}}}
    }
}
