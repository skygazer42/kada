package app.kada.mobile

import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import app.kada.mobile.core.*
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import kotlinx.serialization.decodeFromString

/** Native call controls; approvals, credentials and task confirmation stay in the original chat UI. */
@Composable fun NativeVoiceControls(client: PortalClient?, task: String?, available: Boolean) {
    val context = LocalContext.current
    val latestClient by rememberUpdatedState(client)
    val current by VoiceCallService.current.collectAsState()
    data class Pick(val client:PortalClient,val target:VoiceCallTarget,val pairingId:String)
    var pending by remember { mutableStateOf<Pick?>(null) }
    var problem by remember { mutableStateOf("") }
    val coroutine=rememberCoroutineScope();var choosing by remember{mutableStateOf(false)};var loading by remember{mutableStateOf(false)};var choices by remember{mutableStateOf<List<VoiceCallTarget>>(emptyList())};var selected by remember{mutableStateOf<VoiceCallTarget?>(null)}
    var choosingPairing by remember{mutableStateOf<String?>(null)}
    var choosingSession by remember{mutableStateOf<JsonObject?>(null)};var originalStart by remember{mutableStateOf<VoiceCallStartCommand?>(null)};var markerReadable by remember{mutableStateOf(true)}
    val store=remember(context){DeviceStore(context)}
    LaunchedEffect(client){choosing=false;choices=emptyList();selected=null;choosingPairing=null;choosingSession=null;originalStart=null;markerReadable=true}
    LaunchedEffect(selected,choosingPairing){originalStart=null;markerReadable=true;val target=selected;val pairing=choosingPairing;if(target!=null&&pairing!=null&&client!=null){try{val raw=store.draft(target.journalPrefix(client.host,pairing)+"start");if(raw.isNotEmpty()){val command=Json.decodeFromString<VoiceCallStartCommand>(raw);require(choosingSession?.let{command.belongs(client.host,it)}==true&&command.target.id==target.id&&command.target.kind==target.kind);originalStart=command}}catch(error:Exception){markerReadable=false;problem="原起呼记录不可读或目标不符，保留记录并停止新通话。"}}}
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
        val target = pending; pending = null
        if (allowed && target != null) try { require(latestClient===target.client){"原电脑已切换，请重新明确选择目标。"};VoiceCallService.start(context.applicationContext, target.client, target.target.id,target.target,target.pairingId) }
        catch (error: Exception) { problem = error.message ?: "无法开始通话。" }
        else if (!allowed) problem = "请允许麦克风后，再明确开始通话。"
    }
    if (current == null || current?.live == false) {
        if (available && client != null) TextButton(onClick = {
            if(loading)return@TextButton;loading=true;problem="";selected=null;choices=emptyList();choosing=true;val original=client
            coroutine.launch{val fork=original.fork();try{val session=fork.session();val pairing=session["pairingId"]?.jsonPrimitive?.contentOrNull;require(pairing!=null&&session["accountId"]?.jsonPrimitive?.contentOrNull==original.host.accountId&&session["deviceId"]?.jsonPrimitive?.contentOrNull==original.host.deviceId);val directory=fork.request("/remote/api/voice-targets").jsonObject
                val chats=requireNotNull(directory["chats"] as? JsonArray){"原私聊通话目录格式不可用。"}.map{it.jsonObject}.map{VoiceCallTarget("chat",it.getValue("id").jsonPrimitive.content,it.getValue("title").jsonPrimitive.content)}
                val rooms=requireNotNull(directory["rooms"] as? JsonArray){"原团队通话目录格式不可用。"}.map{it.jsonObject}.flatMap{room->requireNotNull(room["members"] as? JsonArray){"原团队成员目录格式不可用。"}.map{member->val row=member.jsonObject;VoiceCallTarget("room",room.getValue("id").jsonPrimitive.content,room.getValue("title").jsonPrimitive.content+" · "+row.getValue("name").jsonPrimitive.content,room.getValue("roomRevision").jsonPrimitive.long,row.getValue("id").jsonPrimitive.content,row.getValue("revision").jsonPrimitive.long)}}
                require((chats+rooms).map{it.kind+":"+it.id+":"+it.memberId.orEmpty()}.distinct().size==chats.size+rooms.size){"原通话目录包含重复身份，请重新读取。"}
                if(latestClient===original&&choosing){choices=chats+rooms;choosingPairing=pairing;choosingSession=session}
            }catch(error:CancellationException){throw error}catch(error:Exception){problem=error.message?:"原语音目标目录不可用。"}finally{fork.close();loading=false}}
        },enabled=!loading&&pending==null) { Text("选择私聊或团队实时通话") }
    }
    if (problem.isNotEmpty()) Text(problem, color = MaterialTheme.colorScheme.error)
    current?.let { call -> VoiceCallCard(call) }
    if(choosing)AlertDialog(onDismissRequest={if(!loading)choosing=false},title={Text("选择本次原通话目标")},text={Column(Modifier.heightIn(max=480.dp).verticalScroll(rememberScrollState())){if(loading)Text("正在读取当前配对获授权的目标…");if(problem.isNotEmpty())Text(problem,color=MaterialTheme.colorScheme.error);for(target in choices)Row{RadioButton(selected==target,onClick={selected=target});Column{Text((if(target.kind=="room")"团队 · " else "私聊 · ")+target.title);if(target.kind=="room")Text("团队修订 ${target.roomRevision} · 成员修订 ${target.memberRevision}",style=MaterialTheme.typography.bodySmall)}};if(!loading&&choices.isEmpty())Text("当前配对没有可通话的已共享目标。");originalStart?.let{command->Text("原待续通话：${command.target.title} · ${command.callId}",style=MaterialTheme.typography.bodySmall);TextButton(onClick={if(client!=null&&!loading){loading=true;val original=client;coroutine.launch{val fork=original.fork();try{val session=fork.session();require(command.belongs(original.host,session));val result=fork.request(command.target.prefix+"/${command.callId}/end","POST",buildJsonObject{put("lines",JsonArray(emptyList()))}).jsonObject;require(result["ended"]?.jsonPrimitive?.booleanOrNull==true);val slot=command.target.journalPrefix(original.host,command.pairingId)+"start";val saved=store.draft(slot);if(saved.isNotEmpty()&&Json.decodeFromString<VoiceCallStartCommand>(saved)==command)store.draft(slot,"");originalStart=null;problem="只结束原通话，未取消原派工；文字与未知请求记录保留。"}catch(error:Exception){problem=error.message?:"原通话结束结果未知，保留原命令。"}finally{fork.close();loading=false}}}},enabled=!loading){Text("结束原通话，保留未决工作记录")}};Text("本次目标与成员固定。团队沿宿主原预算和逐次审批，不从手机增加额度。",style=MaterialTheme.typography.bodySmall)}},confirmButton={TextButton(onClick={val target=originalStart?.target?:selected;val pairing=choosingPairing;if(client!=null&&target!=null&&pairing!=null){pending=Pick(client,target,pairing);choosing=false;permission.launch(Manifest.permission.RECORD_AUDIO)}},enabled=!loading&&markerReadable&&selected!=null&&choosingPairing!=null){Text(if(originalStart==null)"按此原目标开始" else "明确续办原通话")}},dismissButton={TextButton(onClick={choosing=false},enabled=!loading){Text("返回")}})
}

