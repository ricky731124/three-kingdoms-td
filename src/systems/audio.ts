// Procedural WebAudio SFX — no audio files. A single master on/off persisted to
// localStorage (DEFAULT OFF). Sounds are keyed by the hero's `attackVisual`
// (slash/arrow/bolt/fireball/frost/lob/bullet) plus one shared ultimate stinger.
//
// Anti-cacophony: per-type throttle (a splash hitting many enemies in one frame
// collapses to one sound), ±6% pitch jitter per play, and a global voice cap.

const K_SOUND = 'td_sound'
let enabled = (() => { try { return localStorage.getItem(K_SOUND) === '1' } catch { return false } })()

let ctx: AudioContext | null = null
let master: GainNode | null = null
let noiseBuf: AudioBuffer | null = null
let voices = 0
const MAX_VOICES = 12
const lastAt: Record<string, number> = {}
const THROTTLE: Record<string, number> = { ult: 0.16, click: 0.04, _default: 0.08 }
// Attack-flavour SFX (not ult / click) — played at reduced volume (see play()).
const ATTACK_SFX = new Set<Sfx>(['slash', 'arrow', 'bolt', 'fireball', 'frost', 'lob', 'bullet'])

function ensureCtx(): AudioContext | null {
  if (!ctx) {
    try {
      ctx = new (window.AudioContext || (window as any).webkitAudioContext)()
      master = ctx.createGain()
      // SFX master (總音量) bus. The synth peaks below are conservative (~0.2–0.5),
      // so to make SFX as loud as the 0.6 music this is pushed to full (1.0) and the
      // old ×0.7 attack attenuation is dropped (see play()). NOTE: this is a Web-Audio
      // gain relative to the OS volume — it cannot change the computer's system volume.
      master.gain.value = 1.0
      master.connect(ctx.destination)
    } catch { ctx = null }
  }
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {})
  return ctx
}

function getNoise(c: AudioContext): AudioBuffer {
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate)
    const d = noiseBuf.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  }
  return noiseBuf
}

function track(node: AudioScheduledSourceNode) {
  voices++
  node.onended = () => { voices = Math.max(0, voices - 1) }
}

interface ToneOpts { wave?: OscillatorType; f0: number; f1?: number; dur: number; peak: number; t0: number; filter?: BiquadFilterType; filterF?: number; q?: number }
function tone(c: AudioContext, dest: AudioNode, o: ToneOpts) {
  const osc = c.createOscillator()
  osc.type = o.wave ?? 'sine'
  osc.frequency.setValueAtTime(o.f0, o.t0)
  if (o.f1 != null) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f1), o.t0 + o.dur)
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, o.t0)
  g.gain.exponentialRampToValueAtTime(o.peak, o.t0 + 0.008)
  g.gain.exponentialRampToValueAtTime(0.0001, o.t0 + o.dur)
  if (o.filter) {
    const flt = c.createBiquadFilter()
    flt.type = o.filter; flt.frequency.value = o.filterF ?? 800; if (o.q) flt.Q.value = o.q
    osc.connect(flt); flt.connect(g)
  } else osc.connect(g)
  g.connect(dest)
  track(osc); osc.start(o.t0); osc.stop(o.t0 + o.dur + 0.03)
}

interface NoiseOpts { dur: number; peak: number; t0: number; filter?: BiquadFilterType; filterF: number; filterF1?: number; q?: number }
function noise(c: AudioContext, dest: AudioNode, o: NoiseOpts) {
  const src = c.createBufferSource(); src.buffer = getNoise(c)
  const flt = c.createBiquadFilter()
  flt.type = o.filter ?? 'bandpass'
  flt.frequency.setValueAtTime(o.filterF, o.t0)
  if (o.filterF1 != null) flt.frequency.exponentialRampToValueAtTime(Math.max(1, o.filterF1), o.t0 + o.dur)
  flt.Q.value = o.q ?? 1
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, o.t0)
  g.gain.exponentialRampToValueAtTime(o.peak, o.t0 + 0.006)
  g.gain.exponentialRampToValueAtTime(0.0001, o.t0 + o.dur)
  src.connect(flt); flt.connect(g); g.connect(dest)
  track(src); src.start(o.t0); src.stop(o.t0 + o.dur + 0.03)
}

export type Sfx = 'slash' | 'arrow' | 'bolt' | 'fireball' | 'frost' | 'lob' | 'bullet' | 'ult' | 'click'

