package app.kada.mobile

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import app.kada.mobile.core.PortalClient
import kotlinx.coroutines.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*
import java.util.UUID

// OpenMaus McpServersPanel OAuth/tool selection on the original Codync-derived native journal/transport.
// Fixed source/license: third_party/OpenMausBot/NATIVE-CONNECTION-SOURCES.json.
private fun JsonObject.connectionText(key:String)=(this[key] as? JsonPrimitive)?.contentOrNull.orEmpty()
@Serializable private data class ConnectionIntent(val computerId:String,val accountId:String,val deviceId:String,val pairingId:String,val connectionId:String,val grantId:String,val body:JsonObject){
    init{
        require(Regex("[a-f0-9]{64}").matches(pairingId)&&Regex("[a-z0-9][a-z0-9-]{0,31}").matches(connectionId)&&Regex("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}").matches(grantId))
        require(body.connectionText("operation") in setOf("login","logout","discover","enable","disable")&&Regex("[A-Za-z0-9_-]{1,100}").matches(body.connectionText("requestId")))
        require(Regex("[a-f0-9]{64}").matches(body.connectionText("version"))&&Regex("[a-f0-9]{64}").matches(body.connectionText("binding"))&&body.toString().toByteArray().size<=16384)
        require(body.keys==if(body.connectionText("operation")=="enable")setOf("operation","requestId","version","binding","tools")else setOf("operation","requestId","version","binding"))
    }
    fun belongs(client:PortalClient,pairing:String)=computerId==client.host.computer.id&&accountId==client.host.accountId&&deviceId==client.host.deviceId&&pairingId==pairing
    fun result(value:JsonObject):JsonObject{require(value.connectionText("connectionId")==connectionId&&value.connectionText("grantId")==grantId&&value["requestId"]==body["requestId"]);val result=value.getValue("result").jsonObject;require(result.connectionText("connectionId")==connectionId&&result["requestId"]==body["requestId"]&&result["operation"]==body["operation"]&&result["recorded"]?.jsonPrimitive?.booleanOrNull==true&&result.connectionText("state") in setOf("unknown","complete","failed"));return result}
}
private class ConnectionsState(val client:PortalClient,val pairing:String,val store:DeviceStore,private val scope:CoroutineScope){
    var rows by mutableStateOf<List<JsonObject>>(emptyList());var target by mutableStateOf<JsonObject?>(null);var state by mutableStateOf<JsonObject?>(null)
    var pending by mutableStateOf<ConnectionIntent?>(null);var login by mutableStateOf<ConnectionIntent?>(null);var busy by mutableStateOf(false);var problem by mutableStateOf("");var notice by mutableStateOf("");var journalReady by mutableStateOf(true)
    private val key="app-connections:${client.host.computer.id}:${client.host.accountId}:${client.host.deviceId}:$pairing";private var active=true;private var job:Job?=null
    init{try{val raw=store.draft(key);if(raw.isNotEmpty())pending=decode(raw)}catch(error:Exception){journalReady=false;problem="原应用操作记录不可读，保留记录，停止新操作。"}}
    private fun decode(raw:String)=Json.decodeFromString<ConnectionIntent>(raw).also{require(it.belongs(client,pairing))}
    fun launch(work:suspend()->Unit){if(!active||busy)return;busy=true;problem="";job=scope.launch{try{work()}catch(error:CancellationException){throw error}catch(error:Exception){if(active)problem=error.message?:"原应用操作未确认。"}finally{if(active)busy=false}}}
    private suspend fun session(){val current=client.session();require(current.connectionText("pairingId")==pairing&&current.connectionText("accountId")==client.host.accountId&&current.connectionText("deviceId")==client.host.deviceId&&current["appConnections"]?.jsonPrimitive?.booleanOrNull==true){"原电脑配对或连接入口已变化。"}}
    private fun path(id:String,grant:String):String{require(Regex("[a-z0-9][a-z0-9-]{0,31}").matches(id)&&Regex("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}").matches(grant));return "/remote/api/app-connections/$id/$grant"}
    private suspend fun remote(id:String,grant:String,action:String,body:JsonObject?=null)=client.request(path(id,grant),"POST",buildJsonObject{put("action",action);if(body!=null)put("body",body)}).jsonObject
    suspend fun refresh(){session();rows=client.request("/remote/api/app-connections").jsonArray.map{it.jsonObject};target?.let{selected->val next=remote(selected.connectionText("connectionId"),selected.connectionText("grantId"),"state");require(next["connectionId"]==selected["connectionId"]&&next["grantId"]==selected["grantId"]);if(active)state=next}}
    fun open(row:JsonObject){launch{target=row;state=null;login=null;refresh();val raw=store.draft("$key:login:${row.connectionText("connectionId")}:${row.connectionText("grantId")}");if(raw.isNotEmpty())login=decode(raw).also{require(it.body.connectionText("operation")=="login"&&it.connectionId==row.connectionText("connectionId")&&it.grantId==row.connectionText("grantId"))}}}
    fun directory(){if(busy)return;target=null;state=null;login=null;launch{refresh()}}
    private fun clear(command:ConnectionIntent){require(pending==command);store.draft("$key:last",Json.encodeToString(command));store.draft(key,"");pending=null}
    private fun accept(command:ConnectionIntent,value:JsonObject){val result=command.result(value);if(result.connectionText("state")=="unknown"){notice="原操作结果未知；保留原命令，读取状态，不自动重发。";return};if(command.body.connectionText("operation")=="login"&&result.connectionText("state")=="complete"){store.draft("$key:login:${command.connectionId}:${command.grantId}",Json.encodeToString(command));if(target?.connectionText("connectionId")==command.connectionId&&target?.connectionText("grantId")==command.grantId)login=command};clear(command);notice=if(result.connectionText("state")=="complete")"原操作已记录；请核对当前连接状态。" else "原操作未完成，请读取当前状态后处理。"}
    fun command(operation:String,tools:List<String> = emptyList()){launch{require(journalReady&&pending==null);session();val selected=requireNotNull(target);val snapshot=requireNotNull(state);val body=buildJsonObject{put("operation",operation);put("requestId",UUID.randomUUID().toString());put("version",snapshot.getValue("version"));put("binding",snapshot.getValue("binding"));if(operation=="enable")put("tools",JsonArray(tools.map{JsonPrimitive(it)}))};val command=ConnectionIntent(client.host.computer.id,client.host.accountId,client.host.deviceId,pairing,selected.connectionText("connectionId"),selected.connectionText("grantId"),body);store.draft(key,Json.encodeToString(command));pending=command;currentCoroutineContext().ensureActive();val reply=remote(command.connectionId,command.grantId,"save",command.body);if(active){accept(command,reply);refresh()}}}
    fun receipt(){val command=pending?:return;launch{session();val reply=remote(command.connectionId,command.grantId,"receipt",command.body);if(reply["result"] is JsonNull)notice="没有原操作记录。原请求仍保留；可结束本机等待后重新核对。" else{accept(command,reply);if(target!=null)refresh()}}}
    fun dismiss(){if(busy)return;pending?.let{clear(it);notice="仅结束本机等待；没有退出账号、撤回授权或重做操作。"}}
    fun authorization(open:(String)->Unit){val command=login?:return;launch{session();val reply=remote(command.connectionId,command.grantId,"authorization",command.body);val raw=reply.connectionText("authorizationUrl");val url=java.net.URI(raw);require(raw.length<=8192&&url.scheme=="https"&&url.rawUserInfo==null&&url.rawFragment==null){"只打开原受保护的 HTTPS 授权地址。"};if(active)open(raw)}}
    fun close(){active=false;job?.cancel();client.close()}
}
@Composable fun NativeConnections(source:PortalClient,pairingId:String,store:DeviceStore,onBack:()->Unit,modifier:Modifier=Modifier){
    val scope=rememberCoroutineScope();val context=LocalContext.current;val model=remember(source,pairingId){ConnectionsState(source.fork(),pairingId,store,scope)}
    LaunchedEffect(model){model.launch{model.refresh()}};DisposableEffect(model){onDispose{model.close()}}
    val editable=!model.busy&&model.pending==null&&model.journalReady;val state=model.state;var selectedTools by remember(state){mutableStateOf((state?.get("allowedTools") as? JsonArray)?.map{it.jsonPrimitive.content}?:emptyList())}
    Column(modifier,verticalArrangement=Arrangement.spacedBy(8.dp)){
        Row{TextButton(onClick={if(model.target==null)onBack()else model.directory()},enabled=!model.busy){Text(if(model.target==null)"原电脑" else "应用目录")};TextButton(onClick={model.launch{model.refresh()}},enabled=!model.busy){Text("刷新")}}
        if(model.problem.isNotEmpty())Text(model.problem,color=MaterialTheme.colorScheme.error);if(model.notice.isNotEmpty())Text(model.notice)
        LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(8.dp)){
            model.pending?.let{command->item{Card{Column(Modifier.padding(12.dp)){Text("原应用操作待确认："+command.body.connectionText("operation"));Text(command.connectionId);TextButton(onClick={model.receipt()},enabled=!model.busy){Text("读原回执")};TextButton(onClick={model.dismiss()},enabled=!model.busy){Text("仅结束本机等待")}}}}
            if(model.target==null){items(model.rows,key={it.connectionText("grantId")}){row->OutlinedButton(onClick={model.open(row)},enabled=!model.busy&&row["available"]?.jsonPrimitive?.booleanOrNull==true){Text(row.connectionText("connectionId"))}};if(model.rows.isEmpty())item{Text("请在原电脑分享已有应用连接；可先仅授权账号连接，再分享需要的工具。")}}
            else if(state!=null){item{Text(state.connectionText("connectionId"),style=MaterialTheme.typography.titleLarge);Text(if(state["enabled"]?.jsonPrimitive?.booleanOrNull==true)"工具已启用" else "工具未启用");(state["oauth"] as? JsonObject)?.let{oauth->Text(if(oauth["credentialsSaved"]?.jsonPrimitive?.booleanOrNull==true)"账号已授权" else if(oauth["authorizationPending"]?.jsonPrimitive?.booleanOrNull==true)"等待原账号授权" else "账号未授权");Button(onClick={model.command("login")},enabled=editable&&state["oauthAvailable"]?.jsonPrimitive?.booleanOrNull==true){Text("连接 / 重新连接账号")};if(state["oauthAvailable"]?.jsonPrimitive?.booleanOrNull!=true)Text("账号授权需要原电脑配置的 HTTPS 门户。");if(model.login!=null)OutlinedButton(onClick={model.authorization{url->context.startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(url)))}},enabled=!model.busy){Text("打开原账号授权页")};TextButton(onClick={model.command("logout")},enabled=editable){Text("退出账号并停用连接")}};Button(onClick={model.command("discover")},enabled=editable){Text("读取此连接的工具目录")};Text("仅显示主人明确分享的工具。写操作继续逐次审批；账号授权后请刷新。",style=MaterialTheme.typography.bodySmall)}
                val discovery=state["test"] as? JsonObject
                items((discovery?.get("tools") as? JsonArray)?.map{it.jsonObject}?:emptyList(),key={it.connectionText("name")}){tool->Row{Checkbox(selectedTools.contains(tool.connectionText("name")),onCheckedChange={checked->selectedTools=if(checked)selectedTools+tool.connectionText("name")else selectedTools.filter{it!=tool.connectionText("name")}},enabled=editable);Text(tool.connectionText("name")+if(tool["readOnly"]?.jsonPrimitive?.booleanOrNull==true)" · 只读" else " · 逐次审批")}}
                item{Button(onClick={model.command("enable",selectedTools)},enabled=editable&&selectedTools.isNotEmpty()&&discovery?.connectionText("status")=="ok"){Text("启用所选工具")};TextButton(onClick={model.command("disable")},enabled=editable){Text("停用此连接")}}
            }
        };if(model.busy)LinearProgressIndicator(Modifier.fillMaxWidth())
    }
}
