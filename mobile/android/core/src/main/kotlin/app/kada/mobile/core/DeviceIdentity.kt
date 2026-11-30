// Ported from Codync@9dae3e2bec9b91a4a42f85a943eb3983f95d0503 (Apache-2.0); original: third_party/Codync/MOBILE-SOURCES.json.
package app.kada.mobile.core

/** Storage owns the private seeds; the channel never serializes or logs them. */
class DeviceIdentity(signingSeed: ByteArray, pushSeed: ByteArray) {
    private val signingSeed = signingSeed.copyOf()
    private val pushSeed = pushSeed.copyOf()
    init {
        require(signingSeed.size == 32 && pushSeed.size == 32)
    }
    val publicKey: String get() = RelayCrypto.signingPublic(signingSeed).base64Url()
    val pushKey: String get() = RelayCrypto.agreementPublic(pushSeed).base64Url()
    internal val deviceKey: ByteArray get() = RelayCrypto.signingPublic(signingSeed)
    internal fun sign(input: ByteArray): ByteArray = RelayCrypto.sign(signingSeed, input)
    fun openPush(sealed: String, computerId: String): ByteArray = RelayCrypto.openPush(sealed, computerId, pushSeed)
}

