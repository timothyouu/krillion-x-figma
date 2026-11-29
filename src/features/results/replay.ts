import { sinkDurationMs } from '../dive/diveMotion'
import type { TierKey } from '../../lib/types'

// Descent replay on the Zoom to fit board. Each round runs zoom -> drop -> hold; after the last
// round an outro zooms back to fit. Reduced motion only holds each round (no zoom, no drop).

export type ReplayStatus = 'idle' | 'cued' | 'playing' | 'paused'
export type ReplayPhase = 'zoom' | 'drop' | 'hold' | 'outro'

export interface ReplayState {
  status: ReplayStatus
  /** 1-based round shown (or next to play). */
  round: number
  phase: ReplayPhase
  /** Increments whenever the visible step changes, so timers and animations restart. */
  step: number
}

export type ReplayAction =
  | { type: 'toggle'; reduced: boolean }
  | { type: 'select'; round: number; reduced: boolean }
  | { type: 'advance'; reduced: boolean }
  | { type: 'skip' }

export const REPLAY_ZOOM_MS = 450
export const REPLAY_HOLD_MS = 900
export const REPLAY_MISS_MS = 480
export const REPLAY_OUTRO_MS = 600
export const REPLAY_REDUCED_STEP_MS = 1600

export function initialReplay(): ReplayState {
  return { status: 'idle', round: 1, phase: 'zoom', step: 0 }
}

function firstPhase(reduced: boolean): ReplayPhase {
  return reduced ? 'hold' : 'zoom'
}

function nextStep(state: ReplayState, patch: Partial<ReplayState>): ReplayState {
  return { ...state, ...patch, step: state.step + 1 }
}

function advance(state: ReplayState, roundCount: number, reduced: boolean): ReplayState {
  if (state.phase === 'outro') return nextStep(state, { status: 'idle', round: 1, phase: 'zoom' })
  if (!reduced && state.phase === 'zoom') return nextStep(state, { phase: 'drop' })
  if (!reduced && state.phase === 'drop') return nextStep(state, { phase: 'hold' })
  if (state.round < roundCount) return nextStep(state, { round: state.round + 1, phase: firstPhase(reduced) })
  return reduced
    ? nextStep(state, { status: 'idle', round: 1, phase: 'zoom' })
    : nextStep(state, { phase: 'outro' })
}

function clampRound(round: number, roundCount: number): number {
  return Math.min(Math.max(1, Math.round(round)), Math.max(1, roundCount))
}

export function replayReducer(state: ReplayState, action: ReplayAction, roundCount: number): ReplayState {
  switch (action.type) {
    case 'toggle':
      if (state.status === 'playing') return { ...state, status: 'paused' }
      if (state.status === 'paused') return { ...state, status: 'playing' }
      return nextStep(state, { status: 'playing', phase: firstPhase(action.reduced) })
    case 'select': {
      const round = clampRound(action.round, roundCount)
      if (state.status === 'playing') return nextStep(state, { round, phase: firstPhase(action.reduced) })
      // Not playing: show that round settled; Play then replays it from the top.
      return nextStep(state, { status: 'cued', round, phase: 'hold' })
    }
    case 'advance':
      return state.status === 'playing' ? advance(state, roundCount, action.reduced) : state
    case 'skip':
      // Skip ends the replay: the next Play starts again from round 1.
      return state.status === 'idle' ? state : nextStep(state, { status: 'idle', round: 1, phase: 'zoom' })
  }
}

/** How long the current phase lasts while playing. */
export function phaseDurationMs(phase: ReplayPhase, tier: TierKey | null, reduced: boolean): number {
  if (reduced) return REPLAY_REDUCED_STEP_MS
  if (phase === 'zoom') return REPLAY_ZOOM_MS
  if (phase === 'drop') return tier ? sinkDurationMs(tier) : REPLAY_MISS_MS
  if (phase === 'outro') return REPLAY_OUTRO_MS
  return REPLAY_HOLD_MS
}

/** The replay owns the board camera while a round is on screen (not idle, not zooming back out). */
export function replayShowsRound(state: ReplayState): boolean {
  return state.status !== 'idle' && state.phase !== 'outro'
}
