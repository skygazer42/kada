package app.kada.mobile

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.kada.mobile.core.PortalClient
import app.kada.mobile.core.PortalHost
import kotlinx.coroutines.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*
import java.io.File
import java.util.UUID

// Codync SharedContent/ShareToBot: explicit destination, temporary file copy and original nonce.
// Fixed source/license: third_party/Codync/SYSTEM-SHARE-SOURCES.json.
@Serializable private data class SharedFile(val path:String,val name:String,val type:String,val uploaded:String?=null)
@Serializable private data class ShareCommand(val computer:String,val account:String,val device:String,val pairing:String,val conversation:String,val message:String,val source:String,val request:String,val files:List<SharedFile>)
class ShareActivity:ComponentActivity(){
    override fun onCreate(savedInstanceState:Bundle?){super.onCreate(savedInstanceState);setContent{MaterialTheme{ShareToKada(intent)}}}
    @Composable private fun ShareToKada(incoming:Intent){
        val store=remember{DeviceStore(this)};val scope=rememberCoroutineScope();var hosts by remember{mutableStateOf<List<PortalHost>>(emptyList())};var host by remember{mutableStateOf<PortalHost?>(null)};var client by remember{mutableStateOf<PortalClient?>(null)}
        var pairing by remember{mutableStateOf("")};var targets by remember{mutableStateOf<List<Pair<String,String>>>(emptyList())};var conversation by remember{mutableStateOf<String?>(null)}
        val shared=remember(incoming){incoming.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString().orEmpty().take(32000)};var message by remember{mutableStateOf(shared)}
        var pending by remember{mutableStateOf<ShareCommand?>(null)};var busy by remember{mutableStateOf(false)};var problem by remember{mutableStateOf("")};var sent by remember{mutableStateOf(false)}
        fun run(work:suspend()->Unit){if(busy)return;busy=true;problem="";scope.launch{try{work()}catch(error:CancellationException){throw error}catch(error:Exception){problem=error.message?:"原分享未完成，保留原请求。"}finally{busy=false}}}
        fun restore(value:ShareCommand){pending=value;host=hosts.find{it.computer.id==value.computer&&it.accountId==value.account&&it.deviceId==value.device};conversation=value.conversation;message=value.message;pairing=value.pairing}
        LaunchedEffect(Unit){try{hosts=store.hosts();val raw=store.draft("system-share:pending");if(raw.isNotEmpty())restore(Json.decodeFromString(raw))}catch(error:Exception){problem="原分享记录不可读，保留记录。"}}
        DisposableEffect(Unit){onDispose{client?.close()}}
        fun choose(value:PortalHost){run{client?.close();val connected=PortalClient(value,store.identity());client=connected;val session=connected.session();require(session["accountId"]?.jsonPrimitive?.content==value.accountId&&session["deviceId"]?.jsonPrimitive?.content==value.deviceId);pairing=session.getValue("pairingId").jsonPrimitive.content;val choices=connected.conversations().map{it.jsonObject}.map{it.getValue("conversationId").jsonPrimitive.content to (it["title"]?.jsonPrimitive?.contentOrNull?:"对话")}.toMutableList();session["assistantChatTaskId"]?.jsonPrimitive?.contentOrNull?.let{choices.add(0,"assistant:$it" to "原具名助手")};host=value;targets=choices;conversation=null}}
        suspend fun send(original:ShareCommand){
            val current=hosts.find{it.computer.id==original.computer&&it.accountId==original.account&&it.deviceId==original.device}?:error("原电脑配对已移除；不向其他电脑发送。")
            val connected=PortalClient(current,store.identity());try{val session=connected.session();require(session["pairingId"]?.jsonPrimitive?.contentOrNull==original.pairing&&session["accountId"]?.jsonPrimitive?.contentOrNull==original.account&&session["deviceId"]?.jsonPrimitive?.contentOrNull==original.device){"原配对身份已变化，保留分享。"}
                var command=original;for(index in command.files.indices){val file=command.files[index];if(file.uploaded!=null)continue;val path=File(file.path).canonicalFile;require(path.toPath().startsWith(File(filesDir,"system-shares").canonicalFile.toPath())){"原分享文件不在私有目录。"};val bytes=withContext(Dispatchers.IO){path.readBytes()};require(bytes.size<=5*1024*1024);val id=connected.upload(command.conversation,file.name,file.type,bytes);command=command.copy(files=command.files.mapIndexed{i,item->if(i==index)item.copy(uploaded=id)else item});store.draft("system-share:pending",Json.encodeToString(command));pending=command}
                connected.send(command.conversation,command.message,command.request,command.files.map{requireNotNull(it.uploaded)},if(command.source.isNotEmpty()&&command.message.contains(command.source))listOf(command.source)else emptyList())
                store.draft("system-share:last",Json.encodeToString(command));store.draft("system-share:pending","");pending=null;sent=true
                startActivity(Intent(this@ShareActivity,MainActivity::class.java).putExtra("computer",command.computer).putExtra("conversation",command.conversation).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP))
            }finally{connected.close()}
        }
        Column(Modifier.fillMaxSize().padding(18.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            Text("分享给 Kada",style=MaterialTheme.typography.headlineSmall);TextButton(onClick={finish()},enabled=!busy){Text("关闭")};if(problem.isNotEmpty())Text(problem,color=MaterialTheme.colorScheme.error)
            if(sent){Text("已发送到原对话。");Button(onClick={finish()}){Text("完成")}}
            else if(pending!=null){val original=pending!!;Text("原分享待确认："+original.conversation);Text(original.message);Button(onClick={run{send(original)}},enabled=!busy){Text("续办同一分享")};TextButton(onClick={store.draft("system-share:last",Json.encodeToString(original));store.draft("system-share:pending","");pending=null;conversation=null;message=shared;problem="仅结束本机等待；原消息可能已发送，未重做或取消。"},enabled=!busy){Text("仅结束本机等待")}}
            else{OutlinedTextField(message,{message=it},label={Text("给助手的话（外部分享内容保留来源）")},modifier=Modifier.fillMaxWidth(),minLines=3,enabled=!busy)
                LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(8.dp)){
                    if(host==null){items(hosts,key={it.computer.id}){value->OutlinedButton(onClick={choose(value)},enabled=!busy){Text(value.computer.name)}};if(hosts.isEmpty())item{Text("先在 Kada 中配对原电脑。")}}
                    else{item{TextButton(onClick={host=null;conversation=null},enabled=!busy){Text("选择其他电脑")};Text(host!!.computer.name);OutlinedButton(onClick={conversation=UUID.randomUUID().toString()},enabled=!busy){Text("发送到新对话")}};items(targets,key={it.first}){(id,title)->OutlinedButton(onClick={conversation=id},enabled=!busy){Text((if(conversation==id)"✓ " else "")+title)}}}
                }
                Button(enabled=!busy&&host!=null&&conversation!=null,onClick={run{
                    require(message.length<=32000&&!message.contains('\u0000'));val streams=if(incoming.action==Intent.ACTION_SEND_MULTIPLE)incoming.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()else listOfNotNull(incoming.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
                    val candidates=streams.ifEmpty{incoming.clipData?.takeIf{incoming.type?.startsWith("text/")!=true}?.let{clip->(0 until clip.itemCount).mapNotNull{clip.getItemAt(it).uri}}?:emptyList()}.distinct();require(candidates.size<=4){"一次最多分享四个文件。"}
                    val folder=File(filesDir,"system-shares/"+UUID.randomUUID()).apply{mkdirs()};val files=withContext(Dispatchers.IO){candidates.mapIndexed{index,uri->require(uri.scheme=="content"&&uri.authority!=packageName&&!uri.authority.orEmpty().startsWith(packageName+".")){"只能读取分享方授予的外部内容。"};val name=contentResolver.query(uri,arrayOf(android.provider.OpenableColumns.DISPLAY_NAME),null,null,null)?.use{if(it.moveToFirst())it.getString(0)else "file"}?:"file";val target=File(folder,index.toString());contentResolver.openInputStream(uri)!!.use{input->target.outputStream().use{output->val buffer=ByteArray(65536);var size=0;while(true){val count=input.read(buffer);if(count<0)break;size+=count;require(size<=5*1024*1024){"分享文件不能超过 5 MiB。"};output.write(buffer,0,count)}}};SharedFile(target.absolutePath,name.replace(Regex("[\\/\\p{Cc}]"),"_").take(180),contentResolver.getType(uri)?:"application/octet-stream")}}
                    require(message.isNotBlank()||files.isNotEmpty());val selected=host!!;val command=ShareCommand(selected.computer.id,selected.accountId,selected.deviceId,pairing,conversation!!,message,shared,UUID.randomUUID().toString(),files);store.draft("system-share:pending",Json.encodeToString(command));pending=command;send(command)
                }}){Text("确认目标并发送")}
            };if(busy)LinearProgressIndicator(Modifier.fillMaxWidth())
        }
    }
}
