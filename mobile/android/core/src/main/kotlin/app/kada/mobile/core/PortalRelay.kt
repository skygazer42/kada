package app.kada.mobile.core

import java.security.MessageDigest
import java.util.Base64
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.*
import okhttp3.*
import okhttp3.HttpUrl.Companion.toHttpUrl

/** Codync signed socket/Handshake/Frames retained; decrypted RPC addresses Kada's original portal only. */
internal class PortalRelay(private val host: PortalHost, private val identity: DeviceIdentity) : AutoCloseable {
    private val ready = CompletableDeferred<Unit>(); private val ids = AtomicLong(); private val calls = ConcurrentHashMap<Long,CompletableDeferred<JsonObject>>(); private val writer = Mutex()
    private val handshake = Handshake(host.computer, identity); private var sealer: FrameSealer? = null; private var opener: FrameOpener? = null
    private val socket: WebSocket
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    init {
        val origin = requireNotNull(host.computer.cloud) { "This computer has no configured relay" }; val url = origin.toHttpUrl()
        val path = "/v1/relay/device/${host.computer.id}?v=1"; val timestamp = System.currentTimeMillis(); val nonce = RelayCrypto.randomBytes(16).base64Url()
        val emptyHash = MessageDigest.getInstance("SHA-256").digest(ByteArray(0)).base64Url(); val canonical = listOf("codync-sig-v1", "GET", url.host.lowercase() + if(url.port == 443) "" else ":${url.port}", path, timestamp.toString(), nonce, emptyHash).joinToString("\n")
        val signature = "v=1,kid=${identity.publicKey},ts=$timestamp,nonce=$nonce,sig=${identity.sign(canonical.toByteArray()).base64Url()}"
        val request = Request.Builder().url(origin + path).header("Codync-Sig", signature).build()
        socket = OkHttpClient.Builder().pingInterval(30, java.util.concurrent.TimeUnit.SECONDS).build().newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) { scope.launch { while(true) { delay(30000); if(!webSocket.send("{\"t\":\"ping\"}")) return@launch } } }
            override fun onMessage(webSocket: WebSocket, text: String) { try {
                require(text.length <= 1024 * 1024); val message = Json.parseToJsonElement(text).jsonObject
                when(message["t"]?.jsonPrimitive?.content) {
                    "presence" -> if(message["online"]?.jsonPrimitive?.booleanOrNull == true) webSocket.send(handshake.hello(false).toString()) else fail(IllegalStateException("Computer offline"))
                    "welcome" -> { val keys = handshake.finish(message.getValue("ek").jsonPrimitive.content.decodeBase64Url(32), message.getValue("sig").jsonPrimitive.content.decodeBase64Url(64)); sealer = FrameSealer(keys.d2h); opener = FrameOpener(keys.h2d, 40 * 1024 * 1024); ready.complete(Unit) }
                    "f" -> { val plain = requireNotNull(opener).open(Frame(message.getValue("c").jsonPrimitive.long, message.getValue("d").jsonPrimitive.content.decodeBase64Url())); if(plain != null) { val reply = Json.parseToJsonElement(plain.decodeToString()).jsonObject; calls.remove(reply.getValue("id").jsonPrimitive.long)?.complete(reply) } }
                    "reject" -> fail(SecurityException("Computer authorization withdrawn"))
                }
            } catch(error: Throwable) { fail(error); webSocket.close(4002, "protocol error") } }
            override fun onFailure(webSocket: WebSocket, error: Throwable, response: Response?) = fail(error)
            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = fail(IllegalStateException("Relay disconnected"))
        })
    }
    private fun fail(error: Throwable) { ready.completeExceptionally(error); calls.values.forEach { it.completeExceptionally(error) }; calls.clear() }
    suspend fun request(path: String, method: String, body: ByteArray?, type: String, name: String?): PortalBytes {
        withTimeout(20000) { ready.await() }; val id = ids.incrementAndGet(); val response = CompletableDeferred<JsonObject>(); calls[id] = response
        val message = buildJsonObject { put("t", "req"); put("id", id); put("method", "portal"); put("params", buildJsonObject { put("path", path); put("method", method); put("token", host.token); if(body != null) put("body", Base64.getEncoder().encodeToString(body)); put("headers", buildJsonObject { put("Content-Type", type); if(name != null) { put("X-Kada-Filename", java.net.URLEncoder.encode(name, "UTF-8").replace("+", "%20")); if(body != null) put("X-Kada-SHA256", MessageDigest.getInstance("SHA-256").digest(body).joinToString("") { "%02x".format(it) }) } }) }) }
        writer.withLock { requireNotNull(sealer).seal(message.toString().toByteArray()).forEach { frame -> require(socket.send(buildJsonObject { put("t", "f"); put("c", frame.counter); put("d", frame.data.base64Url()) }.toString())) { "Relay disconnected" } } }
        try { val reply = withTimeout(65000) { response.await() }; reply["error"]?.jsonObject?.let { throw IllegalStateException(it["message"]?.jsonPrimitive?.content ?: "Portal refused") }; val value = reply.getValue("result").jsonObject
            return PortalBytes(Base64.getDecoder().decode(value.getValue("body").jsonPrimitive.content), value["headers"]?.jsonObject?.mapValues { it.value.jsonPrimitive.content } ?: emptyMap(), value.getValue("status").jsonPrimitive.int)
        } finally { calls.remove(id) }
    }
    override fun close() { scope.cancel(); socket.close(1000, "closed"); fail(IllegalStateException("Relay closed")) }
}
