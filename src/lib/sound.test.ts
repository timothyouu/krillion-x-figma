import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STORAGE_KEY, installSoundUnlock, isMuted, playSound, resetSoundForTests, setMuted } from './sound'

const param = () => ({ value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() })
const node = () => ({ connect: vi.fn((next: unknown) => next) })

let contexts: FakeAudioContext[] = []

class FakeAudioContext {
  state: AudioContextState = 'running'
  currentTime = 0
  sampleRate = 8000
  destination = node()
  oscillators = 0
  constructor() {
    contexts.push(this)
  }
  resume = vi.fn(async () => { this.state = 'running' })
  createGain() {
    return { ...node(), gain: param() }
  }
  createOscillator() {
    this.oscillators += 1
    return { ...node(), type: 'sine', frequency: param(), start: vi.fn(), stop: vi.fn() }
  }
  createBiquadFilter() {
    return { ...node(), type: 'lowpass', Q: param(), frequency: param() }
  }
  createBufferSource() {
    return { ...node(), buffer: null, start: vi.fn(), stop: vi.fn() }
  }
  createBuffer(_channels: number, length: number) {
    return { sampleRate: this.sampleRate, getChannelData: () => new Float32Array(length) }
  }
}

let removeUnlock: () => void = () => {}

beforeEach(() => {
  contexts = []
  window.localStorage.clear()
  vi.stubGlobal('AudioContext', FakeAudioContext)
  resetSoundForTests()
  removeUnlock = installSoundUnlock()
})

afterEach(() => {
  removeUnlock()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function gesture() {
  window.dispatchEvent(new Event('pointerdown'))
  await vi.dynamicImportSettled()
}

describe('sound effects', () => {
  it('stays silent and creates no audio before the first user gesture', () => {
    playSound('stamp')
    expect(contexts).toHaveLength(0)
  })

  it('starts audio on the first gesture and plays after that', async () => {
    await gesture()
    expect(contexts).toHaveLength(1)
    playSound('stamp')
    expect(contexts[0]!.oscillators).toBeGreaterThan(0)
  })

  it('throttles the same sound so rapid repeats do not stack', async () => {
    await gesture()
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'Date'] })
    const context = contexts[0]!
    playSound('suggest')
    const once = context.oscillators
    playSound('suggest')
    playSound('suggest')
    expect(context.oscillators).toBe(once)
    vi.advanceTimersByTime(200)
    playSound('suggest')
    expect(context.oscillators).toBe(once * 2)
  })

  it('lets different sounds play back to back', async () => {
    await gesture()
    const context = contexts[0]!
    playSound('tierPop', { step: 0 })
    const one = context.oscillators
    playSound('sparkle', { step: 1 })
    expect(context.oscillators).toBeGreaterThan(one)
  })

  it('saves mute in localStorage and plays nothing while muted', async () => {
    await gesture()
    setMuted(true)
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('1')
    playSound('highFive')
    expect(contexts[0]!.oscillators).toBe(0)

    resetSoundForTests()
    expect(isMuted()).toBe(true)
    setMuted(false)
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('0')
  })

  it('does not create audio on a gesture while muted', async () => {
    setMuted(true)
    await gesture()
    expect(contexts).toHaveLength(0)
  })

  it('is a no-op where Web Audio is missing', async () => {
    vi.stubGlobal('AudioContext', undefined)
    resetSoundForTests()
    await gesture()
    expect(() => playSound('stamp')).not.toThrow()
  })
})
