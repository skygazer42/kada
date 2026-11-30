// Codync CallActivity/LiveActivity contracts adapted to the original Kada call identity; Apache-2.0.
import ActivityKit
import Foundation

public struct CallActivityAttributes: ActivityAttributes {
    public enum Phase: String, Codable, Hashable, Sendable {
        case connecting, listening, speaking, paused, ended
        public var title: String {
            switch self { case .connecting: "正在连接"; case .listening: "正在听"; case .speaking: "正在说"; case .paused: "音频已暂停"; case .ended: "通话已结束" }
        }
    }
    public struct ContentState: Codable, Hashable, Sendable {
        public var phase: Phase
        public var muted: Bool
        public init(phase: Phase, muted: Bool) { self.phase = phase; self.muted = muted }
    }
    public var controlId: String
    public var name: String
    public var startedAt: Date
    public init(controlId: String, name: String, startedAt: Date) { self.controlId = controlId; self.name = name; self.startedAt = startedAt }
}
