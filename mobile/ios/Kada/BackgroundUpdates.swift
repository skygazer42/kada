import BackgroundTasks
import KadaKit
import UserNotifications
import Foundation

enum BackgroundUpdates {
    static func register() { BGTaskScheduler.shared.register(forTaskWithIdentifier: "app.kada.mobile.refresh", using: nil) { task in
        let work = Task { await refresh(); task.setTaskCompleted(success: !Task.isCancelled); schedule() }
        task.expirationHandler = { work.cancel() }
    } }
    static func schedule() { let request = BGAppRefreshTaskRequest(identifier: "app.kada.mobile.refresh"); request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60); try? BGTaskScheduler.shared.submit(request) }
    static func refresh() async {
        guard let hosts = try? DeviceStore().hosts(), let identity = try? DeviceIdentity.load() else { return }
        for host in hosts {
            guard !Task.isCancelled else { return }; let client = PortalClient(host: host, identity: identity)
            do { for row in try await client.conversations() {
                guard let id = row["conversationId"] as? String, let task = row["task"] as? [String: Any], let status = task["status"] as? String, ["completed", "answered", "waiting_user", "awaiting_confirmation", "failed"].contains(status) else { continue }
                let key = "kada.notice.\(host.id).\(id)", cursor = "\(row["updatedAt"] ?? ""):\(status)"
                if UserDefaults.standard.string(forKey: key) == cursor { continue }
                let content = UNMutableNotificationContent(); content.title = "Kada 有新进展"; content.body = "打开原会话查看结果或待处理事项。"; content.sound = .default; content.userInfo = ["computer": host.id, "conversation": id]
                try await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: key, content: content, trigger: nil)); UserDefaults.standard.set(cursor, forKey: key)
            } } catch { /* Retain the original cursor while this computer is offline. */ }
            await client.close()
        }
    }
}
