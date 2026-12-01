// Codync CallView/CallLink lifecycle adapted to original Kada paired conversations; Apache-2.0.
import AVFoundation
import ActivityKit
import Foundation
import KadaKit
import Observation
import UIKit

@MainActor @Observable final class NativeVoiceCall {
    let host: PortalHost
    let taskId: String
    let target: VoiceCallTarget?
    let link: CallLink
    let startedAt = Date.now
    let controlId = UUID().uuidString.lowercased()
    private(set) var engine: (any VoiceEngine)?
    private(set) var live = true
    private(set) var ending = false
    private(set) var issue: String?
    private(set) var lockScreenNotice: String?
    private var requestedMute = false
    private let lockScreen = CallActivity()
    private var initialPhase: VoicePhase = .starting
    @ObservationIgnored private var starting: Task<Void, Never>?
    @ObservationIgnored private var polling: Task<Void, Never>?
    @ObservationIgnored private var expiry: Task<Void, Never>?
    @ObservationIgnored private var cleanup: Task<Void, Never>?
    @ObservationIgnored private var background = UIBackgroundTaskIdentifier.invalid
    var phase: VoicePhase { live && !ending ? engine?.phase ?? initialPhase : .ended }
    var muted: Bool { engine?.muted ?? requestedMute }
    var level: Float { engine?.level ?? 0 }
    var description: String {
        if ending { return "正在结束通话，音频已停止" }
        if let issue { return issue }
        switch phase {
        case .starting: return "正在连接语音服务"
        case .listening: return "正在听"
        case .speaking: return "正在说"
        case .reconnecting: return "正在重新连接"
        case .interrupted: return "音频已暂停"
        case .ended: return "通话已结束"
        case .failed(let message, _): return message
        }
    }
    init(client: PortalClient, taskId: String, target: VoiceCallTarget? = nil, pairingId: String? = nil) {
        host = client.host; self.taskId = taskId; self.target = target
        link = CallLink(client: client, taskId: taskId, hostId: client.host.id, target: target, pairingId: pairingId)
    }
    func start() {
        do { try lockScreen.start(controlId: controlId, name: host.computer.name, since: startedAt) }
        catch { lockScreenNotice = error.localizedDescription }
        starting = Task { [weak self] in
            guard let self else { return }
            do {
                let session = try await link.prepare()
                try Task.checkCancellation(); guard !ending else { return }
                guard let provider = session["provider"] as? String, let model = session["model"] as? String, let voice = session["voice"] as? String else { throw VoiceError("原电脑未提供完整语音配置。") }
                let selected: any VoiceEngine
                switch provider {
                case "openai": selected = OpenAIRealtimeEngine(model: model, voice: voice, link: link)
                case "gemini": selected = GeminiLiveEngine(model: model, voice: voice, googleSearch: false, link: link)
                default: throw VoiceError("原电脑未提供受支持的 iOS 实时语音服务。")
                }
                engine = selected
                selected.muted = requestedMute
                selected.onActivityChanged = { [weak self] _ in
                    guard let self, let engine = self.engine else { return }
                    self.lockScreen.update(engine.phase, muted: engine.muted)
                    if case .failed(let message, _) = engine.phase { self.end(message) }
                }
                expiry = Task { [weak self] in
                    guard let self else { return }
                    do { try await Task.sleep(for: .milliseconds(max(1, link.expiresAt - Int64(Date.now.timeIntervalSince1970 * 1000)))) }
                    catch { return }
                    guard !Task.isCancelled else { return }
                    end("本次通话已达到原时长上限。")
                }
                await selected.start()
                guard !ending else { return }
                if case .failed(let message, _) = selected.phase { end(message); return }
                poll()
            } catch is CancellationError { return }
            catch { end(error.localizedDescription) }
        }
    }
    private func poll() {
        polling = Task { [weak self] in
            guard let self else { return }
            var after = link.cursor
            var seen = Set<Int64>()
            var priorNotice: String?
            do {
                while !Task.isCancelled, !ending {
                    try await Task.sleep(for: .milliseconds(1800))
                    let view = try await link.state(after: after)
                    guard !ending else { return }
                    if let cursor = view["cursor"] as? NSNumber { after = cursor.int64Value }
                    guard let messages = view["messages"] as? [[String: Any]] else { throw VoiceError("原助手的通话消息格式不可用。") }
                    for message in messages {
                        guard let sequence = message["sequence"] as? NSNumber, let text = message["text"] as? String else { throw VoiceError("原助手回复身份不完整。") }
                        if seen.insert(sequence.int64Value).inserted { engine?.speak(reply: text) }
                    }
                    let notice = view["notice"] as? String
                    if let notice, notice != priorNotice { engine?.announce(notice) }
                    priorNotice = notice
                }
            } catch is CancellationError { return }
            catch { end("原电脑或会话权限不可用，麦克风已停止。") }
        }
    }
    func mute() { setMuted(!muted) }
    func setMuted(_ value: Bool) { guard live, !ending else { return }; requestedMute = value; engine?.muted = value; lockScreen.update(phase, muted: muted) }
    func interrupt() { engine?.interrupt() }
    func resume() { engine?.resume() }
    func end(_ message: String? = nil) {
        guard !ending, live else { return }
        ending = true; issue = message
        lockScreen.end()
        starting?.cancel(); polling?.cancel(); expiry?.cancel()
        link.stopAccepting(); engine?.onActivityChanged = nil; engine?.end(); engine = nil
        background = UIApplication.shared.beginBackgroundTask(withName: "kada-call-end") { [weak self] in Task { @MainActor in self?.releaseBackgroundTime() } }
        cleanup = Task { [self] in
            await link.end()
            if issue == nil { issue = link.problem }
            live = false; ending = false; releaseBackgroundTime(); cleanup = nil
        }
    }
    private func releaseBackgroundTime() {
        guard background != .invalid else { return }
        UIApplication.shared.endBackgroundTask(background); background = .invalid
    }
}

