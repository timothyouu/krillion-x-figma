import { useEffect, useRef, useState } from 'react'
import { getLeaderboard } from '../../lib/api'
import { gameSlug } from '../../lib/supabase'
import { toApiError, type ApiErrorCode } from '../../lib/errors'
import { reconcileBoard, type LeaderboardBoard } from './reconcileBoard'

export const LEADERBOARD_POLL_MS = 3000
/** Hidden tabs keep polling, just slower: a screen-shared board can report "hidden" while still on screen. */
export const LEADERBOARD_HIDDEN_POLL_MS = 15000

export interface LeaderboardState {
  data: LeaderboardBoard | null
  error: ApiErrorCode | null
}

/** Polls get_leaderboard every 3 s (no Realtime, see specs.md 10); every 15 s while the tab is hidden. */
export function useLeaderboard(limit = 25): LeaderboardState {
  const [state, setState] = useState<LeaderboardState>({ data: null, error: null })
  const last = useRef(state)

  useEffect(() => {
    let cancelled = false
    let timer: number | undefined
    let inFlight = false

    const publish = (next: LeaderboardState) => {
      last.current = next
      setState(next)
    }

    const nextDelay = () =>
      document.visibilityState === 'hidden' ? LEADERBOARD_HIDDEN_POLL_MS : LEADERBOARD_POLL_MS

    const poll = async () => {
      // One request at a time; a running poll schedules the next one itself.
      if (inFlight) return
      inFlight = true
      timer = undefined
      try {
        // Supabase attaches the current session to the RPC when a player is signed in.
        const response = await getLeaderboard(gameSlug(), limit)
        if (!cancelled) {
          const previous = last.current
          const data = reconcileBoard(previous.data, response)
          if (data !== previous.data || previous.error !== null) publish({ data, error: null })
        }
      } catch (err) {
        if (!cancelled) {
          const error = toApiError(err).code
          if (last.current.error !== error) publish({ data: last.current.data, error })
        }
      } finally {
        inFlight = false
      }
      if (!cancelled) timer = window.setTimeout(poll, nextDelay())
    }

    // Coming back to the tab refreshes right away instead of waiting out the slow interval.
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || cancelled || inFlight) return
      if (timer !== undefined) window.clearTimeout(timer)
      void poll()
    }

    void poll()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      if (timer !== undefined) window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [limit])

  return state
}
