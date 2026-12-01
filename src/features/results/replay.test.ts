import { describe, expect, it } from 'vitest'
import { sinkDurationMs } from '../dive/diveMotion'
import {
  REPLAY_HOLD_MS,
  REPLAY_MISS_MS,
  REPLAY_REDUCED_STEP_MS,
  initialReplay,
  phaseDurationMs,
  replayReducer,
  replayShowsRound,
  type ReplayAction,
  type ReplayState,
} from './replay'

const run = (actions: ReplayAction[], start: ReplayState = initialReplay()): ReplayState =>
  actions.reduce((state, action) => replayReducer(state, action, 5), start)

const play = (reduced = false): ReplayAction => ({ type: 'toggle', reduced })
const next = (reduced = false): ReplayAction => ({ type: 'advance', reduced })

describe('replayReducer', () => {
  it('walks zoom -> drop -> hold for each round, then zooms back out', () => {
    let state = run([play()])
    const seen: string[] = []
    while (state.status === 'playing') {
      seen.push(`${state.round}:${state.phase}`)
      state = replayReducer(state, next(), 5)
    }
    expect(seen.slice(0, 4)).toEqual(['1:zoom', '1:drop', '1:hold', '2:zoom'])
    expect(seen.at(-1)).toBe('5:outro')
    expect(seen).toHaveLength(5 * 3 + 1)
    expect(state).toMatchObject({ status: 'idle', round: 1 })
  })

  it('reduced motion only holds each round and stops after round 5 without an outro', () => {
    let state = run([play(true)])
    const seen: string[] = []
    while (state.status === 'playing') {
      seen.push(`${state.round}:${state.phase}`)
      state = replayReducer(state, next(true), 5)
    }
    expect(seen).toEqual(['1:hold', '2:hold', '3:hold', '4:hold', '5:hold'])
    expect(state.status).toBe('idle')
  })

  it('pauses and resumes on the same step', () => {
    const playing = run([play(), next()])
    const paused = replayReducer(playing, play(), 5)
    expect(paused).toMatchObject({ status: 'paused', round: 1, phase: 'drop', step: playing.step })
    const resumed = replayReducer(paused, play(), 5)
    expect(resumed).toMatchObject({ status: 'playing', phase: 'drop', step: playing.step })
  })

  it('ignores advance while paused or idle', () => {
    const paused = run([play(), play()])
    expect(replayReducer(paused, next(), 5)).toBe(paused)
    expect(replayReducer(initialReplay(), next(), 5)).toEqual(initialReplay())
  })

  it('round selection jumps and keeps playing', () => {
    const state = run([play(), next(), { type: 'select', round: 4, reduced: false }])
    expect(state).toMatchObject({ status: 'playing', round: 4, phase: 'zoom' })
  })

  it('round selection while stopped cues that round settled; Play replays it from the top', () => {
    const cued = run([{ type: 'select', round: 3, reduced: false }])
    expect(cued).toMatchObject({ status: 'cued', round: 3, phase: 'hold' })
    expect(replayShowsRound(cued)).toBe(true)
    expect(replayReducer(cued, play(), 5)).toMatchObject({ status: 'playing', round: 3, phase: 'zoom' })
  })

  it('clamps selected rounds', () => {
    expect(run([{ type: 'select', round: 9, reduced: false }]).round).toBe(5)
    expect(run([{ type: 'select', round: -2, reduced: false }]).round).toBe(1)
  })

  it('skip stops and returns to the overview from any state', () => {
    const skipped = run([play(), next(), { type: 'skip' }])
    expect(skipped.status).toBe('idle')
    expect(replayShowsRound(skipped)).toBe(false)
    const fromPaused = run([play(), play(), { type: 'skip' }])
    expect(fromPaused.status).toBe('idle')
  })

  it('plays from round 1 again after a skip', () => {
    const skipped = run([play(), { type: 'select', round: 3, reduced: false }, { type: 'skip' }])
    expect(skipped.round).toBe(1)
    expect(replayReducer(skipped, play(), 5).round).toBe(1)
  })

  it('bumps the step on every visible change so timers restart', () => {
    const a = run([play()])
    const b = replayReducer(a, next(), 5)
    const c = replayReducer(b, { type: 'select', round: 2, reduced: false }, 5)
    expect(new Set([a.step, b.step, c.step]).size).toBe(3)
  })
})

describe('phaseDurationMs', () => {
  it('uses the reveal sink timing for drops and a short beat for misses', () => {
    expect(phaseDurationMs('drop', 'rare', false)).toBe(sinkDurationMs('rare'))
    expect(phaseDurationMs('drop', null, false)).toBe(REPLAY_MISS_MS)
    expect(phaseDurationMs('hold', 'rare', false)).toBe(REPLAY_HOLD_MS)
  })

  it('steps every 1.6 s in reduced motion', () => {
    expect(phaseDurationMs('hold', 'figillion', true)).toBe(REPLAY_REDUCED_STEP_MS)
  })
})
