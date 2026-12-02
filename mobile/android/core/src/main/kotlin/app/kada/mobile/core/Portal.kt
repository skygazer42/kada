package app.kada.mobile.core

import java.net.URI
import java.net.URLDecoder
import java.security.MessageDigest
import java.util.Base64
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

@Serializable data class PortalHost(val computer: Computer, val origin: String, val token: String, val accountId: String, val deviceId: String)
data class PortalBytes(val body: ByteArray, val headers: Map<String,String>, val status: Int)
class PortalHttpError(val status: Int, message: String) : IllegalStateException(message)

/** Original Codync host selection/discovery, with the Kada paired portal as the application protocol. */
class PortalClient(val host: PortalHost, private val identity: DeviceIdentity, val relayFirst: Boolean = false) : AutoCloseable {
    private val http = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).build()
    private var relay: PortalRelay? = null
    suspend fun request(path: String, method: String = "GET", value: JsonObject? = null): JsonElement {
        val bytes = bytes(path, method, value?.toString()?.toByteArray())
        val result = Json.parseToJsonElement(bytes.body.decodeToString())
        if(bytes.status !in 200..299) throw PortalHttpError(bytes.status, (result as? JsonObject)?.get("error")?.jsonPrimitive?.contentOrNull ?: "Request refused (${bytes.status})")
        return result
    }
    suspend fun bytes(path: String, method: String = "GET", body: ByteArray? = null, contentType: String = "application/json", name: String? = null): PortalBytes = withContext(Dispatchers.IO) {
        require(path.startsWith("/remote/api/") && !path.startsWith("//") && !path.contains('#')) { "Invalid portal path" }
        if (relayFirst) {
            val active = relay ?: PortalRelay(host, identity).also { relay = it }
            return@withContext active.request(path, method, body, contentType, name)
        }
        val request = Request.Builder().url(host.origin + path).header("Authorization", "Bearer ${host.token}").header("Origin", host.origin)
        if(name != null && body != null) request.header("X-Kada-SHA256", MessageDigest.getInstance("SHA-256").digest(body).joinToString("") { "%02x".format(it) })
        if(name != null) request.header("X-Kada-Filename", java.net.URLEncoder.encode(name, "UTF-8").replace("+", "%20"))
        request.method(method, if(method == "GET") null else (body ?: ByteArray(0)).toRequestBody(contentType.toMediaType()))
        http.newCall(request.build()).execute().use { response ->
            val stream = requireNotNull(response.body).byteStream(); val out = java.io.ByteArrayOutputStream(); val block = ByteArray(65536)
            while(true) { val count = stream.read(block); if(count < 0) break; require(out.size() + count <= 28 * 1024 * 1024) { "Response is too large" }; out.write(block, 0, count) }
            PortalBytes(out.toByteArray(), response.headers.toMultimap().mapValues { it.value.first() }, response.code)
        }
    }
    suspend fun session() = request("/remote/api/session").jsonObject
    suspend fun conversations() = request("/remote/api/conversations").jsonArray
    suspend fun history(conversation: String, after: Long? = null) = request(route(conversation) + (after?.let { "?after=$it" } ?: "")).jsonObject
    suspend fun send(conversation: String, text: String, requestId: String, attachments: List<String> = emptyList(),pasted:List<String> = emptyList()) = request(route(conversation) + "/messages", "POST", buildJsonObject { put("messageId", requestId); put("text", text); put("attachmentIds", JsonArray(attachments.map(::JsonPrimitive)));if(pasted.isNotEmpty())put("pasted",JsonArray(pasted.map{JsonPrimitive(it)})) })
    suspend fun confirm(conversation: String, revision: Long, digest: String) = request(route(conversation) + "/confirm", "POST", buildJsonObject { put("revision", revision); put("digest", digest) })
    suspend fun answer(conversation: String, question: String, text: String, requestId: String) = request(route(conversation) + "/question-answers", "POST", buildJsonObject { put("questionId", question); put("requestId", requestId); put("answer", text) })
    suspend fun answerChild(conversation: String, child: Long, question: String, text: String, requestId: String) = request(route(conversation) + "/child-answers", "POST", buildJsonObject { put("childId", child); put("questionId", question); put("requestId", requestId); put("answer", text) })
    suspend fun control(conversation: String, action: String, version: String) = request(route(conversation) + "/control", "POST", buildJsonObject { put("action", action); put("version", version) })
    suspend fun upload(conversation: String, name: String, type: String, bytes: ByteArray): String {
        require(bytes.size <= 5 * 1024 * 1024)
        val reply = this.bytes(route(conversation) + "/uploads", "POST", bytes, type, name)
        require(reply.status in 200..299) { "Upload refused" }; return Json.parseToJsonElement(reply.body.decodeToString()).jsonObject.getValue("id").jsonPrimitive.content
    }
    suspend fun download(artifact: JsonObject): ByteArray {
        val path = artifact.getValue("href").jsonPrimitive.content; val reply = bytes(path)
        require(reply.status == 200) { "Download unavailable" }
        val hash = MessageDigest.getInstance("SHA-256").digest(reply.body).joinToString("") { "%02x".format(it) }
        require(hash == artifact.getValue("sha256").jsonPrimitive.content && reply.headers.entries.firstOrNull { it.key.equals("X-Kada-SHA256", true) }?.value == hash) { "The original file digest changed" }
        return reply.body
    }
    override fun close() { relay?.close(); relay = null; http.dispatcher.cancelAll(); http.connectionPool.evictAll() }
    fun fork() = PortalClient(host, identity, relayFirst)
    companion object {
        fun route(conversation: String): String { require(Regex("(?:assistant:)?[A-Za-z0-9_-]{1,100}").matches(conversation)); return if(conversation.startsWith("assistant:")) "/remote/api/assistant-threads/" + conversation.substringAfter(':') else "/remote/api/conversations/$conversation" }
        suspend fun pair(text: String, identity: DeviceIdentity): PortalHost = withContext(Dispatchers.IO) {
            val url = URI(text.trim()); require(url.scheme == "kada" && url.host == "pair") { "Use a Kada native pairing link" }
            val fields = linkedMapOf<String,String>(); url.rawQuery.split('&').forEach { part -> val name = URLDecoder.decode(part.substringBefore('='), "UTF-8"); require(!fields.containsKey(name)); fields[name] = URLDecoder.decode(part.substringAfter('=', ""), "UTF-8") }
            require(fields["v"] == "1"); val origin = requireNotNull(fields["origin"]); val uri = URI(origin)
            require(uri.scheme == "https" && uri.rawUserInfo == null && uri.rawPath.orEmpty() in listOf("", "/") && uri.rawQuery == null && uri.rawFragment == null && uri.host != null) { "Use the host's HTTPS portal" }
            val computer = Computer(requireNotNull(fields["id"]), fields["name"] ?: "Computer", requireNotNull(fields["sk"]), fields["bk"], listOf(origin), fields["relay"]); computer.validate()
            val offer = requireNotNull(fields["offer"]); val code = requireNotNull(fields["code"])
            val signed = JsonArray(listOf("kada/mobile-pair/v1", offer, code, identity.publicKey).map(::JsonPrimitive)).toString().toByteArray()
            val body = buildJsonObject { put("offer", offer); put("code", code); put("deviceKey", identity.publicKey); put("signature", identity.sign(signed).base64Url()) }
            val request = Request.Builder().url(origin + "/native/pair").post(body.toString().toRequestBody("application/json".toMediaType())).build()
            OkHttpClient.Builder().followRedirects(false).build().newCall(request).execute().use { response ->
                require(response.isSuccessful) { "Pairing refused or expired" }; val result = Json.parseToJsonElement(requireNotNull(response.body).string()).jsonObject
                require(result.getValue("id").jsonPrimitive.content == computer.id && result.getValue("signKey").jsonPrimitive.content == computer.signKey) { "The selected computer identity changed" }
                PortalHost(computer, origin, result.getValue("token").jsonPrimitive.content, result.getValue("accountId").jsonPrimitive.content, result.getValue("deviceId").jsonPrimitive.content)
            }
        }
    }
}
