import { DEFAULT_FIGPAL } from '../../lib/figpals'
import type { PlayerDraft } from '../../lib/playerDraft'
import type { LeaderboardMe, LeaderboardRow } from '../../lib/types'

// "Is me / where am I" on the leaderboard. get_leaderboard's `me` carries no name or row id, so
// a row is the player's when rank, score and this device's draft name all agree.

export const LEADERBOARD_WINDOW_SIZE = 25
export const PINNED_KEY = 'pinned-me'

export function rowKey(row: LeaderboardRow, index: number): string {
  return row.row_id ?? 'index-' + index
}

export function isMeRow(row: LeaderboardRow, me: LeaderboardMe | null, myName: string): boolean {
  return Boolean(me && me.rank === row.rank && me.score === row.score && row.display_name === myName)
}

export interface MeLocation {
  /** Key of the element holding the player's selection: a ranked row, the pinned row, or none. */
  key: string | null
  /** Index of the matched ranked row, or -1. */
  index: number
  /** The player ranks below the visible window and gets a pinned row after the list. */
  pinned: boolean
  /** Players ranked strictly ahead of you who are not shown ("⋯ N more ahead of you"). Exact with ties. */
  hiddenBetween: number
}

const NOWHERE: MeLocation = { key: null, index: -1, pinned: false, hiddenBetween: 0 }

export function locateMe(rows: readonly LeaderboardRow[], me: LeaderboardMe | null, myName: string): MeLocation {
  if (!me) return NOWHERE
  const index = rows.findIndex((row) => isMeRow(row, me, myName))
  const matched = rows[index]
  if (matched) return { key: rowKey(matched, index), index, pinned: false, hiddenBetween: 0 }
  const lastRank = rows.reduce((max, row) => Math.max(max, row.rank), 0)
  const tiedAtCutoff = rows.length >= LEADERBOARD_WINDOW_SIZE && me.rank === lastRank
  if (me.rank <= lastRank && !tiedAtCutoff) return NOWHERE
  // get_leaderboard ranks with SQL rank(): tied players share a rank and the next rank skips, so
  // me.rank - 1 is exactly how many players are strictly ahead. Subtract the ones already shown.
  const shownAhead = rows.filter((row) => row.rank < me.rank).length
  return { key: PINNED_KEY, index: -1, pinned: true, hiddenBetween: Math.max(0, me.rank - 1 - shownAhead) }
}

/** The player's own row below the window, named and drawn from this device's draft. */
export function pinnedRow(me: LeaderboardMe, draft: PlayerDraft): LeaderboardRow {
  return {
    row_id: PINNED_KEY,
    rank: me.rank,
    display_name: draft.name.trim() || 'you',
    figpal_slug: draft.figpal ?? DEFAULT_FIGPAL,
    score: me.score,
    depth_m: me.depth_m,
    rounds_done: me.rounds_done,
    finished: me.finished,
  }
}