@Composable private fun VoiceCallCard(call: NativeVoiceCall) {
    val state by call.state.collectAsState()
    val lines by call.lines.collectAsState()
    val problem by call.problem.collectAsState()
    var expanded by remember(call) { mutableStateOf(false) }
    Card(Modifier.fillMaxWidth()) { Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("实时通话 · " + call.host.computer.name, style = MaterialTheme.typography.titleSmall)
        call.target?.let{Text((if(it.kind=="room")"固定团队 · " else "固定私聊 · ")+it.title,style=MaterialTheme.typography.bodySmall)}
        Text(voicePhaseText(state))
        problem?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        Text("音频发送到宿主配置的语音服务；任务和审批仍在原助手会话中。", style = MaterialTheme.typography.bodySmall)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (state.phase != VoicePhase.Ended) {
                TextButton(onClick = { call.mute() }) { Text(if (state.muted) "取消静音" else "静音") }
                TextButton(onClick = { call.interrupt() }) { Text("打断播放") }
                if (state.phase == VoicePhase.Interrupted) TextButton(onClick = { call.focus(true) }) { Text("恢复音频") }
                Button(onClick = { VoiceCallService.end(call.controlId) }) { Text("结束") }
            } else TextButton(onClick = { VoiceCallService.dismiss() }) { Text("关闭通话记录") }
        }
        TextButton(onClick = { expanded = !expanded }) { Text(if (expanded) "收起文字" else "查看本次文字") }
        if (expanded) Column(Modifier.heightIn(max = 220.dp).verticalScroll(rememberScrollState())) {
            for (line in lines) Text((if (line.from == "user") "你：" else "语音：") + line.text, Modifier.padding(vertical = 4.dp))
        }
    } }
}
