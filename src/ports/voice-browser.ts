// Extracted from Codync@9dae3e2bec9b91a4a42f85a943eb3983f95d0503 (Apache-2.0); host and settings adapters only.
export type VoiceProvider='openai'|'gemini';
export type VoicePhase='starting'|'listening'|'speaking'|'reconnecting'|'failed';
export type VoiceFailureKind='connection'|'microphone'|'provider';
type CallCue={kind:'reply'|'notice'|'progress';text:string};
class Observable{private listeners=new Set<()=>void>();protected changed(){for(const listener of this.listeners)listener();}subscribe(listener:()=>void){this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};}}
export const reconnect={delays:[1000,2000,4000]};
export const PROGRESS_TAG='[Progress]';
export const VoiceSettings={transcribeModel:(_provider:string)=>'gpt-transcribe'};
export abstract class VoiceEngine extends Observable {
  searchResult: unknown = null
  phase: VoicePhase = 'starting'
  failure: string | null = null
  failureKind: VoiceFailureKind | null = null
  /** Microphone loudness, 0…1, while listening. Read every frame; not observed. */
  level = 0
  abstract readonly provider: VoiceProvider | null
  /** Keeps the call subscribed to replies while audio is active. */
  onActivityChanged: ((active: boolean) => void) | null = null
  protected ended = false
  private mutedValue = false

  get isActive() {
    return this.phase === 'listening' || this.phase === 'speaking'
  }

  /** The connecting line shows: not ready yet, or ready again soon. */
  get isConnecting() {
    return this.phase === 'starting' || this.phase === 'reconnecting'
  }

  /** The call still holds its transport and hears the computer (a reconnect doesn't end it). */
  get holdsCall() {
    return this.isActive || this.phase === 'reconnecting'
  }

  get muted() {
    return this.mutedValue
  }
  set muted(on: boolean) {
    if (on === this.mutedValue) return
    this.mutedValue = on
    this.mutedChanged(on)
    this.changed()
  }
  protected mutedChanged(_on: boolean) {}

  protected setPhase(phase: VoicePhase) {
    this.phase = phase
    this.changed()
    this.onActivityChanged?.(!this.ended && this.holdsCall)
  }

  protected fail(message: string, kind: VoiceFailureKind = 'connection') {
    this.end()
    this.failure = message
    this.failureKind = kind
    this.setPhase('failed')
  }

  abstract start(): Promise<void>
  /** Idempotent. */
  abstract end(): void
  /** Cuts what's being said short. */
  abstract interrupt(): void
  /** A new final reply from the bot to say. */
  abstract speak(reply: string): void
  /** A notice from the computer (an approval is waiting) to say. */
  abstract announce(notice: string): void
  /** What the bot is doing while it works, from the computer: for a realtime voice to mention (engines that read
   * replies aloud have nothing to say about it). */
  progress(_text: string) {}

  /** What the computer tells the call's voice, handed to the method that says it. */
  hear(cue: CallCue) {
    if (cue.kind === 'reply') this.speak(cue.text)
    else if (cue.kind === 'notice') this.announce(cue.text)
    else this.progress(cue.text)
  }
}

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e))
export const MIC_DENIED = 'Allow the microphone for Kada in browser settings to talk to your bots.'

/**
 * Runs `changed` when the computer's audio devices change (a headset plugged in or out), a moment after the system
 * settles; returns the function that stops listening.
 */
export function onDevicesChanged(changed: () => void): () => void {
  const devices = globalThis.navigator?.mediaDevices
  if (!devices) return () => {}
  let timer: ReturnType<typeof setTimeout> | null = null
  const listener = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(changed, 500)
  }
  devices.addEventListener('devicechange', listener)
  return () => {
    if (timer) clearTimeout(timer)
    devices.removeEventListener('devicechange', listener)
  }
}

export async function microphone(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
  } catch (e) {
    if (e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) throw new Error(MIC_DENIED)
    throw new Error(`Couldn't use the microphone: ${errorMessage(e)}`)
  }
}


export async function micPCM16k(out: (pcm: Int16Array, level: number) => void): Promise<() => void> {
  const stream = await microphone()
  const ctx = new AudioContext({ sampleRate: 16000 })
  const source = ctx.createMediaStreamSource(stream)
  // ponytail: ScriptProcessor is deprecated but needs no worklet file (the CSP allows only 'self'); AudioWorklet if it's ever removed.
  const node = ctx.createScriptProcessor(2048, 1, 1)
  node.onaudioprocess = (e) => {
    const input = e.inputBuffer.getChannelData(0)
    const pcm = new Int16Array(input.length)
    let sum = 0
    for (let i = 0; i < input.length; i++) {
      const v = Math.max(-1, Math.min(1, input[i]!))
      pcm[i] = v < 0 ? v * 32768 : v * 32767
      sum += v * v
    }
    out(pcm, levelOf(sum, input.length))
  }
  source.connect(node)
  node.connect(ctx.destination)
  if (ctx.state === 'suspended') await ctx.resume()
  return () => {
    node.onaudioprocess = null
    source.disconnect()
    node.disconnect()
    for (const t of stream.getTracks()) t.stop()
    void ctx.close()
  }
}

/** -50 dB (quiet room) … 0 dB mapped to 0…1. */
export function levelOf(sumOfSquares: number, count: number) {
  const db = 10 * Math.log10(Math.max(sumOfSquares / Math.max(count, 1), 1e-10))
  return Math.min(1, Math.max(0, (db + 50) / 50))
}

/** 16 kHz mono PCM16 wrapped in a WAV header. */
export function wav(chunks: Int16Array[]): Uint8Array {
  const samples = chunks.reduce((n, c) => n + c.length, 0)
  const out = new Uint8Array(44 + samples * 2)
  const v = new DataView(out.buffer)
  const ascii = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)))
  ascii(0, 'RIFF')
  v.setUint32(4, 36 + samples * 2, true)
  ascii(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, 16000, true)
  v.setUint32(28, 32000, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  ascii(36, 'data')
  v.setUint32(40, samples * 2, true)
  let at = 44
  for (const c of chunks) for (let i = 0; i < c.length; i++, at += 2) v.setInt16(at, c[i]!, true)
  return out
}


export function toBase64(bytes: Uint8Array) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

export function fromBase64(text: string) {
  const s = atob(text)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

