// The sound recipes behind playSound (src/lib/sound.ts). Everything is synthesized with the Web
// Audio API: oscillators and filtered white noise, no audio files. Loaded on the first user
// gesture so it stays out of the startup bundle. Tweak a sound by editing its recipe below.
import type { PlayOptions, SoundName } from './sound'

interface ToneSpec {
  type?: OscillatorType
  from: number
  to?: number
  /** Seconds the pitch takes to slide from `from` to `to`. */
  glide?: number
  at?: number
  attack?: number
  decay: number
  gain: number
}

interface HissSpec {
  filter: BiquadFilterType
  from: number
  to?: number
  q?: number
  at?: number
  attack?: number
  decay: number
  gain: number
}

let noiseBuffer: AudioBuffer | null = null

function whiteNoise(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) return noiseBuffer
  const length = Math.floor(ctx.sampleRate * 0.3)
  noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate)
  const data = noiseBuffer.getChannelData(0)
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1
  return noiseBuffer
}

/** One sound's worth of nodes. Each method returns when (in seconds) its part ends. */
class Voice {
  constructor(private ctx: AudioContext, private out: AudioNode) {}

  private envelope(t: number, attack: number, decay: number, gain: number): GainNode {
    const env = this.ctx.createGain()
    env.gain.setValueAtTime(0.0001, t)
    env.gain.exponentialRampToValueAtTime(gain, t + attack)
    env.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay)
    env.connect(this.out)
    return env
  }

  tone({ type = 'sine', from, to = from, glide = 0.05, at = 0, attack = 0.003, decay, gain }: ToneSpec): number {
    const t = this.ctx.currentTime + at
    const osc = this.ctx.createOscillator()
    osc.type = type
    osc.frequency.setValueAtTime(from, t)
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, t + glide)
    osc.connect(this.envelope(t, attack, decay, gain))
    osc.start(t)
    osc.stop(t + attack + decay + 0.02)
    return at + attack + decay
  }

  hiss({ filter, from, to = from, q = 1, at = 0, attack = 0.002, decay, gain }: HissSpec): number {
    const t = this.ctx.currentTime + at
    const source = this.ctx.createBufferSource()
    source.buffer = whiteNoise(this.ctx)
    const band = this.ctx.createBiquadFilter()
    band.type = filter
    band.Q.value = q
    band.frequency.setValueAtTime(from, t)
    if (to !== from) band.frequency.exponentialRampToValueAtTime(to, t + attack + decay)
    source.connect(band).connect(this.envelope(t, attack, decay, gain))
    source.start(t)
    source.stop(t + attack + decay + 0.02)
    return at + attack + decay
  }
}

/** C major pentatonic, one note per tier row: common … figillion. */
const TIER_NOTES = [523.25, 587.33, 659.25, 783.99, 880, 1046.5] as const
const SPARKLE_NOTES = [1318.5, 1568, 1975.5, 2637] as const

type Recipe = (voice: Voice, options: PlayOptions) => number

