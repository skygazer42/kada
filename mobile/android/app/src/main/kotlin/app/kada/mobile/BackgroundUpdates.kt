package app.kada.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import app.kada.mobile.core.PortalClient
import kotlinx.serialization.json.*

/** Codync's generic background-notification/content-return boundary, driven by original paired Kada state. */
class BackgroundUpdates(context: Context, parameters: WorkerParameters) : CoroutineWorker(context, parameters) {
    override suspend fun doWork(): Result {
        val store = DeviceStore(applicationContext); if(!store.notifications()) return Result.success()
        val manager = applicationContext.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("kada-work", "Kada 工作提醒", NotificationManager.IMPORTANCE_DEFAULT))
        for(host in store.hosts()) {
            val client = PortalClient(host, store.identity())
            try { for(raw in client.conversations()) { val row = raw.jsonObject; val id = row.getValue("conversationId").jsonPrimitive.content; val state = row["task"]?.takeUnless { it is JsonNull }?.jsonObject?.get("status")?.jsonPrimitive?.content ?: continue
                if(state !in setOf("completed", "answered", "waiting_user", "awaiting_confirmation", "failed")) continue
                val value = "${row["updatedAt"]}:$state"; if(store.lastNotice(host.computer.id + id) == value) continue
                val intent = Intent(applicationContext, MainActivity::class.java).putExtra("computer", host.computer.id).putExtra("conversation", id)
                val pending = PendingIntent.getActivity(applicationContext, (host.computer.id + id).hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
                manager.notify((host.computer.id + id).hashCode(), Notification.Builder(applicationContext, "kada-work").setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("Kada 有新进展").setContentText("打开原会话查看结果或待处理事项。").setContentIntent(pending).setAutoCancel(true).build())
                store.lastNotice(host.computer.id + id, value)
            } } catch(_: Exception) { /* Device offline: retain prior notification cursors. */ }
            try {
                val session=client.session()
                if(session["workflowRunners"]?.jsonPrimitive?.booleanOrNull==true)for(raw in client.request("/remote/api/workflow-alerts").jsonObject.getValue("items").jsonArray){
                    val row=raw.jsonObject;val id=row.getValue("conversationId").jsonPrimitive.content
                    val target=NativeWorkflowTarget.parse(id)?:continue
                    if(target.pairingId!=session["pairingId"]?.jsonPrimitive?.contentOrNull)continue
                    val cursor=row.getValue("sequence").jsonPrimitive.long.toString();val key=host.computer.id+id
                    if(store.lastNotice(key)==cursor)continue
                    val intent=Intent(applicationContext,MainActivity::class.java).putExtra("computer",host.computer.id).putExtra("conversation",id)
                    val pending=PendingIntent.getActivity(applicationContext,key.hashCode(),intent,PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
                    manager.notify(key.hashCode(),Notification.Builder(applicationContext,"kada-work").setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("Kada 流程有新进展").setContentText("打开原流程查看结果或待处理事项。").setContentIntent(pending).setAutoCancel(true).build())
                    store.lastNotice(key,cursor)
                }
            } catch(_: Exception){ /* Keep workflow cursors until the original paired host responds. */ } finally{client.close()}
        }
        return Result.success()
    }
}
