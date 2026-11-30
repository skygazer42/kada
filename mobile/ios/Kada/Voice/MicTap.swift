// Extracted Codync hardware-format calibration and 16 kHz PCM conversion; original source retained.
import AVFoundation
import Foundation
enum MicTap {
    /// Bytes per second of what `pcm16k` hands out: 16 kHz mono PCM16.
    static let bytesPerSecond = 16000 * 2

    struct Unavailable: LocalizedError {
        var errorDescription: String? { "no microphone is available right now" }
    }

    /// The microphone's format for a tap: the node's, at the hardware's rate (the node's input side, which the
    /// tap is checked against). A tap at any other rate raises an exception that ends the app, and after the route
    /// changed (the speaker, AirPods) while the engine was stopped, the node's output side still names the old
    /// rate. With no usable input (no microphone, a route change, an interruption) it's 0 Hz: throws instead.
    static func format(of input: AVAudioInputNode) throws -> AVAudioFormat {
        try format(node: input.outputFormat(forBus: 0), hardwareRate: input.inputFormat(forBus: 0).sampleRate)
    }

    static func format(node: AVAudioFormat, hardwareRate: Double) throws -> AVAudioFormat {
        guard node.sampleRate > 0, node.channelCount > 0, hardwareRate > 0 else { throw Unavailable() }
        guard node.sampleRate != hardwareRate else { return node }
        var description = node.streamDescription.pointee
        description.mSampleRate = hardwareRate
        guard let format = AVAudioFormat(streamDescription: &description, channelLayout: node.channelLayout) else {
            throw Unavailable()
        }
        return format
    }

    /// Microphone → 16 kHz mono PCM16 (little-endian) with a loudness level, 0…1. Built off the
    /// main actor: the block runs on the audio thread.
    nonisolated static func pcm16k(from format: AVAudioFormat,
                                   out: @escaping @Sendable (Data, Float) -> Void) -> AVAudioNodeTapBlock {
        let target = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true)
        let converter = target.flatMap { AVAudioConverter(from: format, to: $0) }
        return { buffer, _ in
            guard let target, let converter else { return }
            let capacity = AVAudioFrameCount(Double(buffer.frameLength) * target.sampleRate / format.sampleRate) + 32
            guard let converted = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: capacity) else { return }
            var given = false
            var error: NSError?
            converter.convert(to: converted, error: &error) { _, status in
                if given {
                    status.pointee = .noDataNow
                    return nil
                }
                given = true
                status.pointee = .haveData
                return buffer
            }
            guard converted.frameLength > 0, let samples = converted.int16ChannelData?[0] else { return }
            let n = Int(converted.frameLength)
            var sum: Float = 0
            for i in 0..<n {
                let v = Float(samples[i]) / 32768
                sum += v * v
            }
            // -50 dB (quiet room) … 0 dB mapped to 0…1.
            let db = 10 * log10(max(sum / Float(n), 1e-10))
            out(Data(bytes: samples, count: n * 2), min(1, max(0, (db + 50) / 50)))
        }
    }

    /// 16 kHz mono PCM16 wrapped in a WAV header.
    static func wav(_ pcm: Data) -> Data {
        var out = Data()
        func le<T: FixedWidthInteger>(_ v: T) { withUnsafeBytes(of: v.littleEndian) { out.append(contentsOf: $0) } }
        out.append(contentsOf: Array("RIFF".utf8)); le(UInt32(36 + pcm.count))
        out.append(contentsOf: Array("WAVEfmt ".utf8)); le(UInt32(16)); le(UInt16(1)); le(UInt16(1))
        le(UInt32(16000)); le(UInt32(32000)); le(UInt16(2)); le(UInt16(16))
        out.append(contentsOf: Array("data".utf8)); le(UInt32(pcm.count))
        return out + pcm
    }
}
