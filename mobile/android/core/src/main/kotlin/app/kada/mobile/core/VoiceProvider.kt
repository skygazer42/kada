// Extracted Codync native provider contracts and PCM conversions; original source retained.
package app.kada.mobile.core
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.log10
import kotlinx.serialization.Serializable
enum class VoiceProvider(val id: String, val title: String, val keyPage: String, val keyPrompt: String,
    /** Used until the user picks one, and until the computer has said what's newest (`VoiceDefaults`). */
    val model: String, val transcribeModel: String, val speechModel: String,
    /** Longest stretch of a reply turned into audio at once: each clip has to fit one channel message (1 MiB). */
    val speechChunk: Int, val voices: List<String>) {
    OpenAI("openai", "OpenAI", "https://platform.openai.com/api-keys", "sk-…", "gpt-realtime-2.1", "gpt-transcribe",
        "gpt-4o-mini-tts", 600, listOf("marin", "cedar", "alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse")),
    Gemini("gemini", "Gemini", "https://aistudio.google.com/apikey", "AIza…", "gemini-3.8-live", "gemini-3.8-flash",
        "gemini-3.8-flash-tts", 150, listOf("Kore", "Puck", "Charon", "Fenrir", "Aoede", "Leda", "Orus", "Zephyr"));

    val defaults: VoiceDefaults get() = VoiceDefaults(model, transcribeModel, speechModel)

    companion object { fun of(id: String?): VoiceProvider? = entries.firstOrNull { it.id == id } }
}

/** The provider's newest model for each voice mode, as the computer last found them. */
@Serializable data class VoiceDefaults(val realtime: String, val transcribe: String, val speech: String)

@Serializable data class VoiceStatus(val providers: List<ProviderStatus> = emptyList(), val googleSearch: Boolean = false) {
    /**
     * `provider` stays a string so a provider added by a newer computer doesn't break the list. [server]: the
     * OpenAI-compatible server the computer sends this engine's Speech mode to, `""` for the provider itself; null where
     * there is none to choose (Gemini, a cloud computer, an older host).
     */
    @Serializable data class ProviderStatus(val provider: String, val configured: Boolean = false, val defaults: VoiceDefaults? = null,
        val server: String? = null)
    fun configured(provider: VoiceProvider): Boolean = providers.any { it.provider == provider.id && it.configured }

    companion object {
        /** What the Server row reads: the saved address, or OpenAI's own (only the OpenAI engine has the row). */
        fun serverLabel(saved: String): String = saved.ifEmpty { "api.openai.com" }
    }
}

/** The models the computer's key can use, per voice mode. */
@Serializable data class VoiceModels(val models: List<String> = emptyList(), val transcribe: List<String> = emptyList(),
    val speech: List<String> = emptyList(), val defaults: VoiceDefaults? = null)


/** Microphone audio: 16 kHz mono PCM16, little-endian. */
object Pcm {
    const val RATE = 16_000

    /** Loudness, 0…1: -50 dB (a quiet room) … 0 dB. */
    fun level(samples: ShortArray, count: Int): Float {
        if (count <= 0) return 0f
        var power = 0.0
        for (i in 0 until count) { val sample = samples[i] / 32_768.0; power += sample * sample }
        val db = 10 * log10(maxOf(power / count, 1e-10))
        return ((db + 50) / 50).toFloat().coerceIn(0f, 1f)
    }

    fun bytes(samples: ShortArray, count: Int): ByteArray = ByteBuffer.allocate(count * 2).order(ByteOrder.LITTLE_ENDIAN)
        .apply { asShortBuffer().put(samples, 0, count) }.array()

    /** PCM wrapped in a WAV header. */
    fun wav(pcm: ByteArray, rate: Int = RATE): ByteArray = ByteBuffer.allocate(44 + pcm.size).order(ByteOrder.LITTLE_ENDIAN).apply {
        put("RIFF".toByteArray()); putInt(36 + pcm.size); put("WAVEfmt ".toByteArray()); putInt(16)
        putShort(1); putShort(1); putInt(rate); putInt(rate * 2); putShort(2); putShort(16)
        put("data".toByteArray()); putInt(pcm.size); put(pcm)
    }.array()
}

