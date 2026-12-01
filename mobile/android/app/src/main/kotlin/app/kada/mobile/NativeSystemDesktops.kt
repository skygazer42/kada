package app.kada.mobile

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.Base64
import androidx.compose.foundation.Image
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.dp
import app.kada.mobile.core.*
import kotlinx.coroutines.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*
import java.util.UUID

// Existing Windows-MCP capture/input and original native paired journal; no Android desktop driver.
// Sources/licenses: third_party/WindowsMCP/NATIVE-SYSTEM-DESKTOP-SOURCES.json.
private fun JsonObject.sdText(key:String)=(this[key] as? JsonPrimitive)?.takeIf{it.isString}?.content.orEmpty()
private fun JsonObject.sdYes(key:String)=(this[key] as? JsonPrimitive)?.takeUnless{it.isString}?.booleanOrNull==true
@Serializable private data class OriginalSystemView(val command:SystemDesktopCommand,val id:String)
private class SystemDesktopState(val client:PortalClient,val pairingId:String,private val store:DeviceStore,private val scope:CoroutineScope){
    var rows by mutableStateOf<List<JsonObject>>(emptyList());var original by mutableStateOf<OriginalSystemView?>(null);var pending by mutableStateOf<SystemDesktopCommand?>(null)
    var frameId by mutableStateOf<String?>(null);var bitmap by mutableStateOf<Bitmap?>(null);var description by mutableStateOf("")
    var busy by mutableStateOf(false);var ready by mutableStateOf(true);var problem by mutableStateOf("");var notice by mutableStateOf("")
    private val key="system-desktop:${client.host.computer.id}:${client.host.accountId}:${client.host.deviceId}:$pairingId";private var active=true;private var job:Job?=null
    init{try{store.draft(key).takeIf{it.isNotEmpty()}?.let{pending=Json.decodeFromString<SystemDesktopCommand>(it)};store.draft("$key:active").takeIf{it.isNotEmpty()}?.let{val saved=Json.decodeFromString<OriginalSystemView>(it);require(saved.command.kind=="open"&&Regex("[A-Za-z0-9_-]{43}").matches(saved.id));original=saved};for(command in listOfNotNull(pending,original?.command))require(command.computerId==client.host.computer.id&&command.accountId==client.host.accountId&&command.deviceId==client.host.deviceId&&command.pairingId==pairingId)}catch(error:Exception){ready=false;problem="原本机接管记录不可读，保留记录并停止新操作。"}}
    fun launch(work:suspend()->Unit){if(!active||busy)return;busy=true;problem="";job=scope.launch{try{work()}catch(error:CancellationException){throw error}catch(error:Exception){if(active)problem=error.message?:"原本机操作结果未确认。"}finally{if(active)busy=false}}}
    private suspend fun session():JsonObject{val value=client.session();require(value.sdText("accountId")==client.host.accountId&&value.sdText("deviceId")==client.host.deviceId&&value.sdText("pairingId")==pairingId){"原电脑或配对变化，不能改投本机操作。"};return value}
    private suspend fun proof(command:SystemDesktopCommand){val open=if(command.kind=="open")command else requireNotNull(original).command;val nonce=DesktopHostProof.nonce();val response=client.request("/remote/api/system-desktops/${open.scopeId}/proof","POST",buildJsonObject{put("nonce",nonce)}).jsonObject;val slot="$key:proof:${open.scopeId}";val previous=store.draft(slot).takeIf{it.isNotEmpty()};val physical=DesktopHostProof.verify(client.host,open.scopeId,open.body.sdText("driverKey"),nonce,response,previous);store.draft(slot,physical)}
    suspend fun refresh(){session();val values=client.request("/remote/api/system-desktops").jsonArray.map{it.jsonObject};for(row in values)require(Regex("[a-f0-9]{64}").matches(row.sdText("scopeId"))&&Regex("[a-f0-9]{64}").matches(row.sdText("driverKey")));if(active)rows=values}
    private fun save(command:SystemDesktopCommand){require(ready);store.draft(key,Json.encodeToString(command));pending=command}
    private fun clear(command:SystemDesktopCommand){if(pending==command){store.draft("$key:last",Json.encodeToString(command));store.draft(key,"");pending=null}}
    private fun accept(command:SystemDesktopCommand,response:JsonObject){val result=command.result(response)?:run{notice="尚无原记录，保留同一命令；不推断操作未发生。";return};if(command.kind=="open"){val value=OriginalSystemView(command,result.sdText("id"));store.draft("$key:active",Json.encodeToString(value));original=value}
        val status=result.sdText("status");when(command.kind){
            "open"->if(status=="open"&&result.sdYes("held")){clear(command);notice="已接管原Windows桌面；先读取当前画面。"}
            "input"->if(status=="returned"||status=="refused"){clear(command);notice=if(status=="returned")"原驱动已返回；重新读取画面确认实际效果。" else "原输入被拒绝。"}
            "close"->if(status=="closed"&&!result.sdYes("held")){original?.let{store.finishSendId("$key:open:${it.command.scopeId}:${it.command.body.sdText("driverKey")}",it.command.requestId)};store.draft("$key:active","");original=null;frameId=null;bitmap=null;clear(command);notice="原接管已关闭；没有操作后来窗口。"}
        }
        if(status=="unknown")notice="原"+command.kind+"结果未知；保留原请求，输入不能自动重发。"
    }
    fun open(row:JsonObject){if(!ready||busy||pending!=null||original!=null)return;val scopeId=row.sdText("scopeId");val driver=row.sdText("driverKey");val request=store.sendId("$key:open:$scopeId:$driver",driver);submit(SystemDesktopCommand(client.host.computer.id,client.host.accountId,client.host.deviceId,pairingId,scopeId,"open",request,buildJsonObject{put("requestId",request);put("driverKey",driver)}))}
    private suspend fun perform(command:SystemDesktopCommand){require(ready&&(pending==null||pending==command)&&command.belongs(client.host,session()));if(command.kind!="close")proof(command);save(command);if(command.kind=="input"){frameId=null;bitmap=null};val value=client.request(command.path,"POST",command.body).jsonObject;if(active)accept(command,value)}
    fun submit(command:SystemDesktopCommand){if(command.kind=="input"&&pending==command)return;launch{perform(command)}}
    suspend fun capture(){val view=original?:return;require(ready&&pending==null&&view.command.belongs(client.host,session()));proof(view.command);frameId=null
        val value=client.request("/remote/api/system-desktops/${view.command.scopeId}/views/${view.id}/frame","POST",buildJsonObject{}).jsonObject;require(value.sdText("scopeId")==view.command.scopeId&&value.sdText("viewId")==view.id&&value.sdYes("held"));val frame=value.getValue("frame").jsonObject;val data=frame.sdText("data");require(Regex("[a-f0-9]{64}").matches(frame.sdText("id"))&&frame.sdText("mimeType")=="image/png"&&data.length<=12*1024*1024)
        val image=withContext(Dispatchers.Default){val bytes=Base64.decode(data,Base64.NO_WRAP);require(bytes.size<=8*1024*1024);val options=BitmapFactory.Options().apply{inJustDecodeBounds=true};BitmapFactory.decodeByteArray(bytes,0,bytes.size,options);require(options.outWidth>0&&options.outHeight>0&&options.outWidth.toLong()*options.outHeight<=25_000_000);requireNotNull(BitmapFactory.decodeByteArray(bytes,0,bytes.size))}
        require(image.width==frame["width"]?.jsonPrimitive?.intOrNull&&image.height==frame["height"]?.jsonPrimitive?.intOrNull);if(active&&original==view){bitmap=image;frameId=frame.sdText("id");description=frame.sdText("description")}
    }
    fun input(fields:JsonObject){val view=original?:return;val frame=frameId?:return;if(!ready||busy||pending!=null)return;val request=UUID.randomUUID().toString();val command=SystemDesktopCommand(client.host.computer.id,client.host.accountId,client.host.deviceId,pairingId,view.command.scopeId,"input",request,buildJsonObject{put("requestId",request);put("frameId",frame);put("input",fields)},view.id);launch{perform(command);if(pending==null)capture()}}
    fun readReceipt(){val command=pending?:return;launch{require(command.belongs(client.host,session()));accept(command,client.request(command.receiptPath,"POST",command.query()).jsonObject)}}
    fun observeUnknown(){val command=pending?:return;if(command.kind!="input"||busy)return;launch{clear(command);notice="原输入未知事实保留在上次命令与宿主记录，仅读新画面。";capture()}}
    fun handBack(){val view=original?:return;if(busy)return;val command=SystemDesktopCommand(client.host.computer.id,client.host.accountId,client.host.deviceId,pairingId,view.command.scopeId,"close","return-"+view.id,buildJsonObject{put("requestId","return-"+view.id)},view.id);pending?.let{clear(it)};frameId=null;bitmap=null;submit(command)}
    fun close(){active=false;job?.cancel();frameId=null;bitmap=null;val view=original;val waiting=pending;CoroutineScope(SupervisorJob()+Dispatchers.IO).launch{try{var target=view;val current=session();if(target==null&&waiting?.kind=="open"&&waiting.belongs(client.host,current)){val receipt=client.request(waiting.receiptPath,"POST",waiting.query()).jsonObject;waiting.result(receipt)?.let{target=OriginalSystemView(waiting,it.sdText("id"))}}
        target?.let{original->val command=SystemDesktopCommand(original.command.computerId,original.command.accountId,original.command.deviceId,original.command.pairingId,original.command.scopeId,"close","return-"+original.id,buildJsonObject{put("requestId","return-"+original.id)},original.id);save(command);val response=client.request(command.path,"POST",command.body).jsonObject;accept(command,response)}
    }catch(error:Exception){/* Keep the original encrypted close or open journal until the host confirms cleanup. */}finally{client.close();coroutineContext.cancel()}}}
}