/** Each recipe returns its length in seconds. All stay under ~0.3 s; gains are deliberately low. */
const RECIPES: Record<SoundName, Recipe> = {
  // Soft select click: a tiny tick on top of a short rising triangle blip.
  select: (v) => Math.max(
    v.tone({ type: 'triangle', from: 880, to: 1175, glide: 0.03, decay: 0.07, gain: 0.16 }),
    v.hiss({ filter: 'highpass', from: 3000, decay: 0.02, gain: 0.04 }),
  ),

  // Light whoosh as the prompt wipes in, ending in a faint tick.
  prompt: (v) => Math.max(
    v.hiss({ filter: 'bandpass', from: 600, to: 2400, q: 1.2, attack: 0.06, decay: 0.14, gain: 0.09 }),
    v.tone({ from: 1568, at: 0.15, attack: 0.002, decay: 0.05, gain: 0.04 }),
  ),

  // Barely-there tick: the suggestion is a hint, not an event.
  suggest: (v) => v.tone({ from: 1760, attack: 0.002, decay: 0.03, gain: 0.045 }),

  // Two quick rising ticks: the suggestion clicks into the box.
  suggestPick: (v) => Math.max(
    v.tone({ from: 1320, to: 1760, glide: 0.025, decay: 0.045, gain: 0.08 }),
    v.tone({ from: 2349, at: 0.03, attack: 0.002, decay: 0.03, gain: 0.04 }),
  ),

  // Gentle question blip: two soft notes, the second sliding up like "hm?".
  didYouMean: (v) => Math.max(
    v.tone({ from: 587.33, attack: 0.006, decay: 0.07, gain: 0.1 }),
    v.tone({ from: 659.25, to: 987.77, glide: 0.1, at: 0.08, attack: 0.008, decay: 0.13, gain: 0.1 }),
  ),

  // Quick action click, like a key going down and up.
  shortcut: (v) => Math.max(
    v.hiss({ filter: 'highpass', from: 2500, attack: 0.001, decay: 0.018, gain: 0.08 }),
    v.tone({ type: 'triangle', from: 1400, attack: 0.001, decay: 0.035, gain: 0.09 }),
    v.tone({ type: 'triangle', from: 2100, at: 0.04, attack: 0.001, decay: 0.03, gain: 0.06 }),
  ),

  // Friendly miss: a soft two-note "boop-bwoo" that drifts down. No buzz, no square waves.
  miss: (v) => Math.max(
    v.tone({ from: 392, attack: 0.01, decay: 0.09, gain: 0.11 }),
    v.tone({ from: 329.63, to: 293.66, glide: 0.1, at: 0.09, attack: 0.01, decay: 0.13, gain: 0.1 }),
  ),

  // Rising pop: each tier row the chip passes is one pentatonic step higher.
  tierPop: (v, { step = 0 }) => {
    const note = TIER_NOTES[Math.min(Math.max(step, 0), TIER_NOTES.length - 1)] ?? TIER_NOTES[0]
    return Math.max(
      v.tone({ from: note * 0.6, to: note, glide: 0.02, decay: 0.09, gain: 0.13 }),
      v.tone({ type: 'triangle', from: note * 2, attack: 0.002, decay: 0.03, gain: 0.03 }),
    )
  },

  // Sparkle: a quick high arpeggio. Figillion (step 1) gets the fourth, highest note.
  sparkle: (v, { step = 0 }) => {
    const notes = SPARKLE_NOTES.slice(0, step >= 1 ? 4 : 3)
    return Math.max(...notes.map((note, i) =>
      v.tone({ from: note, at: i * 0.045, attack: 0.002, decay: 0.13, gain: 0.06 })))
  },

  // Smooth swoosh: filtered noise sweeping down as the camera pulls back.
  zoomFit: (v) => Math.max(
    v.hiss({ filter: 'bandpass', from: 2200, to: 500, q: 0.8, attack: 0.09, decay: 0.19, gain: 0.1 }),
    v.tone({ from: 330, to: 220, glide: 0.25, attack: 0.08, decay: 0.18, gain: 0.035 }),
  ),

  // Light ping, like a notification dot.
  leaderboard: (v) => Math.max(
    v.tone({ from: 1567.98, attack: 0.002, decay: 0.16, gain: 0.06 }),
    v.tone({ from: 2349.32, attack: 0.002, decay: 0.08, gain: 0.02 }),
  ),

  // Satisfying slap: a palm-sized burst of noise over a short low thump.
  highFive: (v) => Math.max(
    v.hiss({ filter: 'bandpass', from: 1500, q: 0.7, attack: 0.001, decay: 0.07, gain: 0.35 }),
    v.hiss({ filter: 'highpass', from: 4000, attack: 0.001, decay: 0.03, gain: 0.12 }),
    v.tone({ from: 220, to: 110, glide: 0.05, attack: 0.002, decay: 0.06, gain: 0.18 }),
  ),

  // Stamp thunk: a soft low drop with a papery tap and a tiny pop on top.
  stamp: (v) => Math.max(
    v.tone({ from: 180, to: 70, glide: 0.08, attack: 0.002, decay: 0.1, gain: 0.3 }),
    v.hiss({ filter: 'lowpass', from: 900, attack: 0.001, decay: 0.04, gain: 0.15 }),
    v.tone({ type: 'triangle', from: 520, attack: 0.001, decay: 0.025, gain: 0.04 }),
  ),
}

/** Plays one recipe into `out` now. Returns its length in seconds. */
export function renderSound(ctx: AudioContext, out: AudioNode, name: SoundName, options: PlayOptions): number {
  return RECIPES[name](new Voice(ctx, out), options)
}
