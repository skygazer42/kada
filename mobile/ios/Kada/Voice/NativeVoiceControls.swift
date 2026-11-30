import SwiftUI

/// Native call controls; task confirmation, credentials and action approval stay in the original chat.
struct NativeVoiceControls: View {
    let controller: NativeVoiceController
    let available: Bool
    let start: () -> Void
    @State private var expanded = false
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if available, !controller.starting, controller.call?.live != true {
                Button("与原具名助手实时通话", action: start).buttonStyle(.bordered)
            }
            if controller.starting { ProgressView("正在请求麦克风…") }
            if let problem = controller.problem { Text(problem).foregroundStyle(.red) }
            if let call = controller.call {
                VStack(alignment: .leading, spacing: 10) {
                    Text("实时通话 · " + call.host.computer.name).font(.headline)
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
