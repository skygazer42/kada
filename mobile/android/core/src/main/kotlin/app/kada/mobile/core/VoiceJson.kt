package app.kada.mobile.core

import kotlinx.serialization.json.*

// Codync wire JSON helpers used by its retained native audio modules; no donor message runtime.
internal val WireJson = Json { ignoreUnknownKeys = true; encodeDefaults = true }
internal fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.contentOrNull
// Extracted from Codync CallQuality.kt; the host currently keeps Google search disabled.
enum class CallSearchUse { Enabled, Answered }
