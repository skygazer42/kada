package app.kada.mobile

import android.Manifest
import android.app.*
import android.content.*
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.*
import android.os.*
import app.kada.mobile.core.*
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*
import okhttp3.OkHttpClient

/** Codync VoiceBinding/HostCallLink lifecycle over the original paired Kada conversation. */
class NativeVoiceCall(context: Context, source: PortalClient, val taskId: String, private val scope: CoroutineScope,
    changed: (VoiceState) -> Unit, finished: () -> Unit,val target:VoiceCallTarget?=null,private val pairingId:String?=null) {
    private val application = context.applicationContext
    private var changed: ((VoiceState) -> Unit)? = changed
    private var finished: (() -> Unit)? = finished
    val startedAt = System.currentTimeMillis()
    val controlId = java.util.UUID.randomUUID().toString()
    val host = source.host
    private val client = source.fork()
    private val store = DeviceStore(context.applicationContext)
    private val journalKey = if(target==null)"voice:" + host.computer.id + ":" + taskId + ":" else target.journalPrefix(host,requireNotNull(pairingId))
    private val link = KadaCallLink(scope, client, taskId, { id -> store.draft(journalKey + id).takeIf { it.isNotEmpty() } }, { id, body -> store.draft(journalKey + id, body) },target,pairingId)
    val lines = link.lines
    val problem = link.problem
    private val mutable = MutableStateFlow(VoiceState())
    val state = mutable.asStateFlow()
    var live = true; private set
    private var ending = false
    private var engine: VoiceEngine? = null
    private var microphone: AndroidMic? = null
    val recordingSessionId: Int? get() = microphone?.recordingSessionId
    private var starting: Job? = null
    private var polling: Job? = null
    private var observing: Job? = null
    private var expiry: Job? = null
    fun start() {
        starting = scope.launch {
            try {
                val session = link.prepare()
                if (ending) return@launch
                val model = session.getValue("model").jsonPrimitive.content
                val voice = session.getValue("voice").jsonPrimitive.content
                val http = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).build()
                val current: VoiceEngine = when (session.getValue("provider").jsonPrimitive.content) {
                    "openai" -> OpenAIRealtimeEngine(scope, VoiceSettings(), model, voice, session.getValue("transcribeModel").jsonPrimitive.content,
                        link, WebRtcPeer(application), { secret, offer -> OpenAIRealtimeEngine.answer(http, secret, offer) })
                    "gemini" -> { val mic = AndroidMic(application); microphone = mic
                        GeminiLiveEngine(scope, VoiceSettings(), model, voice, false, link, mic, AndroidPcmPlayer(), http) }
                    else -> error("原电脑未提供受支持的原生语音服务。")
                }
                engine = current
                observing = scope.launch { current.state.collect { value -> mutable.value = value; changed?.invoke(value)
                    if (value.phase in listOf(VoicePhase.Failed, VoicePhase.Ended)) end(value.error) } }
                expiry = scope.launch { delay((link.expiresAt - System.currentTimeMillis()).coerceAtLeast(1)); end("本次通话已达到原时长上限。") }
                polling = scope.launch {
                    var after = link.initialCursor; val seen = mutableSetOf<Long>(); var notice: String? = null
                    while (isActive && !ending) {
                        delay(1800)
                        val view = link.state(after); after = (view["cursor"] as? JsonPrimitive)?.longOrNull ?: after
                        for (item in (view["messages"] as? JsonArray).orEmpty()) {
                            val row = item.jsonObject; val id = row.getValue("sequence").jsonPrimitive.long
                            if (seen.add(id)) current.speak(row["text"]?.jsonPrimitive?.contentOrNull.orEmpty())
                        }
                        val next = view["notice"]?.jsonPrimitive?.contentOrNull
                        if (next != null && next != notice) current.announce(next)
                        notice = next
                    }
                }.also { job -> job.invokeOnCompletion { error -> if (error != null && error !is CancellationException && !ending) end("原电脑或会话权限不可用，麦克风已停止。") } }
            } catch (cancelled: CancellationException) { throw cancelled }
            catch (error: Exception) { end(error.message ?: "原生通话连接失败。") }
        }
    }
    fun mute() { engine?.mute(!state.value.muted) }
    fun interrupt() { engine?.interrupt() }
    fun focus(active: Boolean) { engine?.focus(active) }
    fun end(message: String? = null) {
        if (ending) return; ending = true
        starting?.cancel(); polling?.cancel(); expiry?.cancel(); observing?.cancel(); engine?.end()
        scope.launch(NonCancellable) {
            var issue = message ?: state.value.error
            try { engine?.awaitEnd(); link.end() }
            catch (_: Exception) { if (issue == null) issue = "通话音频已停止，原结束记录尚未确认；待续文字保留在本机。" }
            finally { client.close(); engine = null; microphone = null; live = false; mutable.value = state.value.copy(phase = VoicePhase.Ended, level = 0f, error = issue)
                val completion = finished; changed = null; finished = null; completion?.invoke() }
        }
    }
}

