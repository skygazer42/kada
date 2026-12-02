import UIKit
import UserNotifications
import KadaKit
import Foundation

/** Codync ticket relay: APNs provider credentials stay on the relay; original pairing owns host subscription. */
enum NativePush {
    static func registerAll() async {
        let store = DeviceStore()
        guard let token = try? store.pushToken(), let hosts = try? store.hosts(), let identity = try? DeviceIdentity.load() else { return }
        for host in hosts {
            let client = PortalClient(host: host, identity: identity)
            do {
                #if DEBUG
                let environment = "sandbox"
                #else
                let environment = "production"
                #endif
                try await client.registerPush(token, environment: environment, bundleID: Bundle.main.bundleIdentifier ?? "app.kada.mobile")
            } catch { /* Keep the original device pairing while the relay is unavailable. */ }
            await client.close()
        }
    }
}
@MainActor final class NativeNotices: ObservableObject {
    static let shared = NativeNotices()
    @Published var target: [String: String]?
}
final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool { UNUserNotificationCenter.current().delegate = self; return true }
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        do { try DeviceStore().pushToken(deviceToken.map { String(format: "%02x", $0) }.joined()) } catch { return }
        Task { await NativePush.registerAll() }
    }
    func application(_ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable: Any], fetchCompletionHandler completion: @escaping (UIBackgroundFetchResult) -> Void) { Task { await BackgroundUpdates.refresh(); completion(.newData) } }
    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let info = response.notification.request.content.userInfo, data = info["data"] as? [String: Any] ?? info.reduce(into: [String: Any]()) { if let key = $1.key as? String { $0[key] = $1.value } }
        guard let computer = data["computerId"] as? String ?? data["computer"] as? String, let conversation = data["conversationId"] as? String ?? data["conversation"] as? String else { return }
        guard NativeWorkflowTarget.parse(conversation) != nil || conversation.range(of:"^(?:assistant:)?[A-Za-z0-9_-]{1,100}$",options:.regularExpression) != nil else{return}
        await MainActor.run { NativeNotices.shared.target = ["computer": computer, "conversation": conversation] }
    }
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions { [.banner, .sound, .badge] }
}
