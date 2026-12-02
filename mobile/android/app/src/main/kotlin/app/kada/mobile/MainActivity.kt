package app.kada.mobile

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.work.*
import app.kada.mobile.core.*
import java.io.File
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.*
import kotlinx.serialization.json.*

/** Codync computer selection/native chat flow adapted to Kada's paired portal contract. */
@OptIn(ExperimentalMaterial3Api::class)
class MainActivity : ComponentActivity() {
    private var incoming by mutableStateOf("")
    private var target by mutableStateOf<Pair<String,String>?>(null)
    private val notifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
        DeviceStore(this).notifications(allowed)
        if(allowed) PushRegistration.schedule(this)
        if(allowed) WorkManager.getInstance(this).enqueueUniquePeriodicWork("kada-updates", ExistingPeriodicWorkPolicy.UPDATE, PeriodicWorkRequestBuilder<BackgroundUpdates>(15, TimeUnit.MINUTES).setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build())
    }
    private fun noticeTarget(source:Intent):Pair<String,String>?{val computer=source.getStringExtra("computer")?:return null;source.getStringExtra("voiceTarget")?.let{id->if(source.getStringExtra("voiceKind") in setOf("chat","room")&&Regex("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}").matches(id))return computer to "voice:$id"};return source.getStringExtra("conversation")?.let{computer to it}}
    override fun onCreate(savedInstanceState: Bundle?) { super.onCreate(savedInstanceState); incoming = intent.dataString.orEmpty(); target = noticeTarget(intent); setContent { MaterialTheme { KadaApp(incoming, target) { if(android.os.Build.VERSION.SDK_INT >= 33) notifications.launch(Manifest.permission.POST_NOTIFICATIONS) else { DeviceStore(this).notifications(true); WorkManager.getInstance(this).enqueueUniquePeriodicWork("kada-updates", ExistingPeriodicWorkPolicy.UPDATE, PeriodicWorkRequestBuilder<BackgroundUpdates>(15, TimeUnit.MINUTES).build()) } } } } }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); incoming = intent.dataString.orEmpty(); target = noticeTarget(intent) }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable private fun KadaApp(incoming: String, target: Pair<String,String>?, enableNotifications: () -> Unit) {
    val context = LocalContext.current; val store = remember { DeviceStore(context) }; val identity = remember { store.identity() }; val scope = rememberCoroutineScope()
    var hosts by remember { mutableStateOf(store.hosts()) }; var selected by remember { mutableStateOf<PortalHost?>(null) }; var client by remember { mutableStateOf<PortalClient?>(null) }
    var pairing by remember { mutableStateOf(incoming) }; var busy by remember { mutableStateOf(false) }; var problem by remember { mutableStateOf("") }; var relay by remember { mutableStateOf(false) }
    var catalog by remember { mutableStateOf<List<JsonObject>>(emptyList()) }; var conversation by remember { mutableStateOf<String?>(null) }; var view by remember { mutableStateOf<JsonObject?>(null) }; var session by remember { mutableStateOf<JsonObject?>(null) }
    var discovered by remember { mutableStateOf<List<DiscoveredComputer>>(emptyList()) }; var approvals by remember { mutableStateOf<List<JsonObject>>(emptyList()) }
    var organizationsOpen by remember { mutableStateOf(false) }
    var sharedLibraryOpen by remember { mutableStateOf(false) }
    var assistantSettingsOpen by remember { mutableStateOf(false) }
    var teamSettingsOpen by remember { mutableStateOf(false) }
    var projectSettingsOpen by remember { mutableStateOf(false) }
    var cloudDesktopsOpen by remember { mutableStateOf(false) }
    var sharedWorkOpen by remember { mutableStateOf(false) };var managementMenu by remember { mutableStateOf(false) }
    var workflowTarget by remember { mutableStateOf<NativeWorkflowTarget?>(null) };var workflowSchedulesOpen by remember { mutableStateOf(false) }
    var appConnectionsOpen by remember { mutableStateOf(false) }
    var text by remember { mutableStateOf("") }; var attachments by remember { mutableStateOf<List<String>>(emptyList()) }; var pendingFile by remember { mutableStateOf<Pair<Uri,String>?>(null) }
    fun run(work: suspend () -> Unit) { if(busy) return; scope.launch { busy = true; problem = ""; try { work() } catch(error: Throwable) { problem = error.message ?: "操作失败" } finally { busy = false } } }
    suspend fun refresh() { val current = client ?: return; session = current.session(); catalog = current.conversations().map { it.jsonObject }; approvals = current.request("/remote/api/action-approvals").jsonArray.map { it.jsonObject }; conversation?.let { view = current.history(it) } }
    fun choose(host: PortalHost) { run { appConnectionsOpen=false;workflowTarget=null;workflowSchedulesOpen=false;organizationsOpen=false;sharedWorkOpen=false;sharedLibraryOpen=false;assistantSettingsOpen=false;teamSettingsOpen=false;projectSettingsOpen=false;cloudDesktopsOpen=false; client?.close(); selected = host; session = null; client = PortalClient(host, identity, relay); conversation = null; view = null; catalog = emptyList(); refresh(); if(store.notifications()) PushRegistration.schedule(context) } }
    LaunchedEffect(incoming) { if(incoming.isNotEmpty()) pairing = incoming }
    LaunchedEffect(target) { target?.let { (computer, thread) -> val host = hosts.find { it.computer.id == computer } ?: return@let;val workflow=NativeWorkflowTarget.parse(thread);if(thread.startsWith("workflow:")&&workflow==null){problem="原流程通知身份不可用。";return@let};run { appConnectionsOpen=false;workflowTarget=null;workflowSchedulesOpen=false;organizationsOpen=false;sharedWorkOpen=false;sharedLibraryOpen=false;assistantSettingsOpen=false;teamSettingsOpen=false;projectSettingsOpen=false;cloudDesktopsOpen=false; client?.close(); selected = host;session=null;client = PortalClient(host, identity, relay); conversation = thread.takeUnless{workflow!=null||it.startsWith("voice:")};view=null; text = conversation?.let{store.draft(computer + ":" + it)}.orEmpty(); refresh();if(workflow!=null){require(session?.get("pairingId")?.jsonPrimitive?.contentOrNull==workflow.pairingId&&session?.get("workflowRunners")?.jsonPrimitive?.booleanOrNull==true){"通知属于旧配对或原流程入口已撤回。"};workflowTarget=workflow} } } }
    LaunchedEffect(selected?.computer?.id, conversation) { while(true) { delay(2200); if(!busy && !organizationsOpen && !sharedWorkOpen && !sharedLibraryOpen && !assistantSettingsOpen && !teamSettingsOpen && !projectSettingsOpen && !cloudDesktopsOpen && workflowTarget==null && !workflowSchedulesOpen && !appConnectionsOpen && client != null) try { refresh() } catch(error: Throwable) { problem = error.message ?: "连接中断" } } }
    DisposableEffect(Unit) { onDispose { client?.close() } }
    val opener = androidx.activity.compose.rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> if(uri != null) pendingFile = uri to UUID.randomUUID().toString() }
    LaunchedEffect(pendingFile) { val (uri, _) = pendingFile ?: return@LaunchedEffect; pendingFile = null; val target = conversation ?: return@LaunchedEffect
        run { val name = context.contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if(it.moveToFirst()) it.getString(0) else "attachment.bin" } ?: "attachment.bin"
            val bytes = withContext(Dispatchers.IO) { context.contentResolver.openInputStream(uri)!!.use { input -> val out = java.io.ByteArrayOutputStream(); val buffer = ByteArray(65536); while(true) { val n = input.read(buffer); if(n < 0) break; require(out.size() + n <= 5 * 1024 * 1024) { "附件不能超过 5 MiB" }; out.write(buffer, 0, n) }; out.toByteArray() } }
            attachments = attachments + requireNotNull(client).upload(target, name, context.contentResolver.getType(uri) ?: "application/octet-stream", bytes) }
    }
    Scaffold(topBar = { TopAppBar(title = { Text(selected?.computer?.name ?: "Kada") }, navigationIcon = { if(selected != null) TextButton(onClick = { appConnectionsOpen=false;workflowTarget=null;workflowSchedulesOpen=false;organizationsOpen=false;sharedWorkOpen=false;sharedLibraryOpen=false;assistantSettingsOpen=false;teamSettingsOpen=false;projectSettingsOpen=false;cloudDesktopsOpen=false; client?.close(); client = null; selected = null; conversation = null; view = null }) { Text("电脑") } }, actions = {
        if(client!=null)Box{TextButton(onClick={managementMenu=true},enabled=!busy){Text("管理")};DropdownMenu(managementMenu,{managementMenu=false}){
            if(session?.get("organizations")?.jsonPrimitive?.booleanOrNull==true)DropdownMenuItem(text={Text("组织与项目")},onClick={appConnectionsOpen=false;workflowTarget=null;workflowSchedulesOpen=false;sharedWorkOpen=false;sharedLibraryOpen=false;assistantSettingsOpen=false;teamSettingsOpen=false;projectSettingsOpen=false;cloudDesktopsOpen=false;organizationsOpen=true;managementMenu=false})
            if(session?.get("sharedRooms")?.jsonPrimitive?.booleanOrNull==true||session?.get("workItems")?.jsonPrimitive?.booleanOrNull==true)DropdownMenuItem(text={Text("团队与工作项")},onClick={appConnectionsOpen=false;workflowTarget=null;workflowSchedulesOpen=false;organizationsOpen=false;sharedLibraryOpen=false;assistantSettingsOpen=false;teamSettingsOpen=false;projectSettingsOpen=false;cloudDesktopsOpen=false;sharedWorkOpen=true;managementMenu=false})
            if(listOf("sharedTemplates","templateInstalls","sharedPages").any{session?.get(it)?.jsonPrimitive?.booleanOrNull==true})DropdownMenuItem(text={Text("模板与页面")},onClick={appConnectionsOpen=false;workflowTarget=null;workflowSchedulesOpen=false;organizationsOpen=false;sharedWorkOpen=false;assistantSettingsOpen=false;teamSettingsOpen=false;projectSettingsOpen=false;cloudDesktopsOpen=false;sharedLibraryOpen=true;managementMenu=false})
            if(session?.get("appConnections")?.jsonPrimitive?.booleanOrNull==true)DropdownMenuItem(text={Text("应用连接")},onClick={workflowTarget=null;workflowSchedulesOpen=false;organizationsOpen=false;sharedWorkOpen=false;sharedLibraryOpen=false;assistantSettingsOpen=false;teamSettingsOpen=false;projectSettingsOpen=false;cloudDesktopsOpen=false;appConnectionsOpen=true;managementMenu=false})
            if(session?.get("workflowSchedules")?.jsonPrimitive?.booleanOrNull==true)DropdownMenuItem(text={Text("流程自动运行")},onClick={appConnectionsOpen=false;workflowTarget=null;organizationsOpen=false;sharedWorkOpen=false;sharedLibraryOpen=false;assistantSettingsOpen=false;teamSettingsOpen=false;projectSettingsOpen=false;cloudDesktopsOpen=false;workflowSchedulesOpen=true;managementMenu=false})
            if(session?.get("assistantSettings")?.jsonPrimitive?.booleanOrNull==true)DropdownMenuItem(text={Text("助手设置")},onClick={appConnectionsOpen=false;workflowTarget=null;workflowSchedulesOpen=false;organizationsOpen=false;sharedWorkOpen=false;sharedLibraryOpen=false;teamSettingsOpen=false;projectSettingsOpen=false;cloudDesktopsOpen=false;assistantSettingsOpen=true;managementMenu=false})
            if(session?.get("teamSettings")?.jsonPrimitive?.booleanOrNull==true)DropdownMenuItem(text={Text("团队设置")},onClick={appConnectionsOpen=false;workflowTarget=null;workflowSchedulesOpen=false;organizationsOpen=false;sharedWorkOpen=false;sharedLibraryOpen=false;assistantSettingsOpen=false;projectSettingsOpen=false;cloudDesktopsOpen=false;teamSettingsOpen=true;managementMenu=false})
            if(session?.get("projectSettings")?.jsonPrimitive?.booleanOrNull==true)DropdownMenuItem(text={Text("项目配置")},onClick={appConnectionsOpen=false;workflowTarget=null;workflowSchedulesOpen=false;organizationsOpen=false;sharedWorkOpen=false;sharedLibraryOpen=false;assistantSettingsOpen=false;teamSettingsOpen=false;cloudDesktopsOpen=false;projectSettingsOpen=true;managementMenu=false})
            if(listOf("cloudDesktops","cloudManagement","systemDesktops").any{session?.get(it)?.jsonPrimitive?.booleanOrNull==true})DropdownMenuItem(text={Text("电脑接管与管理")},onClick={appConnectionsOpen=false;workflowTarget=null;workflowSchedulesOpen=false;organizationsOpen=false;sharedWorkOpen=false;sharedLibraryOpen=false;assistantSettingsOpen=false;teamSettingsOpen=false;projectSettingsOpen=false;cloudDesktopsOpen=true;managementMenu=false})
        }};TextButton(onClick = { run { refresh() } }, enabled = !busy && client != null) { Text("刷新") }
    }) }) { padding ->
        Column(Modifier.padding(padding).padding(16.dp).fillMaxSize(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if(problem.isNotEmpty()) Text(problem, color = MaterialTheme.colorScheme.error)
            NativeVoiceControls(client, session?.get("assistantChatTaskId")?.jsonPrimitive?.contentOrNull,
                !busy && session?.get("realtimeVoice")?.jsonPrimitive?.booleanOrNull == true)
            if(appConnectionsOpen&&client!=null){val pairingId=session?.get("pairingId")?.jsonPrimitive?.contentOrNull;if(pairingId==null){Text("先刷新原配对身份。")}else{key(client,pairingId){NativeConnections(client!!,pairingId,store,{appConnectionsOpen=false},Modifier.weight(1f))}}}
            else if(workflowTarget!=null&&client!=null){val original=workflowTarget!!;key(client,original){NativeWorkflowRunners(client!!,original.pairingId,store,{workflowTarget=null},Modifier.weight(1f),initialTarget=original)}}
            else if(workflowSchedulesOpen&&client!=null){val pairingId=session?.get("pairingId")?.jsonPrimitive?.contentOrNull;if(pairingId==null){Text("先刷新原配对身份。")}else{key(client,pairingId){NativeWorkflowEditors(client!!,pairingId,store,{workflowSchedulesOpen=false},Modifier.weight(1f),schedules=true)}}}
            else if(cloudDesktopsOpen&&client!=null){val pairingId=session?.get("pairingId")?.jsonPrimitive?.contentOrNull;if(pairingId==null){Text("先刷新原配对身份。")}else{key(client,pairingId){NativeCloudDesktops(client!!,pairingId,store,{cloudDesktopsOpen=false},Modifier.weight(1f))}}
            else if(projectSettingsOpen&&client!=null){val pairingId=session?.get("pairingId")?.jsonPrimitive?.contentOrNull;if(pairingId==null){Text("先刷新原配对身份。")}else{key(client,pairingId){NativeProjectSettings(client!!,pairingId,store,{projectSettingsOpen=false},Modifier.weight(1f))}}
            else if(teamSettingsOpen&&client!=null){val pairingId=session?.get("pairingId")?.jsonPrimitive?.contentOrNull;if(pairingId==null){Text("先刷新原配对身份。")}else{key(client,pairingId){NativeTeamSettings(client!!,pairingId,store,{teamSettingsOpen=false},Modifier.weight(1f))}}
            else if(assistantSettingsOpen&&client!=null){val pairingId=session?.get("pairingId")?.jsonPrimitive?.contentOrNull;if(pairingId==null){Text("先刷新原配对身份。")}else{key(client,pairingId){NativeAssistantSettings(client!!,pairingId,store,{assistantSettingsOpen=false},Modifier.weight(1f))}}
            else if(sharedLibraryOpen&&client!=null){val pairingId=session?.get("pairingId")?.jsonPrimitive?.contentOrNull;if(pairingId==null){Text("先刷新原配对身份。")}else{key(client,pairingId){NativeSharedLibrary(client!!,pairingId,store,{sharedLibraryOpen=false},Modifier.weight(1f))}}
            else if(sharedWorkOpen&&client!=null){val pairingId=session?.get("pairingId")?.jsonPrimitive?.contentOrNull;if(pairingId==null){Text("先刷新原配对身份。")}else{key(client,pairingId){NativeSharedWork(client!!,pairingId,store,{sharedWorkOpen=false},Modifier.weight(1f))}}
            else if(organizationsOpen&&client!=null) {
                val pairingId=session?.get("pairingId")?.jsonPrimitive?.contentOrNull
                if(pairingId==null) Text("先刷新原配对身份后再打开组织。")
                else key(client,pairingId){NativeOrganizations(client!!,pairingId,store,{organizationsOpen=false},Modifier.weight(1f))}
            } else if(selected == null) {
                Text("选择执行电脑", style = MaterialTheme.typography.headlineSmall)
                TextButton(onClick = { discovered = LocalDiscovery.candidates(context) }) { Text("发现局域网电脑") }
                for(candidate in discovered) Text(candidate.id + " · " + candidate.urls.joinToString() + "（需原电脑配对链接）", style = MaterialTheme.typography.bodySmall)
                Row { Switch(relay, { relay = it }); Text("通过此电脑已配置的私有中继连接") }
                LazyColumn(Modifier.weight(1f)) { items(hosts, key = { it.computer.id }) { host -> Card(Modifier.fillMaxWidth().padding(vertical = 4.dp)) { Column(Modifier.padding(14.dp)) { Text(host.computer.name); Text(host.origin, style = MaterialTheme.typography.bodySmall); Row { Button(onClick = { choose(host) }, enabled = !busy) { Text("连接") }; TextButton(onClick = { store.remove(host.computer.id); hosts = store.hosts() }) { Text("移除本机配对") } } } } } }
                OutlinedTextField(pairing, { pairing = it }, label = { Text("粘贴原电脑生成的 kada://pair 链接") }, modifier = Modifier.fillMaxWidth())
                Button(onClick = { run { val host = PortalClient.pair(pairing, identity); store.save(host); hosts = store.hosts(); pairing = "" } }, enabled = !busy && pairing.isNotBlank()) { Text("配对电脑") }
                TextButton(onClick = enableNotifications) { Text("开启后台提醒") }
            } else if(conversation == null) {
                Row { Button(onClick = { val id = UUID.randomUUID().toString(); conversation = id; text = store.draft(selected!!.computer.id + ":" + id); view = null }) { Text("新对话") }; session?.get("assistantChatTaskId")?.jsonPrimitive?.contentOrNull?.let { id -> TextButton(onClick = { conversation = "assistant:$id"; text = store.draft(selected!!.computer.id + ":assistant:$id"); run { view = client!!.history("assistant:$id") } }) { Text("原具名助手") } } }
                LazyColumn(Modifier.weight(1f)) { items(catalog, key = { it.getValue("conversationId").jsonPrimitive.content }) { item -> TextButton(onClick = { conversation = item.getValue("conversationId").jsonPrimitive.content; text = store.draft(selected!!.computer.id + ":" + conversation); run { view = client!!.history(conversation!!) } }) { Column { Text(item["title"]?.jsonPrimitive?.contentOrNull ?: "对话"); Text(item["task"]?.takeUnless { it is JsonNull }?.jsonObject?.get("status")?.jsonPrimitive?.contentOrNull.orEmpty()) } } }; items(approvals) { approval -> NativeApproval(approval, busy) { decision -> run { client!!.request("/remote/api/action-approvals/" + approval.getValue("taskId").jsonPrimitive.content + "/" + approval.getValue("approvalId").jsonPrimitive.content, "POST", buildJsonObject { put("decision", decision); put("digest", approval.getValue("digest")) }); refresh() } } } }
            } else {
                TextButton(onClick = { conversation = null; view = null; attachments = emptyList() }) { Text("返回对话列表") }
                val task = view?.get("task") as? JsonObject
                Text(task?.get("status")?.jsonPrimitive?.contentOrNull ?: "新对话", style = MaterialTheme.typography.labelLarge)
                LazyColumn(Modifier.weight(1f)) {
                    items((view?.get("messages") as? JsonArray)?.map { it.jsonObject } ?: emptyList(), key = { it.getValue("sequence").jsonPrimitive.long }) { item -> Card(Modifier.fillMaxWidth().padding(vertical = 4.dp)) { Column(Modifier.padding(12.dp)) { Text(if(item["role"]?.jsonPrimitive?.content == "user") "你" else "助手", style = MaterialTheme.typography.labelSmall); Text(item["text"]?.jsonPrimitive?.contentOrNull.orEmpty()) } } }
                    if(task?.get("brief") is JsonObject && task["briefDigest"]?.jsonPrimitive?.contentOrNull != null) item { Card { Column(Modifier.padding(12.dp)) { Text("任务确认"); Text(task["brief"]!!.toString()); Button(onClick = { run { client!!.confirm(conversation!!, task["brief"]!!.jsonObject.getValue("revision").jsonPrimitive.long, task.getValue("briefDigest").jsonPrimitive.content); refresh() } }, enabled = !busy) { Text("确认本次任务") } } } }
                    items((task?.get("childQuestions") as? JsonArray)?.map { it.jsonObject } ?: emptyList()) { question -> Column(Modifier.padding(10.dp)) { Text(question["text"]?.jsonPrimitive?.contentOrNull.orEmpty()); Button(onClick = { run { val current = conversation!!; val answer = text; val id = store.sendId(selected!!.computer.id + ":" + current + ":child:" + question.getValue("questionId").jsonPrimitive.content, answer); client!!.answerChild(current, question.getValue("childId").jsonPrimitive.long, question.getValue("questionId").jsonPrimitive.content, answer, id); text = ""; store.draft(selected!!.computer.id + ":" + current, ""); refresh() } }, enabled = !busy && text.isNotBlank()) { Text("将输入框内容答复给此子任务") } } }
                    val artifacts = task?.get("delivery")?.takeUnless { it is JsonNull }?.jsonObject?.get("artifacts") as? JsonArray
                    items(artifacts?.map { it.jsonObject } ?: emptyList()) { item -> TextButton(onClick = { run { val bytes = client!!.download(item); val folder = File(context.cacheDir, "downloads").apply { mkdirs() }; val filename = item["name"]?.jsonPrimitive?.contentOrNull?.replace(Regex("[^\\p{L}\\p{N}._-]"), "_") ?: "result.bin"; val file = File(folder, filename); withContext(Dispatchers.IO) { file.writeBytes(bytes) }; val uri = Uri.parse("content://${context.packageName}.downloads/${Uri.encode(filename)}"); context.startActivity(Intent(Intent.ACTION_SEND).setType("application/octet-stream").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)) } }) { Text("下载 / 分享 " + item["name"]?.jsonPrimitive?.contentOrNull) } }
                    items(approvals) { approval -> NativeApproval(approval, busy) { decision -> run { client!!.request("/remote/api/action-approvals/" + approval.getValue("taskId").jsonPrimitive.content + "/" + approval.getValue("approvalId").jsonPrimitive.content, "POST", buildJsonObject { put("decision", decision); put("digest", approval.getValue("digest")) }); refresh() } } }
                }
                if(attachments.isNotEmpty()) Text("已附加 ${attachments.size} 个文件")
                if(!conversation!!.startsWith("assistant:") && task?.get("controlVersion")?.jsonPrimitive?.contentOrNull != null) Row { for(action in (task["controls"] as? JsonArray)?.map { it.jsonPrimitive.content } ?: emptyList()) TextButton(onClick = { run { client!!.control(conversation!!, action, task.getValue("controlVersion").jsonPrimitive.content); refresh() } }, enabled = !busy) { Text(mapOf("pause" to "暂停", "continue" to "继续", "cancel" to "取消任务")[action] ?: action) } }
                task?.get("question")?.jsonPrimitive?.contentOrNull?.let { Text(it) }
                OutlinedTextField(text, { text = it; store.draft(selected!!.computer.id + ":" + conversation, it) }, label = { Text("消息或原问题答复") }, enabled = !busy, modifier = Modifier.fillMaxWidth(), maxLines = 5)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextButton(onClick = { opener.launch(arrayOf("*/*")) }, enabled = !busy && attachments.size < 4) { Text("附件") }
                    Button(onClick = { run { val id = store.sendId(selected!!.computer.id + ":" + conversation, text + attachments.joinToString()); val question = task?.get("userQuestion") as? JsonObject
                        if(task?.get("status")?.jsonPrimitive?.content == "waiting_user" && question != null) client!!.answer(conversation!!, question.getValue("id").jsonPrimitive.content, text, id) else client!!.send(conversation!!, text, id, attachments)
                        text = ""; attachments = emptyList(); store.draft(selected!!.computer.id + ":" + conversation, ""); refresh() } }, enabled = !busy && (text.isNotBlank() || attachments.isNotEmpty())) { Text("发送") }
                }
            }
            if(busy) LinearProgressIndicator(Modifier.fillMaxWidth())
        }
    }
}

@Composable private fun NativeApproval(approval: JsonObject, busy: Boolean, decide: (String) -> Unit) {
    Card(Modifier.fillMaxWidth().padding(vertical = 6.dp)) { Column(Modifier.padding(12.dp)) {
        Text(approval["tool"]?.jsonPrimitive?.contentOrNull ?: "应用动作", style = MaterialTheme.typography.titleSmall)
        Text(approval["argumentsPreview"]?.jsonPrimitive?.contentOrNull ?: approval.toString())
        Row { Button(onClick = { decide("allow") }, enabled = !busy) { Text("允许本次") }; TextButton(onClick = { decide("deny") }, enabled = !busy) { Text("拒绝") } }
    } }
}
