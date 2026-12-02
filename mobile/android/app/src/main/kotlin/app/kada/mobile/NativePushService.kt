package app.kada.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.work.*
import app.kada.mobile.core.PortalClient
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.*
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** Codync opaque relay-ticket registration and generic native return-to-chat notification. */
class NativePushService : FirebaseMessagingService() {
    override fun onNewToken(token: String) { PushRegistration.schedule(this) }
    override fun onMessageReceived(message: RemoteMessage) {
        val store = DeviceStore(this); if(!store.notifications() || message.data["kind"] != "kada") return
        val computer = message.data["computerId"] ?: return; val conversation = message.data["conversationId"] ?: return
        if(store.hosts().none { it.computer.id == computer } || !(Regex("(?:assistant:)?[A-Za-z0-9_-]{1,100}").matches(conversation)||NativeWorkflowTarget.parse(conversation)!=null)) return
        val manager = getSystemService(NotificationManager::class.java); manager.createNotificationChannel(NotificationChannel("kada-work", "Kada 工作提醒", NotificationManager.IMPORTANCE_DEFAULT))
        val intent = Intent(this, MainActivity::class.java).putExtra("computer", computer).putExtra("conversation", conversation)
        val pending = PendingIntent.getActivity(this, (computer + conversation).hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        manager.notify((computer + conversation).hashCode(), Notification.Builder(this, "kada-work").setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("Kada 有新进展").setContentText("打开原会话查看结果或待处理事项。").setContentIntent(pending).setAutoCancel(true).build())
    }
}
class PushRegistration(context: Context, parameters: WorkerParameters) : CoroutineWorker(context, parameters) {
    override suspend fun doWork(): Result {
        val store = DeviceStore(applicationContext); if(!store.notifications() || FirebaseApp.getApps(applicationContext).isEmpty()) return Result.success()
        val token = suspendCancellableCoroutine<String> { next -> FirebaseMessaging.getInstance().token.addOnSuccessListener { if(next.isActive) next.resume(it) }.addOnFailureListener { if(next.isActive) next.resumeWithException(it) } }
        for(host in store.hosts()) { val portal = PortalClient(host, store.identity())
            try {
                val status = portal.request("/remote/api/native-push").jsonObject; val relay = status.getValue("relayOrigin").jsonPrimitive.content
                val uri = java.net.URI(relay); require(uri.scheme == "https" && uri.rawUserInfo == null && uri.rawQuery == null && uri.rawFragment == null)
                val body = buildJsonObject { put("provider", "fcm"); put("kind", "alert"); put("token", token); put("ctx", "local"); put("computerId", host.computer.id) }
                val ticket = withContext(Dispatchers.IO) { val request = Request.Builder().url(relay + "/register").post(body.toString().toRequestBody("application/json".toMediaType())).build(); OkHttpClient.Builder().followRedirects(false).build().newCall(request).execute().use { response -> require(response.isSuccessful) { "Native push registration refused" }; Json.parseToJsonElement(requireNotNull(response.body).string()).jsonObject.getValue("ticket").jsonPrimitive.content } }
                portal.request("/remote/api/native-push", "POST", buildJsonObject { put("ticket", ticket) })
            } catch(_: Exception) { /* Keep the original pairing while a host or its push relay is unavailable. */ }
            finally { portal.close() }
        }
        return Result.success()
    }
    companion object { fun schedule(context: Context) { WorkManager.getInstance(context).enqueueUniqueWork("kada-native-push", ExistingWorkPolicy.REPLACE, OneTimeWorkRequestBuilder<PushRegistration>().setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build()) } }
}
