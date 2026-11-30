// Adapted Codync local CallActivity phase/mute/end lifecycle; original source retained, Apache-2.0.
import ActivityKit
import Foundation
import KadaKit

@MainActor final class CallActivity {
    private var activity: Activity<CallActivityAttributes>?
    private var updateTask: Task<Void, Never>?
    private var closed = false
    func start(controlId: String, name: String, since: Date) throws {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { throw VoiceError("系统未开启实时活动，可在 App 内操作通话。") }
        activity = try Activity.request(attributes: CallActivityAttributes(controlId: controlId, name: name, startedAt: since),
            content: .init(state: .init(phase: .connecting, muted: false), staleDate: nil), pushType: nil)
    }
    func update(_ phase: VoicePhase, muted: Bool) {
        guard !closed, let activity, activity.activityState != .dismissed else { return }
        let mapped: CallActivityAttributes.Phase
        switch phase { case .starting, .reconnecting: mapped = .connecting; case .listening: mapped = .listening; case .speaking: mapped = .speaking; case .interrupted: mapped = .paused; case .failed, .ended: mapped = .ended }
        let next = CallActivityAttributes.ContentState(phase: mapped, muted: muted)
        guard next != activity.content.state else { return }
        let previous = updateTask
        updateTask = Task { [weak self] in
            await previous?.value
            guard let self, !self.closed else { return }
            await activity.update(.init(state: next, staleDate: nil))
        }
    }
    func end() {
        guard !closed else { return }; closed = true
        guard let activity else { return }; self.activity = nil
        let previous = updateTask
        updateTask = Task {
            await previous?.value
            await activity.end(.init(state: .init(phase: .ended, muted: true), staleDate: nil), dismissalPolicy: .immediate)
        }
    }
}