/** Adapted Codync foreground microphone/media lifecycle. Started by visible UI only; never sticky. */
class VoiceCallService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var call: NativeVoiceCall? = null
    private var ending = false
    private lateinit var manager: AudioManager
    private var focus: AudioFocusRequest? = null
    private var previousMode: Int? = null
    private var previousDevice: AudioDeviceInfo? = null
    private var selectedDevice: AudioDeviceInfo? = null
    private var previousSpeaker = false
    private var startedSco = false
    private var registered = false
    private val noisy = object : BroadcastReceiver() { override fun onReceive(context: Context?, intent: Intent?) { call?.focus(false) } }
    private val devices = object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(devices: Array<out AudioDeviceInfo>) { chooseRoute() }
        override fun onAudioDevicesRemoved(devices: Array<out AudioDeviceInfo>) {
            if (devices.any { it.id == selectedDevice?.id && it.type != AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }) call?.focus(false)
            chooseRoute()
        }
    }
    private val recording = object : AudioManager.AudioRecordingCallback() {
        override fun onRecordingConfigChanged(configs: MutableList<AudioRecordingConfiguration>?) {
            if (Build.VERSION.SDK_INT >= 29 && configs.orEmpty().any { it.clientAudioSessionId == call?.recordingSessionId && it.isClientSilenced }) call?.focus(false)
        }
    }
    override fun onCreate() {
        super.onCreate(); instance = this; manager = getSystemService(AudioManager::class.java)
        getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(CHANNEL, "Kada 实时通话", NotificationManager.IMPORTANCE_LOW))
    }
    override fun onBind(intent: Intent?): IBinder? = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == START) {
            val request = pending; pending = null
            if (request == null || call != null) { if (call == null) stopSelf(startId); return START_NOT_STICKY }
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { stopSelf(startId); return START_NOT_STICKY }
            try {
                val current = NativeVoiceCall(this, request.client, request.task, scope, { value ->
                    if (!ending) getSystemService(NotificationManager::class.java).notify(NOTIFICATION, notification(value))
                }, { cleanup(); scope.cancel(); stopSelf() },request.target,request.pairingId)
                call = current; mutableCurrent.value = current
                if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION, notification(current.state.value), ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE or ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
                else startForeground(NOTIFICATION, notification(current.state.value))
                val owned = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN).setAudioAttributes(callAudio).setOnAudioFocusChangeListener({ change ->
                    when (change) { AudioManager.AUDIOFOCUS_GAIN -> call?.focus(true); AudioManager.AUDIOFOCUS_LOSS -> end("其他应用接管音频，本次通话已停止。"); else -> call?.focus(false) }
                }, Handler(Looper.getMainLooper())).build()
                focus = owned; check(manager.requestAudioFocus(owned) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED)
                previousMode = manager.mode; previousSpeaker = manager.isSpeakerphoneOn
                if (Build.VERSION.SDK_INT >= 31) previousDevice = manager.communicationDevice
                manager.mode = AudioManager.MODE_IN_COMMUNICATION; chooseRoute()
                manager.registerAudioDeviceCallback(devices, Handler(Looper.getMainLooper()))
                if (Build.VERSION.SDK_INT >= 29) manager.registerAudioRecordingCallback(recording, Handler(Looper.getMainLooper()))
                if (Build.VERSION.SDK_INT >= 33) registerReceiver(noisy, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), Context.RECEIVER_NOT_EXPORTED)
                else registerReceiver(noisy, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
                registered = true; current.start()
            } catch (_: Exception) { end("无法使用通话音频，请查看麦克风权限和系统音频设置。") }
        } else if (intent?.getStringExtra(CONTROL) == call?.controlId) when (intent?.action) { END -> end(); MUTE -> call?.mute(); INTERRUPT -> call?.interrupt() }
        if (call == null) stopSelf(startId)
        return START_NOT_STICKY
    }
    @Suppress("DEPRECATION") private fun chooseRoute() {
        if (previousMode == null) return
        if (Build.VERSION.SDK_INT >= 31) {
            val available = manager.availableCommunicationDevices
            val bluetoothAllowed = checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED
            val headset = available.firstOrNull { bluetoothAllowed && it.type in listOf(AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET) }
                ?: available.firstOrNull { it.type in listOf(AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_USB_HEADSET) }
            val chosen = headset ?: available.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
            if (chosen != null && manager.setCommunicationDevice(chosen)) selectedDevice = chosen
        } else {
            val available = manager.getDevices(AudioManager.GET_DEVICES_INPUTS)
            val bluetooth = available.any { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO }
            if (!bluetooth && startedSco) { manager.stopBluetoothSco(); manager.isBluetoothScoOn = false; startedSco = false }
            if (bluetooth && !startedSco && manager.isBluetoothScoAvailableOffCall) { manager.startBluetoothSco(); manager.isBluetoothScoOn = true; startedSco = true }
            manager.isSpeakerphoneOn = !bluetooth && available.none { it.type in listOf(AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_USB_HEADSET) }
        }
    }
    private fun notification(state: VoiceState): Notification {
        val current = call
        val intent=Intent(this,MainActivity::class.java).putExtra("computer",current?.host?.computer?.id)
        val selected=current?.target
        if(selected==null)intent.putExtra("conversation",current?.taskId?.let{"assistant:$it"})else intent.putExtra("voiceTarget",selected.id).putExtra("voiceKind",selected.kind)
        val content = PendingIntent.getActivity(this, NOTIFICATION,intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        fun action(kind: String) = PendingIntent.getService(this, kind.hashCode(), Intent(this, VoiceCallService::class.java).setAction(kind)
            .setData(android.net.Uri.Builder().scheme("kada-call").authority(current?.controlId ?: "retired").appendPath(kind).build()).putExtra(CONTROL, current?.controlId), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, CHANNEL).setSmallIcon(android.R.drawable.ic_btn_speak_now).setContentTitle("与 " + (current?.host?.computer?.name ?: "原助手") + " 通话")
            .setContentText(voicePhaseText(state)).setContentIntent(content).setOngoing(true).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_CALL)
            .setVisibility(Notification.VISIBILITY_PRIVATE).setUsesChronometer(true).setWhen(current?.startedAt ?: System.currentTimeMillis())
            .addAction(Notification.Action.Builder(null, if (state.muted) "取消静音" else "静音", action(MUTE)).build())
            .addAction(Notification.Action.Builder(null, "结束", action(END)).build()).build()
    }
    private fun end(message: String? = null) { if (ending) return; ending = true; call?.end(message) ?: stopSelf() }
    @Suppress("DEPRECATION") private fun cleanup() {
        if (registered) { unregisterReceiver(noisy); manager.unregisterAudioDeviceCallback(devices); if (Build.VERSION.SDK_INT >= 29) manager.unregisterAudioRecordingCallback(recording); registered = false }
        focus?.let { manager.abandonAudioFocusRequest(it) }; focus = null
        if (previousMode != null && manager.mode == AudioManager.MODE_IN_COMMUNICATION) {
            if (Build.VERSION.SDK_INT >= 31) { if (manager.communicationDevice?.id == selectedDevice?.id) {
                val previous = previousDevice; if (previous != null && manager.availableCommunicationDevices.any { it.id == previous.id }) manager.setCommunicationDevice(previous) else manager.clearCommunicationDevice()
            } } else { if (startedSco) { manager.stopBluetoothSco(); manager.isBluetoothScoOn = false }; manager.isSpeakerphoneOn = previousSpeaker }
            manager.mode = requireNotNull(previousMode); previousMode = null
        }
    }
    override fun onTaskRemoved(rootIntent: Intent?) { end(); super.onTaskRemoved(rootIntent) }
    override fun onDestroy() { instance = null; if (call?.live == true) call?.end(); else { cleanup(); scope.cancel() }; stopForeground(STOP_FOREGROUND_REMOVE); super.onDestroy() }
    companion object {
        private data class Request(val client: PortalClient, val task: String,val target:VoiceCallTarget?=null,val pairingId:String?=null)
        private var pending: Request? = null
        private var instance: VoiceCallService? = null
        private val mutableCurrent = MutableStateFlow<NativeVoiceCall?>(null)
        val current = mutableCurrent.asStateFlow()
        private const val CHANNEL = "kada-voice"
        private const val NOTIFICATION = 4601
        private const val START = "app.kada.voice.START"
        private const val END = "app.kada.voice.END"
        private const val MUTE = "app.kada.voice.MUTE"
        private const val INTERRUPT = "app.kada.voice.INTERRUPT"
        private const val CONTROL = "app.kada.voice.CONTROL"
        fun start(context: Context, client: PortalClient, task: String,target:VoiceCallTarget?=null,pairingId:String?=null) {
            check(pending == null && mutableCurrent.value?.live != true) { "请先结束原通话。" }
            pending = Request(client, task,target,pairingId)
            try { context.startForegroundService(Intent(context, VoiceCallService::class.java).setAction(START)) }
            catch (error: Exception) { pending = null; throw error }
        }
        fun end(id: String? = null) { if (id == null || instance?.call?.controlId == id) instance?.end() }
        fun endHost(id: String) { if (pending?.client?.host?.computer?.id == id) pending = null; if (mutableCurrent.value?.host?.computer?.id == id) instance?.end() }
        fun dismiss() { if (mutableCurrent.value?.live != true) mutableCurrent.value = null }
    }
}

fun voicePhaseText(state: VoiceState): String = state.error ?: when (state.phase) {
    VoicePhase.Starting -> "正在连接语音服务"; VoicePhase.Listening -> "正在听"; VoicePhase.Speaking -> "正在说"
    VoicePhase.Reconnecting -> "正在重新连接"; VoicePhase.Interrupted -> "音频已暂停"; VoicePhase.Failed -> "连接失败"; VoicePhase.Ended -> "通话已结束"
}
