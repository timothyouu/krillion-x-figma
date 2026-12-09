// Figillion's sound effects. The rest of the app only calls playSound('stamp') and friends.
//
// - Every sound is synthesized with the Web Audio API (recipes in ./soundSynth.ts): no audio
//   files, no dependencies. The synth loads on the first click, tap or key press, which is also
//   when audio starts (browsers block it before a gesture).
// - Mute is saved in localStorage under STORAGE_KEY. SoundToggle is the visible switch.
// - Every sound is short (under ~300 ms), quiet, and throttled per name so repeats never stack.
import { useEffect, useRef, useSyncExternalStore } from 'react'

export type SoundName =
  | 'select'      // FigPal picked
  | 'prompt'      // a new prompt appears
  | 'suggest'     // autocomplete suggestion shows
  | 'suggestPick' // autocomplete suggestion accepted
  | 'didYouMean'  // "Did you mean …?" correction
  | 'shortcut'    // an answer accepted as a typed keyboard shortcut (e.g. Cmd+R)
  | 'miss'        // "not on the board"
  | 'tierPop'     // the answer chip passes a tier row; options.step picks the pitch
  | 'sparkle'     // the rarest landings (deep cut, figillion); options.step 1 = figillion
  | 'zoomFit'     // Zoom to fit on results
  | 'leaderboard' // a leaderboard row moved
  | 'highFive'    // cursor high five
  | 'stamp'       // a stamp placed on the home board

export interface PlayOptions {
  step?: number
}

export const STORAGE_KEY = 'figillion-sound-muted'
/** Overall loudness. Each recipe sets its own, already quiet, level under this. */
const MASTER_VOLUME = 0.35
/** Never more than this many sounds ringing at once. */
const MAX_VOICES = 5

/** Minimum gap between two plays of the same sound. Raise a value to make that sound rarer. */
const THROTTLE_MS: Record<SoundName, number> = {
  select: 60,
  prompt: 400,
  suggest: 150,
  suggestPick: 80,
  didYouMean: 300,
  shortcut: 150,
  miss: 300,
  tierPop: 45,
  sparkle: 400,
  zoomFit: 350,
  leaderboard: 900,
  highFive: 120,
  stamp: 70,
}

// ---------------------------------------------------------------------------------------------
// Mute

function readMuted(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

let muted = typeof window === 'undefined' ? false : readMuted()
const muteListeners = new Set<() => void>()

export function isMuted(): boolean {
  return muted
}

export function setMuted(next: boolean): void {
  if (next === muted) return
  muted = next
  try {
    window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0')
  } catch {
    // Storage blocked: the choice still holds for this visit.
  }
  muteListeners.forEach((listener) => listener())
}

function subscribeMuted(listener: () => void): () => void {
  muteListeners.add(listener)
  return () => muteListeners.delete(listener)
}

/** React view of the mute switch. */
export function useSoundMuted(): boolean {
  return useSyncExternalStore(subscribeMuted, isMuted, () => false)
}

// ---------------------------------------------------------------------------------------------
// Audio context and synth, both started by the first user gesture

type AudioContextClass = typeof AudioContext
type Synth = typeof import('./soundSynth')

let context: AudioContext | null = null
let master: GainNode | null = null
let synth: Synth | null = null
let synthLoading: Promise<void> | null = null
let voiceEnds: number[] = []
const lastPlayed = new Map<SoundName, number>()

function audioContextClass(): AudioContextClass | null {
  if (typeof window === 'undefined') return null
  const legacy = (window as unknown as { webkitAudioContext?: AudioContextClass }).webkitAudioContext
  return window.AudioContext ?? legacy ?? null
}

function ensureContext(): AudioContext | null {
  if (context) return context
  const Context = audioContextClass()
  if (!Context) return null
  try {
    context = new Context()
  } catch {
    return null
  }
  master = context.createGain()
  master.gain.value = MASTER_VOLUME
  master.connect(context.destination)
  return context
}

function loadSynth(): void {
  synthLoading ??= import('./soundSynth').then((module) => { synth = module }, () => { synthLoading = null })
}

/** Creates or resumes audio. Call only from inside a user gesture (click, tap, key press). */
export function primeAudio(): AudioContext | null {
  const ctx = ensureContext()
  if (!ctx) return null
  loadSynth()
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
  return ctx
}

/** Resolves once the synth has loaded (after primeAudio), so a sound can follow straight away. */
export function whenSoundReady(): Promise<void> {
  return synthLoading ?? Promise.resolve()
}

/**
 * Starts audio on the first click, tap or key press. Until then playSound does nothing, so no
 * sound is ever queued up and blurted out later.
 */
export function installSoundUnlock(): () => void {
  if (typeof window === 'undefined') return () => {}
  const events = ['pointerdown', 'keydown', 'touchend', 'click'] as const
  const remove = () => events.forEach((name) => window.removeEventListener(name, unlock, true))
  function unlock() {
    if (muted) return
    const ctx = primeAudio()
    if (!ctx || ctx.state === 'running') return remove()
    ctx.resume().then(() => {
      if (ctx.state === 'running') remove()
    }, () => {})
  }
  events.forEach((name) => window.addEventListener(name, unlock, true))
  return remove
}

// ---------------------------------------------------------------------------------------------
// Playing

/** Plays a named sound if audio is unlocked, unmuted, visible, and not throttled. */
export function playSound(name: SoundName, options: PlayOptions = {}): void {
  if (muted || !context || !master || !synth) return
  if (typeof document !== 'undefined' && document.hidden) return
  if (context.state === 'suspended') void context.resume().catch(() => {})
  if (context.state !== 'running') return

  const nowMs = performance.now()
  const last = lastPlayed.get(name)
  if (last !== undefined && nowMs - last < THROTTLE_MS[name]) return

  const now = context.currentTime
  voiceEnds = voiceEnds.filter((end) => end > now)
  if (voiceEnds.length >= MAX_VOICES) return

  lastPlayed.set(name, nowMs)
  try {
    voiceEnds.push(now + synth.renderSound(context, master, name, options))
  } catch {
    // A sound must never break the game.
  }
}

/**
 * Plays `name` each time `key` changes to a new non-null value. Repeating a key (re-renders,
 * StrictMode, a phase that comes back) stays silent.
 */
export function useSoundCue(key: string | null, name: SoundName, options?: PlayOptions): void {
  const last = useRef<string | null>(null)
  const step = options?.step
  useEffect(() => {
    if (key === null || key === last.current) return
    last.current = key
    playSound(name, step === undefined ? undefined : { step })
  }, [key, name, step])
}

/** Test-only: forget the audio context and throttle history (the loaded synth is kept). */
export function resetSoundForTests(): void {
  context = null
  master = null
  voiceEnds = []
  lastPlayed.clear()
  muted = readMuted()
}
