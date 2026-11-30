// Codync CallLiveActivity card/island adapted to Kada native call controls; Apache-2.0.
import ActivityKit
import KadaKit
import SwiftUI
import WidgetKit

@main struct KadaWidgets: WidgetBundle { var body: some Widget { KadaCallWidget() } }
struct KadaCallWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: CallActivityAttributes.self) { context in
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    Image(systemName: context.state.muted ? "mic.slash.fill" : "waveform").font(.title2)
                    VStack(alignment: .leading) { Text(context.attributes.name).font(.headline); Text(context.attributes.startedAt, style: .timer).monospacedDigit() }
                    Spacer(minLength: 8)
                    CallButtons(context: context)
                }
                Text(context.state.phase.title).font(.caption)
            }.padding(16).activityBackgroundTint(.black.opacity(0.85)).activitySystemActionForegroundColor(.white)
                .widgetURL(link(context.attributes.controlId))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    VStack(alignment: .leading) { Text(context.attributes.name).font(.headline); Text(context.attributes.startedAt, style: .timer).monospacedDigit() }
                }
                DynamicIslandExpandedRegion(.trailing) { CallButtons(context: context) }
                DynamicIslandExpandedRegion(.bottom) { Text(context.state.phase.title).font(.caption) }
            } compactLeading: {
                Image(systemName: context.state.muted ? "mic.slash.fill" : "waveform")
            } compactTrailing: {
                Text(context.attributes.startedAt, style: .timer).monospacedDigit().frame(maxWidth: 50)
            } minimal: {
                Image(systemName: context.state.muted ? "mic.slash.fill" : "waveform").accessibilityLabel(context.state.phase.title)
            }.widgetURL(link(context.attributes.controlId))
        }
    }
    private func link(_ id: String) -> URL? { URL(string: "kada://voice?controlId=" + id) }
}
private struct CallButtons: View {
    let context: ActivityViewContext<CallActivityAttributes>
    var body: some View {
        if context.state.phase != .ended {
            HStack(spacing: 10) {
                Button(intent: MuteCallIntent(controlId: context.attributes.controlId, muted: !context.state.muted)) {
                    Image(systemName: context.state.muted ? "mic.slash.fill" : "mic.fill").frame(width: 44, height: 44).background(.white.opacity(0.18), in: Circle())
                }.accessibilityLabel(context.state.muted ? "取消静音" : "静音")
                Button(intent: EndCallIntent(controlId: context.attributes.controlId)) {
                    Image(systemName: "xmark").frame(width: 44, height: 44).background(.red, in: Circle())
                }.accessibilityLabel("结束原通话")
            }.buttonStyle(.plain)
        }
    }
}
