package app.kada.mobile.core

import java.util.UUID
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.*
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString

/** Codync HostCallLink transcript ordering, bound to the original Kada paired call and provider tool IDs. */
class KadaCallLink(private val scope: CoroutineScope, private val client: PortalClient, val taskId: String,
    private val load: (String) -> String?, private val save: (String, String) -> Unit,private val target:VoiceCallTarget?=null,private val pairingId:String?=null) : CallLink {
    var id = UUID.randomUUID().toString(); private set
    var expiresAt = 0L; private set
    var initialCursor: Long? = null; private set
    private var prepared: JsonObject? = null
    private var startCommand:VoiceCallStartCommand?=null
    private var startConfirmed=false
    private var journalReady = false
    private val order = Mutex()
    private val transcript = CallTranscript { flush() }
    private val waiting = mutableListOf<CallLine>()
    private val spoken = mutableListOf<CallLine>()
    private val pending = linkedMapOf<String, JsonObject>()
    private var hearing = false
    private var displayOpen = false
    private val displayed = MutableStateFlow<List<CallLine>>(emptyList())
    val lines = displayed.asStateFlow()
    private val issue = MutableStateFlow<String?>(null)
    val problem = issue.asStateFlow()
    private val prefix get()=target?.prefix?:"/remote/api/voice-calls/$taskId"
    private fun path(action: String) = "$prefix/$id/$action"
    private suspend fun originalSession():JsonObject{val session=client.session();require(target==null||pairingId!=null&&session.text("pairingId")==pairingId&&session.text("accountId")==client.host.accountId&&session.text("deviceId")==client.host.deviceId){"原通话电脑或配对身份已变化。"};return session}
    private fun startBody()=startCommand?.body?:buildJsonObject{}
    private suspend fun session():JsonObject{
        val original=originalSession();startCommand?.let{require(it.belongs(client.host,original))};journal()
        return client.request(path("start"),"POST",startBody()).jsonObject.also{value->val returned=value["target"] as? JsonObject;if(target!=null)require(returned!=null&&target.matchesWire(returned)){"原通话响应的目标不匹配，未开启麦克风。"};startConfirmed=true}
    }
    suspend fun prepare(): JsonObject = order.withLock {
        require(target==null||target.id==taskId&&pairingId!=null){"原通话目标或配对不完整。"};val actor=originalSession()
        val marker=load("start")?.takeIf{it.isNotEmpty()};if(marker!=null){val command=WireJson.decodeFromString<VoiceCallStartCommand>(marker);require(command.belongs(client.host,actor)&&target!=null&&target.sameScope(command.target)){"原未决通话属于另一个目标或配对，保留记录。"};id=command.callId;startCommand=command}
        val current = client.request("$prefix/current").jsonObject
        require(current["busy"]?.jsonPrimitive?.booleanOrNull != true) { "原助手正在另一设备通话，请先结束原通话。" }
        (current["current"] as? JsonObject)?.text("id")?.let { own->require(startCommand==null||own==id){"宿主当前通话与原未决请求不同，保留两者。"};id=own }
        load(id)?.let { raw ->
            val journal = WireJson.parseToJsonElement(raw).jsonObject
            require(journal["version"]?.jsonPrimitive?.intOrNull == 1 && journal.text("id") == id) { "原通话待续记录不可用，请保留它并从原会话处理。" }
            (journal["start"] as? JsonObject)?.let{raw->val command=WireJson.decodeFromJsonElement(VoiceCallStartCommand.serializer(),raw);require(command.callId==id&&command.belongs(client.host,actor)&&target!=null&&target.sameScope(command.target)){"原通话日志目标不匹配，停止新起呼。"};startCommand=command}
            waiting += (journal["waiting"] as? JsonArray).orEmpty().map { WireJson.decodeFromJsonElement(CallLine.serializer(), it) }
            spoken += (journal["spoken"] as? JsonArray).orEmpty().map { WireJson.decodeFromJsonElement(CallLine.serializer(), it) }
            for ((key, value) in (journal["pending"] as? JsonObject).orEmpty()) pending[key] = value.jsonObject
        }
        journalReady = true
        if(target!=null&&startCommand==null)startCommand=VoiceCallStartCommand(client.host.computer.id,client.host.accountId,client.host.deviceId,pairingId!!,id,target,target.startBody())
        startCommand?.let{save("start",WireJson.encodeToString(it))};journal()
        val value = session()
        expiresAt = value.getValue("expiresAt").jsonPrimitive.long
        initialCursor = (value["cursor"] as? JsonPrimitive)?.longOrNull
        prepared = value
        journal()
        value
    }
    override suspend fun start(provider: VoiceProvider, model: String, voice: String, googleSearch: Boolean): CallSession = order.withLock {
        val value = prepared?.also { prepared = null } ?: session()
        require(value.text("provider") == provider.id && value.text("model") == model && value.text("voice") == voice) { "原电脑的语音配置已变化，请结束后重新选择通话。" }
        expiresAt = value.getValue("expiresAt").jsonPrimitive.long
        CallSession.decode(value)
    }
    override suspend fun tool(name: String, arguments: JsonObject, id: String): JsonElement {
        withTimeoutOrNull(2_000) { while (hearing) delay(100) }
        return order.withLock {
            try {
                val original = pending[id]
                require(original == null || original.text("name") == name && original["arguments"] == arguments) { "原语音工具请求内容已变化。" }
                val body = original ?: run {
                    queueFresh(true); sendWaiting()
                    buildJsonObject { put("id", id); put("name", name); put("arguments", arguments); put("lines", JsonArray(emptyList()))
                        if (name == "send_to_bot") put("lineIds", JsonArray(spoken.map { JsonPrimitive(requireNotNull(it.id)) }))
                    }.also { if (name == "send_to_bot") spoken.clear(); pending[id] = it; journal() }
                }
                journal()
                val result = client.request(path("tools"), "POST", body)
                pending.remove(id); journal(); result
            } catch (cancelled: CancellationException) { throw cancelled }
            catch (_: Exception) {
                issue.value = "原语音请求结果尚未确认，已保留原请求；请查看原助手会话。"
                buildJsonObject { put("error", issue.value) }
            }
        }
    }
    override fun add(from: String, piece: String) {
        if (piece.isEmpty()) return
        if (from == "user") hearing = false
        transcript.add(from, piece)
        val last = displayed.value.lastOrNull()
        displayed.value = if (displayOpen && last?.from == from) displayed.value.dropLast(1) + last.copy(text = last.text + piece)
            else (displayed.value + CallLine(from, piece, System.currentTimeMillis(), UUID.randomUUID().toString())).takeLast(200)
        displayOpen = true
    }
    override fun transcribing(on: Boolean) { hearing = on }
    override fun endTurn() { displayOpen = false; transcript.endTurn() }
    override fun reply(text: String) = "[原助手的实际回复] " + SpokenText.from(text)
    suspend fun state(after: Long?): JsonObject = client.request(path("state") + (after?.let { "?after=$it" } ?: "")).jsonObject
    private fun encode(lines: List<CallLine>) = JsonArray(lines.map { WireJson.encodeToJsonElement(CallLine.serializer(), it) })
    private fun journal() { check(journalReady) { "原通话待续记录尚未载入，未覆盖原记录。" }; save(id, buildJsonObject { put("version", 1); put("id", id); put("waiting", encode(waiting)); put("spoken", encode(spoken)); put("pending", JsonObject(pending));startCommand?.let{put("start",WireJson.encodeToJsonElement(VoiceCallStartCommand.serializer(),it))} }.toString()) }
    private fun queueFresh(withOpen: Boolean) { check(journalReady); val fresh = transcript.drain(withOpen); waiting += fresh; spoken += fresh.filter { it.from == "user" }; journal() }
    private suspend fun sendWaiting() {
        while (waiting.isNotEmpty()) {
            val batch = waiting.take(40)
            client.request(path("lines"), "POST", buildJsonObject { put("lines", encode(batch)) })
            repeat(batch.size) { waiting.removeAt(0) }; journal()
        }
    }
    private fun flush() { scope.launch { order.withLock {
        queueFresh(false)
        try { sendWaiting() }
        catch (cancelled: CancellationException) { throw cancelled }
        catch (_: Exception) { issue.value = "部分通话文字尚未同步，原记录保留在本机。" }
    } } }
    suspend fun end() = order.withLock {
        if(!journalReady){client.close();return@withLock}
        try {
            queueFresh(true)
            for (body in pending.values) waiting += (body["lines"] as? JsonArray).orEmpty().map { WireJson.decodeFromJsonElement(CallLine.serializer(), it) }
            val all = waiting.distinctBy { it.id }; waiting.clear(); waiting += all; journal(); sendWaiting()
        }
        catch (cancelled: CancellationException) { throw cancelled }
        catch (_: Exception) { issue.value = "未同步文字和未知派活仍保留在本机；结束通话不代表原工作已完成。" }
        try { if(startConfirmed){client.request(path("end"), "POST", buildJsonObject { put("lines", JsonArray(emptyList())) });if(pending.isEmpty()&&waiting.isEmpty()&&spoken.isEmpty())save("start","")} }
        finally { prepared = null; client.close() }
    }
}