@Composable fun NativeSystemDesktops(source:PortalClient,pairingId:String,store:DeviceStore,onClose:()->Unit,modifier:Modifier=Modifier){
    val scope=rememberCoroutineScope();val model=remember(source,pairingId){SystemDesktopState(source.fork(),pairingId,store,scope)};var selected by remember(model){mutableStateOf<JsonObject?>(null)}
    var x by remember(model){mutableStateOf(0.5)};var y by remember(model){mutableStateOf(0.5)};var from by remember(model){mutableStateOf<Pair<Double,Double>?>(null)};var text by remember(model){mutableStateOf("")};var keys by remember(model){mutableStateOf("ctrl+l")}
    LaunchedEffect(model){model.launch{model.refresh()}};DisposableEffect(model){onDispose{model.close()}}
    LaunchedEffect(model.frameId){from=null}
    fun point(kind:String,extra:JsonObject=buildJsonObject{})=buildJsonObject{put("kind",kind);put("x",x);put("y",y);extra.forEach{(name,value)->put(name,value)}}
    Column(modifier,verticalArrangement=Arrangement.spacedBy(8.dp)){
        Row{TextButton(onClick=onClose){Text("云桌面")};Text("本机应用接管",style=MaterialTheme.typography.titleMedium);TextButton(onClick={model.launch{model.refresh()}},enabled=!model.busy){Text("刷新授权")}}
        if(model.problem.isNotEmpty())Text(model.problem,color=MaterialTheme.colorScheme.error);if(model.notice.isNotEmpty())Text(model.notice,style=MaterialTheme.typography.bodySmall)
        LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(10.dp)){
            model.pending?.let{command->item{Card{Column(Modifier.padding(12.dp)){Text("原操作待确认 · "+command.kind);Text(command.requestId,style=MaterialTheme.typography.bodySmall);TextButton(onClick={model.readReceipt()},enabled=!model.busy){Text("读取原回执")};if(command.kind=="input")TextButton(onClick={model.observeUnknown()},enabled=!model.busy){Text("保留未知事实，以新画面继续观察")};if(command.kind=="close")TextButton(onClick={model.submit(command)},enabled=!model.busy){Text("继续同一原回交")}}}}}
            if(model.original==null){item{Text("仅分享准确已连接的Windows profile；不授予Shell、文件、Pi批准或系统设置。",style=MaterialTheme.typography.bodySmall)};items(model.rows,key={it.sdText("scopeId")}){row->Button(onClick={selected=row},enabled=model.ready&&!model.busy&&model.pending==null&&row.sdYes("available")){Text(row.sdText("deviceId")+" · "+row.sdText("sessionId"))}};if(model.rows.isEmpty()&&!model.busy)item{Text("此配对尚无单独本机桌面授权，由原主人明确分享。")}}
            else{
                item{Row{Button(onClick={model.launch{model.capture()}},enabled=model.ready&&!model.busy&&model.pending==null){Text("读取当前画面")};TextButton(onClick={model.handBack()},enabled=!model.busy){Text("关闭并交回")}}}
                model.bitmap?.let{image->item{Image(image.asImageBitmap(),contentDescription="原Windows当前截图，轻点选定位置",contentScale=ContentScale.FillBounds,modifier=Modifier.fillMaxWidth().aspectRatio(image.width.toFloat()/image.height).pointerInput(model.frameId){detectTapGestures{point->if(size.width>0&&size.height>0){x=(point.x/size.width).toDouble().coerceIn(0.0,1.0);y=(point.y/size.height).toDouble().coerceIn(0.0,1.0)}}})}}
                item{Text("所选位置："+"%.3f, %.3f".format(x,y)+"；先点图选点，再明确执行。",style=MaterialTheme.typography.bodySmall)
                    Row{for(button in listOf("left","right"))TextButton(onClick={model.input(point("click",buildJsonObject{put("button",button);put("count",1)}))},enabled=!model.busy&&model.pending==null&&model.frameId!=null){Text(if(button=="left")"左键" else "右键")};TextButton(onClick={model.input(point("click",buildJsonObject{put("button","left");put("count",2)}))},enabled=!model.busy&&model.pending==null&&model.frameId!=null){Text("双击")}}
                    Row{TextButton(onClick={from=x to y},enabled=model.frameId!=null){Text("设为拖拽起点")};TextButton(onClick={from?.let{start->model.input(buildJsonObject{put("kind","drag");put("x",start.first);put("y",start.second);put("toX",x);put("toY",y)});from=null}},enabled=!model.busy&&model.pending==null&&model.frameId!=null&&from!=null){Text("拖至所选位置")}}
                    Row{for(direction in listOf("up","down","left","right"))TextButton(onClick={model.input(point("scroll",buildJsonObject{put("direction",direction);put("amount",3)}))},enabled=!model.busy&&model.pending==null&&model.frameId!=null){Text(mapOf("up" to "上滚","down" to "下滚","left" to "左滚","right" to "右滚")[direction]!!)}}
                    OutlinedTextField(text,onValueChange={text=it},label={Text("输入到所选原位置")},modifier=Modifier.fillMaxWidth());TextButton(onClick={model.input(point("type",buildJsonObject{put("text",text);put("pressEnter",false)}))},enabled=!model.busy&&model.pending==null&&model.frameId!=null&&text.length<=4000){Text("明确输入文字")}
                    OutlinedTextField(keys,onValueChange={keys=it},label={Text("原组合键，如ctrl+l")},modifier=Modifier.fillMaxWidth());TextButton(onClick={model.input(buildJsonObject{put("kind","shortcut");put("keys",keys)})},enabled=!model.busy&&model.pending==null&&model.frameId!=null){Text("明确发送组合键")}
                    Text("每次输入消耗原截图，随后读取新图。仅显示原驱动返回，不代表业务动作完成；物理用户接管优先。",style=MaterialTheme.typography.bodySmall)
                }
            }
        }
        if(model.busy)LinearProgressIndicator(Modifier.fillMaxWidth())
    }
    selected?.let{row->AlertDialog(onDismissRequest={selected=null},title={Text("接管原Windows桌面")},text={Text(row.sdText("deviceId")+" / "+row.sdText("sessionId")+"。原Pi输入将暂停，后续仅操作此准确profile；完成后关闭并交回。")},confirmButton={TextButton(onClick={selected=null;model.open(row)}){Text("确认接管")}},dismissButton={TextButton(onClick={selected=null}){Text("返回")}})}
}
