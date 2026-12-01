import SwiftUI
import KadaKit

/// Native call controls; task confirmation, credentials and action approval stay in the original chat.
struct NativeVoiceControls: View {
    let controller: NativeVoiceController
    let available: Bool
    var source: PortalClient? = nil
    let start: () -> Void
    @State private var expanded = false
    @State private var choosing = false
    @State private var loading = false
    @State private var targets: [VoiceCallTarget] = []
    @State private var selected: VoiceCallTarget?
    @State private var pairingId: String?
    @State private var selectionProblem = ""
    @State private var selectionClient: PortalClient?
    @State private var read: Task<Void, Never>?
    @State private var originalStart: VoiceCallStartCommand?
    @State private var markerReadable = true
    @State private var selectedSession: [String: Any] = [:]
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if available, !controller.starting, controller.call?.live != true {
                if source != nil { Button("选择私聊或团队实时通话") { openTargets() }.buttonStyle(.bordered).disabled(loading) }
                else { Button("与原具名助手实时通话", action: start).buttonStyle(.bordered) }
            }
            if controller.starting { ProgressView("正在请求麦克风…") }
            if let problem = controller.problem { Text(problem).foregroundStyle(.red) }
            if let call = controller.call {
                VStack(alignment: .leading, spacing: 10) {
                    Text("实时通话 · " + call.host.computer.name).font(.headline)
                    if let target = call.target { Text((target.kind == "room" ? "固定团队 · " : "固定私聊 · ") + target.title).font(.caption) }
                    Text(call.description).accessibilityLabel("通话状态：" + call.description)
                    call.link.problem.map { Text($0).foregroundStyle(.red) }
                    if let notice = call.lockScreenNotice { Text(notice).font(.caption).foregroundStyle(.secondary) }
                    if call.live { Text(call.startedAt, style: .timer).monospacedDigit() }
                    Text("音频发送到宿主配置的语音服务；任务和审批仍在原助手会话中。").font(.caption).foregroundStyle(.secondary)
                    ViewThatFits(in: .horizontal) {
                        HStack { actions(call) }
                        VStack(alignment: .leading) { actions(call) }
                    }
                    DisclosureGroup("本次通话文字", isExpanded: $expanded) {
                        ScrollView { LazyVStack(alignment: .leading, spacing: 8) {
                            ForEach(call.link.display) { line in Text((line.from == "user" ? "你：" : "语音：") + line.text).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading) }
                        } }.frame(maxHeight: 200)
                    }
                }.padding(12).frame(maxWidth: .infinity, alignment: .leading).background(.thinMaterial, in: RoundedRectangle(cornerRadius: 12))
            }
        }.padding(.horizontal)
        .sheet(isPresented: $choosing) { NavigationStack { List {
            if loading { ProgressView("正在读取当前配对获授权目标…") }
            if !selectionProblem.isEmpty { Text(selectionProblem).foregroundStyle(.red) }
            ForEach(targets) { target in Button { selected = target } label: { HStack { Image(systemName: selected?.id == target.id ? "checkmark.circle.fill" : "circle"); VStack(alignment: .leading) { Text((target.kind == "room" ? "团队 · " : "私聊 · ") + target.title); if target.kind == "room" { Text("团队修订 \(target.roomRevision ?? 0) · 成员修订 \(target.memberRevision ?? 0)").font(.caption) } } } }.disabled(loading) }
            if !loading && targets.isEmpty { Text("当前配对没有可通话的已共享目标。") }
            if let command = originalStart { Text("原待续通话：" + command.target.title + " · " + command.callId).font(.caption); Button("结束原通话，保留未决工作记录") { endOriginal(command) }.disabled(loading) }
            Text("本次目标和成员固定。团队沿宿主原预算和逐次审批，手机不增加额度。").font(.caption)
        }.navigationTitle("选择原通话目标").toolbar { ToolbarItem(placement: .cancellationAction) { Button("返回") { choosing = false; read?.cancel() } }; ToolbarItem(placement: .confirmationAction) { Button(originalStart == nil ? "按此目标开始" : "明确续办原通话") { beginSelection() }.disabled(loading || !markerReadable || selected == nil || pairingId == nil) } } } }
        .onChange(of: source?.host) { _, _ in choosing = false; read?.cancel(); targets = []; selected = nil; pairingId = nil; selectionClient = nil }
        .onChange(of: selected) { _, _ in readOriginal() }
    }
    private func openTargets() {
        guard let source, !loading else { return }; loading = true; choosing = true; selectionProblem = ""; targets = []; selected = nil; pairingId = nil; originalStart = nil; markerReadable = true; selectedSession = [:]; selectionClient = source
        read = Task { @MainActor in
            let client = await source.fork()
            do {
                let session = try await client.session()
                guard let pairing = session["pairingId"] as? String, session["accountId"] as? String == source.host.accountId, session["deviceId"] as? String == source.host.deviceId else { throw VoiceError("原通话配对身份不可用。") }
                let values = try VoiceCallTarget.directory(await client.request("/remote/api/voice-targets"))
                try Task.checkCancellation(); guard choosing, selectionClient === source else { await client.close(); loading = false; return }
                targets = values; pairingId = pairing; selectedSession = session
            } catch is CancellationError {} catch { selectionProblem = error.localizedDescription }
            await client.close(); loading = false
        }
    }
    private func beginSelection() {
        guard !loading, markerReadable, let selected = originalStart?.target ?? selected, let pairingId, let original = selectionClient, let source, source === original else { selectionProblem = "原电脑已变化，请重新明确选择目标。"; return }
        controller.start(client: original, taskId: selected.taskId, target: selected, pairingId: pairingId); choosing = false
    }
    private func readOriginal() {
        originalStart = nil; markerReadable = true
        guard let selected, let pairingId, let source = selectionClient else { return }
        do { let raw = try DeviceStore().draft(selected.journalPrefix(host:source.host,pairingId:pairingId) + "start"); if !raw.isEmpty { let command = try JSONDecoder().decode(VoiceCallStartCommand.self,from:Data(raw.utf8)); try command.validate(); guard command.belongs(host:source.host,session:selectedSession),command.target.taskId==selected.taskId,command.target.kind==selected.kind else { throw VoiceError("原起呼目标或配对记录不匹配。") }; originalStart = command } }
        catch { markerReadable = false; selectionProblem = "原起呼记录不可读，保留记录并停止新通话。" }
    }
    private func endOriginal(_ command:VoiceCallStartCommand) {
        guard !loading, let original = selectionClient else { return }; loading = true
        read = Task { @MainActor in
            let client = await original.fork()
            do { let session = try await client.session(); guard command.belongs(host:original.host,session:session) else { throw VoiceError("原配对已变化。") }; guard let response = try await client.request(command.target.prefix + "/" + command.callId + "/end",method:"POST",value:["lines":[]]) as? [String:Any],response["ended"] as? Bool==true else { throw VoiceError("原结束记录尚未确认。") }; try Task.checkCancellation(); let slot = command.target.journalPrefix(host:original.host,pairingId:command.pairingId) + "start",store = DeviceStore(),raw = try store.draft(slot); if !raw.isEmpty,try JSONDecoder().decode(VoiceCallStartCommand.self,from:Data(raw.utf8))==command { try store.draft(slot,text:"") }; originalStart = nil; selectionProblem = "只结束原通话，文字和未知派工记录保留。" }
            catch is CancellationError {} catch { selectionProblem = error.localizedDescription }
            await client.close(); loading = false
        }
    }
    @ViewBuilder private func actions(_ call: NativeVoiceCall) -> some View {
        if call.live {
            Button(call.muted ? "取消静音" : "静音") { call.mute() }.disabled(call.ending)
            Button("打断播放") { call.interrupt() }.disabled(call.ending)
            if call.phase == .interrupted { Button("恢复音频") { call.resume() }.disabled(call.ending) }
            Button("结束") { call.end() }.buttonStyle(.borderedProminent).disabled(call.ending)
        } else { Button("关闭通话记录") { controller.dismiss() } }
    }
}
