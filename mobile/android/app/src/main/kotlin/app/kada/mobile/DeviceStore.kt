package app.kada.mobile

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import app.kada.mobile.core.DeviceIdentity
import app.kada.mobile.core.PortalHost
import java.security.KeyStore
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.Json

/** Codync device-identity ownership: private seeds and pairing tokens stay in this install's secure store. */
class DeviceStore(context: Context) {
    private val preferences = context.getSharedPreferences("kada-private", Context.MODE_PRIVATE)
    private val key: SecretKey by lazy {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey("kada-device-store", null) as? SecretKey) ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder("kada-device-store", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }
    private fun read(name: String): ByteArray? {
        val value = preferences.getString(name, null) ?: return null; val bytes = Base64.getDecoder().decode(value)
        return Cipher.getInstance("AES/GCM/NoPadding").run { init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, bytes.copyOfRange(0, 12))); updateAAD(name.toByteArray()); doFinal(bytes.copyOfRange(12, bytes.size)) }
    }
    private fun write(name: String, bytes: ByteArray) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key); updateAAD(name.toByteArray()) }
        require(preferences.edit().putString(name, Base64.getEncoder().encodeToString(cipher.iv + cipher.doFinal(bytes))).commit()) { "Could not save this device's configuration" }
    }
    fun identity(): DeviceIdentity {
        fun seed(name: String): ByteArray = read(name) ?: ByteArray(32).also { SecureRandom().nextBytes(it); write(name, it) }
        return DeviceIdentity(seed("device-signing"), seed("device-push"))
    }
    fun hosts(): List<PortalHost> = read("hosts")?.let { Json.decodeFromString(it.decodeToString()) } ?: emptyList()
    fun save(host: PortalHost) { write("hosts", Json.encodeToString(hosts().filter { it.computer.id != host.computer.id } + host).toByteArray()) }
    fun remove(id: String) { VoiceCallService.endHost(id); write("hosts", Json.encodeToString(hosts().filter { it.computer.id != id }).toByteArray()) }
    fun draft(key: String): String = read("draft:$key")?.decodeToString().orEmpty()
    fun draft(key: String, value: String) = write("draft:$key", value.toByteArray())
    fun sendId(key: String, text: String): String {
        val previous = read("send:$key")?.decodeToString()?.split('\n', limit = 2)
        if(previous?.getOrNull(1) == text) return previous[0]
        return java.util.UUID.randomUUID().toString().also { write("send:$key", "$it\n$text".toByteArray()) }
    }
    fun finishSendId(key:String,requestId:String){val saved=read("send:$key")?.decodeToString()?.split('\n',limit=2);if(saved?.firstOrNull()==requestId)write("send:$key",ByteArray(0))}
    fun notifications() = preferences.getBoolean("notifications", false)
    fun notifications(enabled: Boolean) { preferences.edit().putBoolean("notifications", enabled).apply() }
    fun lastNotice(id: String) = preferences.getString("notice:$id", null)
    fun lastNotice(id: String, value: String) { preferences.edit().putString("notice:$id", value).apply() }
}
