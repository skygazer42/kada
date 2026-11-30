// Adapted Codync CallControlIntents.swift; LiveActivityIntent runs in the existing app, not a new background agent.
import ActivityKit
import AppIntents
import Foundation
import KadaKit

private struct RetiredCall: LocalizedError { var errorDescription: String? { "原通话已结束或已变化，此控件未操作其他通话。" } }
@MainActor private func dismissRetired(_ id: String) async {
    for activity in Activity<CallActivityAttributes>.activities where activity.attributes.controlId == id {
        await activity.end(.init(state: .init(phase: .ended, muted: true), staleDate: nil), dismissalPolicy: .immediate)
    }
}
struct MuteCallIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "通话静音"
    static let isDiscoverable = false
    @MainActor static var run: ((String, Bool) -> Bool)?
    @Parameter(title: "原通话") var controlId: String
    @Parameter(title: "静音") var muted: Bool
    init() {}
    init(controlId: String, muted: Bool) { self.controlId = controlId; self.muted = muted }
    @MainActor func perform() async throws -> some IntentResult {
        guard Self.run?(controlId, muted) == true else { await dismissRetired(controlId); throw RetiredCall() }
        return .result()
    }
}
struct EndCallIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "结束通话"
    static let isDiscoverable = false
    @MainActor static var run: ((String) -> Bool)?
    @Parameter(title: "原通话") var controlId: String
    init() {}
    init(controlId: String) { self.controlId = controlId }
    @MainActor func perform() async throws -> some IntentResult {
        guard Self.run?(controlId) == true else { await dismissRetired(controlId); throw RetiredCall() }
        return .result()
    }
}
