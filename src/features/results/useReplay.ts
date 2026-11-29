import { useCallback, useEffect, useReducer, useRef, type RefObject } from 'react'
import type { RoundEntry } from './roundEntry'
import { initialReplay, phaseDurationMs, replayReducer, type ReplayAction, type ReplayState } from './replay'

export interface ReplayControls {
  state: ReplayState
  toggle: () => void
  select: (round: number) => void
  skip: () => void
}

function getAnimations(root: HTMLElement | null): Animation[] {
  if (!root || typeof root.getAnimations !== 'function') return []
  return root.getAnimations({ subtree: true })
}

/**
 * Runs the descent replay: a pausable step timer over the pure reducer. Pause also freezes every
 * running animation under `motionRoot` (the board camera's CSS transition and the track's WAAPI
 * drop) and resumes exactly those on Play.
 */
export function useReplay(entries: readonly RoundEntry[], reduced: boolean, motionRoot: RefObject<HTMLElement | null>): ReplayControls {
  const roundCount = entries.length
  const [state, dispatch] = useReducer(
    (current: ReplayState, action: ReplayAction) => replayReducer(current, action, roundCount),
    undefined,
    initialReplay,
  )
  const elapsed = useRef({ step: -1, ms: 0 })
  const frozen = useRef<Animation[]>([])

  useEffect(() => {
    if (state.status !== 'playing') return
    if (elapsed.current.step !== state.step) elapsed.current = { step: state.step, ms: 0 }
    const tier = entries[state.round - 1]?.tier?.key ?? null
    const remaining = Math.max(0, phaseDurationMs(state.phase, tier, reduced) - elapsed.current.ms)
    const startedAt = performance.now()
    const step = state.step
    const timer = window.setTimeout(() => dispatch({ type: 'advance', reduced }), remaining)
    return () => {
      window.clearTimeout(timer)
      if (elapsed.current.step === step) elapsed.current.ms += performance.now() - startedAt
    }
  }, [state.status, state.step, state.phase, state.round, entries, reduced])

  useEffect(() => {
    if (state.status === 'paused') {
      frozen.current = getAnimations(motionRoot.current).filter((animation) => animation.playState === 'running')
      frozen.current.forEach((animation) => animation.pause())
      return
    }
    // Leaving pause (resume, skip or a new round): release whatever we froze. Owners cancel or
    // replace their own animations when the step changes.
    const list = frozen.current
    frozen.current = []
    list.forEach((animation) => {
      if (animation.playState === 'paused') animation.play()
    })
  }, [state.status, motionRoot])

  const toggle = useCallback(() => dispatch({ type: 'toggle', reduced }), [reduced])
  const select = useCallback((round: number) => dispatch({ type: 'select', round, reduced }), [reduced])
  const skip = useCallback(() => dispatch({ type: 'skip' }), [])
  return { state, toggle, select, skip }
}