function synth(c: AudioContext, m: AudioNode, type: Sfx, t: number, j: number) {
  switch (type) {
    case 'slash':                                   // 悶擊 + 金屬唰
      noise(c, m, { t0: t, dur: 0.10, peak: 0.5, filter: 'bandpass', filterF: 1500 * j, q: 1.2 })
      tone(c, m, { t0: t, dur: 0.09, f0: 210 * j, f1: 85, peak: 0.32 })
      break
    case 'arrow':                                   // 咻 + 命中尖點
      noise(c, m, { t0: t, dur: 0.14, peak: 0.26, filter: 'bandpass', filterF: 900 * j, filterF1: 3200, q: 0.8 })
      tone(c, m, { t0: t + 0.10, dur: 0.05, f0: 2200 * j, peak: 0.18, wave: 'triangle' })
      break
    case 'bolt':                                    // 電擊 zap
      tone(c, m, { t0: t, dur: 0.12, f0: 520 * j, f1: 300, peak: 0.26, wave: 'sawtooth', filter: 'highpass', filterF: 600 })
      noise(c, m, { t0: t, dur: 0.07, peak: 0.14, filter: 'highpass', filterF: 3000 })
      break
    case 'fireball':                                // 低沉 whoomp
      tone(c, m, { t0: t, dur: 0.28, f0: 240 * j, f1: 55, peak: 0.42 })
      noise(c, m, { t0: t, dur: 0.22, peak: 0.16, filter: 'lowpass', filterF: 420 })
      break
    case 'frost':                                   // 清脆冰晶 ting
      tone(c, m, { t0: t, dur: 0.18, f0: 1950 * j, peak: 0.2, wave: 'sine' })
      tone(c, m, { t0: t + 0.02, dur: 0.22, f0: 2600 * j, peak: 0.14, wave: 'sine' })
      break
    case 'lob':                                     // 落地低頻 boom
      tone(c, m, { t0: t, dur: 0.30, f0: 135 * j, f1: 55, peak: 0.5 })
      noise(c, m, { t0: t, dur: 0.12, peak: 0.26, filter: 'lowpass', filterF: 300 })
      break
    case 'bullet':                                  // 通用 pew
      tone(c, m, { t0: t, dur: 0.08, f0: 720 * j, f1: 420, peak: 0.22, wave: 'square', filter: 'highpass', filterF: 500 })
      break
    case 'click':                                   // UI 點擊：輕脆短音（刻意比攻擊音小聲、音色不同）
      tone(c, m, { t0: t, dur: 0.045, f0: 900 * j, f1: 640, peak: 0.11, wave: 'sine' })
      tone(c, m, { t0: t + 0.004, dur: 0.035, f0: 1760 * j, peak: 0.05, wave: 'triangle' })
      break
    case 'ult': {                                   // 大招 stinger（低頻衝擊 + 明亮和弦 + 噪音掃）
      tone(c, m, { t0: t, dur: 0.55, f0: 95, f1: 48, peak: 0.5 })
      tone(c, m, { t0: t + 0.02, dur: 0.4, f0: 330 * j, peak: 0.2, wave: 'sawtooth', filter: 'lowpass', filterF: 1600 })
      tone(c, m, { t0: t + 0.02, dur: 0.4, f0: 495 * j, peak: 0.14, wave: 'triangle' })
      noise(c, m, { t0: t, dur: 0.38, peak: 0.18, filter: 'bandpass', filterF: 900, filterF1: 2600, q: 0.7 })
      break
    }
  }
}

export const audio = {
  isEnabled: () => enabled,
  setEnabled(on: boolean) {
    enabled = on
    try { localStorage.setItem(K_SOUND, on ? '1' : '0') } catch { /* ignore */ }
    if (on) { ensureCtx(); this.play('frost') }   // confirm tone + unlock ctx on the user gesture
  },
  toggle(): boolean { this.setEnabled(!enabled); return enabled },

  /** Subtle UI click feedback (shared by every button). */
  click() { this.play('click') },

  play(type: Sfx) {
    if (!enabled) return
    const c = ensureCtx(); if (!c || !master) return
    const t = c.currentTime
    const gap = THROTTLE[type] ?? THROTTLE._default
    if (lastAt[type] && t - lastAt[type] < gap) return
    lastAt[type] = t
    if (voices >= MAX_VOICES) return
    const j = 1 + (Math.random() - 0.5) * 0.12   // ±6% pitch jitter
    // All SFX now play at the full master level (previously attack/ult were ×0.7,
    // which made them too quiet next to the music). ATTACK_SFX kept for reference.
    void ATTACK_SFX
    synth(c, master, type, t + 0.001, j)
  }
}
