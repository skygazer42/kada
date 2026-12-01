package app.kada.mobile

import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.CookieManager
import java.net.URI
import java.io.ByteArrayInputStream
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import app.kada.mobile.core.*
import kotlinx.coroutines.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*

private fun JsonObject.desktopText(name:String)=(this[name] as? JsonPrimitive)?.contentOrNull.orEmpty()
private fun JsonObject.desktopYes(name:String)=(this[name] as? JsonPrimitive)?.booleanOrNull==true
@Serializable private data class OriginalCloudView(val command:CloudDesktopCommand,val id:String)
// Original noVNC desktop renderer; no paired/provider bearer is sent into this WebView.
// Source/license: third_party/OpenMausBot/NATIVE-CLOUD-DESKTOP-SOURCES.json.
private class CloudDesktopState(val client:PortalClient,val pairingId:String,private val store:DeviceStore,private val scope:CoroutineScope){
    var rows by mutableStateOf<List<JsonObject>>(emptyList());var busy by mutableStateOf(false);var problem by mutableStateOf("");var notice by mutableStateOf("")
    var pending by mutableStateOf<CloudDesktopCommand?>(null);var original by mutableStateOf<OriginalCloudView?>(null);var url by mutableStateOf<String?>(null);var ready by mutableStateOf(true);var showingRelay by mutableStateOf(false)
    private val key="cloud-desktops:${client.host.computer.id}:${client.host.accountId}:${client.host.deviceId}:$pairingId";private var active=true;private var job:Job?=null
    init{try{store.draft(key).takeIf{it.isNotEmpty()}?.let{pending=Json.decodeFromString<CloudDesktopCommand>(it)};store.draft("$key:active").takeIf{it.isNotEmpty()}?.let{val saved=Json.decodeFromString<OriginalCloudView>(it);require(saved.command.kind=="open"&&Regex("[A-Za-z0-9_-]{43}").matches(saved.id));original=saved}}catch(error:Exception){ready=false;problem="原云桌面记录不可读，保留记录并停止新接管。"}}
    fun launch(work:suspend()->Unit){if(!active||busy)return;busy=true;problem="";job=scope.launch{try{work()}catch(error:CancellationException){throw error}catch(error:Exception){if(active)problem=error.message?:"原接管结果未确认"}finally{if(active)busy=false}}}
    private suspend fun session():JsonObject{val value=client.session();require(value.desktopText("accountId")==client.host.accountId&&value.desktopText("deviceId")==client.host.deviceId&&value.desktopText("pairingId")==pairingId){"原电脑或配对已变化，不能改投接管。"};return value}
    suspend fun refresh(){val current=session();if(!current.desktopYes("cloudDesktops")){if(active){rows=emptyList();notice="原宿主尚未配置手机看屏；可进入独立云电脑管理。"};return};val values=client.request("/remote/api/cloud-desktops").jsonArray.map{it.jsonObject};if(active)rows=values}
    private fun savePending(command:CloudDesktopCommand){require(ready);store.draft(key,Json.encodeToString(command));pending=command}
    private fun clear(command:CloudDesktopCommand){store.draft("$key:last",Json.encodeToString(command));if(pending==command){store.draft(key,"");pending=null}}
    private fun rememberView(command:CloudDesktopCommand,response:JsonObject){require(command.matches(response));val value=OriginalCloudView(command,response.getValue("result").jsonObject.desktopText("id"));store.draft("$key:active",Json.encodeToString(value));original=value}
    private fun finishView(command:CloudDesktopCommand){val fields=buildJsonObject{put("machineId",command.body.getValue("machineId"));put("revision",command.body.getValue("revision"))};store.finishSendId("$key:open:${command.scopeId}:"+fields.toString(),command.requestId)}
    fun open(row:JsonObject){if(!ready||busy||pending!=null||original!=null)return;val scopeId=row.desktopText("scopeId");val fields=buildJsonObject{put("machineId",row.getValue("machineId"));put("revision",row.getValue("revision"))};val request=store.sendId("$key:open:$scopeId:"+fields.toString(),fields.toString());submit(CloudDesktopCommand(client.host.computer.id,client.host.accountId,client.host.deviceId,pairingId,scopeId,"open",request,buildJsonObject{fields.forEach{(key,value)->put(key,value)};put("requestId",request)}))}
    fun submit(command:CloudDesktopCommand){if(command.kind=="open"&&(url!=null||showingRelay))return;launch{
        require(ready&&(pending==null||pending==command)&&command.belongs(client.host,session())){"先恢复原配对或处理原请求。"};savePending(command);val response=client.request(command.path,"POST",command.body).jsonObject;require(command.matches(response)){"原桌面响应身份未匹配，保留请求。"}
        if(command.kind=="close"){require(!response.getValue("result").jsonObject.desktopYes("held")){"原画面已停，交回仍未确认。"};original?.takeIf{it.id==command.viewId}?.let{finishView(it.command)};store.draft("$key:active","");original=null;url=null;showingRelay=false;clear(command);notice="原接管已结束，没有启动、替换或删除云电脑。"}
        else{rememberView(command,response);val target=(response["url"] as? JsonPrimitive)?.contentOrNull
            if(client.relayFirst&&response.getValue("result").jsonObject.desktopYes("held")&&response.getValue("result").jsonObject.desktopYes("canView")){if(active){url=null;showingRelay=true;clear(command);notice="原画面使用已选加密中继；完成后明确关闭并交回。"}}
            else if(target!=null&&target!="null"){val checked=CloudDesktopCommand.viewer(client.host,target);if(active){url=checked.toString();clear(command);notice="已接原电脑画面；完成后明确关闭并交回。"}}
            else if(!response.getValue("result").jsonObject.desktopYes("held")){finishView(command);store.draft("$key:active","");original=null;clear(command);notice="原画面未保持接管；查看原宿主状态后再决定。"}
            else notice="原控制仍由本次接管持有；继续原请求领取画面，或明确回交。"
        }
    }}
    fun readReceipt(){val command=pending?:return;if(command.kind=="close"){submit(command);return};launch{require(command.belongs(client.host,session()));val response=client.request(command.receiptPath,"POST",command.body).jsonObject;if(response["result"] is JsonNull){notice="原记录暂不可读；可能已接管，保留原命令。重启后需在原宿主核对。"}else{rememberView(command,response);notice="已读到原接管记录；续办相同请求领取新一次性画面，或明确回交。"}}}
    private fun closeCommand(view:OriginalCloudView):CloudDesktopCommand{val request="return-"+view.id;return CloudDesktopCommand(view.command.computerId,view.command.accountId,view.command.deviceId,view.command.pairingId,view.command.scopeId,"close",request,buildJsonObject{put("requestId",request)},view.id)}
    fun handBack(){val view=original?:return;if(busy||!ready)return;url=null;showingRelay=false;pending?.let{clear(it)};submit(closeCommand(view))}
    fun hideWait(){if(busy)return;pending?.let{clear(it)};notice="仅结束本机等待，原命令和未知效果保留；没有自动回交。"}
    fun close(){active=false;job?.cancel();url=null;showingRelay=false;val view=original;val waiting=pending
        if(view==null&&waiting?.kind!="open"){client.close();return}
        CoroutineScope(SupervisorJob()+Dispatchers.IO).launch{try{
            val current=session();var target=view
            if(target==null&&waiting!=null&&waiting.belongs(client.host,current)){val receipt=client.request(waiting.receiptPath,"POST",waiting.body).jsonObject;if(waiting.matches(receipt))target=OriginalCloudView(waiting,receipt.getValue("result").jsonObject.desktopText("id"))}
            if(target!=null){val command=closeCommand(target);savePending(command);if(command.belongs(client.host,current)){val response=client.request(command.path,"POST",command.body).jsonObject;if(command.matches(response)&&!response.getValue("result").jsonObject.desktopYes("held")){finishView(target.command);store.draft("$key:active","");clear(command)}}}
        }catch(error:Exception){/* Original encrypted command remains when cleanup cannot be confirmed. */}finally{client.close();coroutineContext.cancel()}}
    }
}
@Composable fun NativeCloudDesktops(source:PortalClient,pairingId:String,store:DeviceStore,onClose:()->Unit,modifier:Modifier=Modifier){
    var management by remember(source,pairingId){mutableStateOf(false)}
    var system by remember(source,pairingId){mutableStateOf(false)}
    if(system)NativeSystemDesktops(source,pairingId,store,onClose={system=false},modifier=modifier)
    else if(management)NativeCloudManagement(source,pairingId,store,onClose={management=false},modifier=modifier)
    else NativeCloudDesktopViewer(source,pairingId,store,onClose,onManage={management=true},onSystem={system=true},modifier=modifier)
}
@Composable private fun NativeCloudDesktopViewer(source:PortalClient,pairingId:String,store:DeviceStore,onClose:()->Unit,onManage:()->Unit,onSystem:()->Unit,modifier:Modifier){
    val scope=rememberCoroutineScope();val model=remember(source,pairingId){CloudDesktopState(source.fork(),pairingId,store,scope)};var selected by remember{mutableStateOf<JsonObject?>(null)}
    LaunchedEffect(model){model.launch{model.refresh()}};DisposableEffect(model){onDispose{model.close()}}
    Column(modifier,verticalArrangement=Arrangement.spacedBy(8.dp)){
        Row{TextButton(onClick=onClose){Text("原电脑")};Text("云桌面接管",style=MaterialTheme.typography.titleMedium);TextButton(onClick={model.launch{model.refresh()}},enabled=!model.busy){Text("刷新")}}
        TextButton(onClick=onManage,enabled=model.ready&&!model.busy&&model.pending==null&&model.original==null&&model.url==null){Text("云电脑管理")}
        TextButton(onClick=onSystem,enabled=model.ready&&!model.busy&&model.pending==null&&model.original==null&&model.url==null&&!model.showingRelay){Text("本机应用接管")}
        if(model.problem.isNotEmpty())Text(model.problem,color=MaterialTheme.colorScheme.error);if(model.notice.isNotEmpty())Text(model.notice,style=MaterialTheme.typography.bodySmall)
        model.pending?.let{command->Card{Column(Modifier.padding(10.dp)){Text("原接管结果待确认 · "+command.kind);Text(command.requestId,style=MaterialTheme.typography.bodySmall);Row{TextButton(onClick={model.readReceipt()},enabled=!model.busy){Text(if(command.kind=="close")"继续原回交" else "读取原记录")};TextButton(onClick={model.submit(command)},enabled=!model.busy){Text("续办原请求")}};TextButton(onClick={model.hideWait()},enabled=!model.busy){Text("仅结束本机等待")}}}}
        model.original?.let{view->Row{Text(view.command.body.desktopText("machineId"),Modifier.weight(1f));TextButton(onClick={model.submit(view.command)},enabled=!model.busy&&model.pending==null&&model.url==null&&!model.showingRelay){Text("重开原画面")};Button(onClick={model.handBack()},enabled=!model.busy){Text("关闭并交回")}}}
        val url=model.url
        val relayView=model.original?.takeIf{model.showingRelay}
        if(relayView!=null)NativeCloudRelayView(source,pairingId,relayView.command.scopeId,relayView.id,Modifier.weight(1f).fillMaxWidth())
        else if(url!=null)CloudDesktopWeb(url,Modifier.weight(1f).fillMaxWidth())
        else LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(8.dp)){
            item{Text(if(source.relayFirst)"原画面、键鼠和剪贴板复用已选加密中继；不会启动云电脑或自动增加文件、终端权限。" else "原画面使用原 HTTPS/WebSocket；选择电脑时可使用加密中继方式。不会启动云电脑或增加文件、终端权限。",style=MaterialTheme.typography.bodySmall)}
            items(model.rows,key={it.desktopText("scopeId")}){row->Card{Column(Modifier.padding(12.dp)){Text(row.desktopText("provider")+" · "+row.desktopText("machineId"));Text("固定修订 "+row.desktopText("revision")+" · "+row.desktopText("mode"),style=MaterialTheme.typography.bodySmall);Button(onClick={selected=row},enabled=model.ready&&!model.busy&&model.pending==null&&model.original==null&&row.desktopYes("available")){Text("接管此原电脑")}}}}
            if(model.rows.isEmpty())item{Text("此配对尚无准确云桌面控制授权；由原主人单独分享原电脑及修订。")}
        }
        if(model.busy)LinearProgressIndicator(Modifier.fillMaxWidth())
    }
    selected?.let{row->AlertDialog(onDismissRequest={selected=null},title={Text("接管原云电脑")},text={Text(row.desktopText("provider")+" / "+row.desktopText("machineId")+"，原修订 "+row.desktopText("revision")+"。将暂停原电脑的助手输入，随后打开现有画面。完成后关闭并交回。")},confirmButton={TextButton(onClick={selected=null;model.open(row)}){Text("确认接管")}},dismissButton={TextButton(onClick={selected=null}){Text("返回")}})}
}
@Composable private fun CloudDesktopWeb(url:String,modifier:Modifier){key(url){
    var original by remember(url){mutableStateOf<WebView?>(null)}
    DisposableEffect(url){onDispose{original?.stopLoading();original?.destroy();original=null}}
    AndroidView(modifier=modifier,factory={context->WebView(context).apply{
        original=this;settings.javaScriptEnabled=true;settings.domStorageEnabled=true;settings.allowFileAccess=false;settings.allowContentAccess=false;settings.javaScriptCanOpenWindowsAutomatically=false;settings.setSupportMultipleWindows(false);settings.mixedContentMode=android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW;CookieManager.getInstance().setAcceptThirdPartyCookies(this,false)
        val origin=URI(url)
        fun allowed(value:String):Boolean=try{val target=URI(value);target.scheme=="https"&&origin.host.equals(target.host,true)&&(if(origin.port==-1)443 else origin.port)==(if(target.port==-1)443 else target.port)&&target.rawUserInfo==null&&(target.rawPath=="/remote/cloud-desktop/viewer"||target.rawPath.startsWith("/remote/cloud-desktop/viewer/"))}catch(error:Exception){false}
        webViewClient=object:WebViewClient(){override fun shouldOverrideUrlLoading(view:WebView,request:WebResourceRequest)=!allowed(request.url.toString());override fun shouldInterceptRequest(view:WebView,request:WebResourceRequest):WebResourceResponse?=if(allowed(request.url.toString()))null else WebResourceResponse("text/plain","utf-8",403,"Original viewer only",emptyMap(),ByteArrayInputStream(ByteArray(0)))}
        loadUrl(url)
    }})
}}