@MainActor @Observable final class NativeVoiceController {
    private(set) var call: NativeVoiceCall?
    private(set) var starting = false
    private(set) var problem: String?
    @ObservationIgnored private var request: Task<Void, Never>?
    @ObservationIgnored private var requestedHost: String?
    @ObservationIgnored private var terminating: (any NSObjectProtocol)?
    init() {
        let retired = Activity<CallActivityAttributes>.activities
        Task { for activity in retired { await activity.end(.init(state: .init(phase: .ended, muted: true), staleDate: nil), dismissalPolicy: .immediate) } }
        MuteCallIntent.run = { [weak self] id, value in
            guard let call = self?.call, call.controlId == id, call.live, !call.ending else { return false }
            call.setMuted(value); return true
        }
        EndCallIntent.run = { [weak self] id in
            guard let call = self?.call, call.controlId == id else { return false }
            call.end(); return true
        }
        terminating = NotificationCenter.default.addObserver(forName: UIApplication.willTerminateNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.call?.end() }
        }
    }
    func start(client: PortalClient, taskId: String, target: VoiceCallTarget? = nil, pairingId: String? = nil) {
        guard !starting, call?.live != true else { problem = "请先结束原通话。"; return }
        starting = true; problem = nil; requestedHost = client.host.id
        request = Task { [self] in
            defer { starting = false; requestedHost = nil; request = nil }
            guard await AVAudioApplication.requestRecordPermission() else { problem = "请允许麦克风后，再明确开始通话。"; return }
            do {
                try Task.checkCancellation()
                let transport = await client.fork()
                try Task.checkCancellation()
                let current = NativeVoiceCall(client: transport, taskId: taskId, target: target, pairingId: pairingId)
                call = current; current.start()
            } catch is CancellationError { return }
            catch { problem = error.localizedDescription }
        }
    }
    func end() { call?.end() }
    func stop(hostId: String) {
        if requestedHost == hostId { request?.cancel() }
        if call?.host.id == hostId { call?.end() }
    }
    func dismiss() { if call?.live != true { call = nil } }
    func context(for controlId: String) -> [String: String]? {
        guard let call, call.controlId == controlId, call.live else { return nil }
        if let target = call.target { return ["computer": call.host.id, "voiceTarget": call.taskId, "voiceKind": target.kind] }
        return ["computer": call.host.id, "conversation": "assistant:" + call.taskId]
    }
}
