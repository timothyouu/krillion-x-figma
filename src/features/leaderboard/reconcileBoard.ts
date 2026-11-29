import type { LeaderboardMe, LeaderboardResponse, LeaderboardRow } from '../../lib/types'
import { rowKey } from './meWindow'

/** The board displays rankings and counts. The server timestamp changes on every poll. */
export type LeaderboardBoard = Omit<LeaderboardResponse, 'server_now'>

function sameProgress(before: LeaderboardMe, after: LeaderboardMe): boolean {
  return before.rank === after.rank && before.score === after.score &&
    before.depth_m === after.depth_m && before.rounds_done === after.rounds_done &&
    before.finished === after.finished
}

function sameRow(before: LeaderboardRow, after: LeaderboardRow): boolean {
  return before.row_id === after.row_id && before.display_name === after.display_name &&
    before.figpal_slug === after.figpal_slug && sameProgress(before, after)
}

/** Keep the old list and row objects wherever the visible values agree. */
export function reconcileBoard(previous: LeaderboardBoard | null, next: LeaderboardResponse): LeaderboardBoard {
  const { total_players, finished, diving, me } = next
  if (!previous) return { rows: next.rows, total_players, finished, diving, me }

  const sameRows = next.rows.length === previous.rows.length && next.rows.every((row, index) => {
    const before = previous.rows[index]
    return before !== undefined && sameRow(before, row)
  })
  const sameMe = previous.me === me || (previous.me !== null && me !== null && sameProgress(previous.me, me))
  if (sameRows && sameMe && previous.total_players === total_players &&
      previous.finished === finished && previous.diving === diving) return previous

  let rows = previous.rows
  if (!sameRows) {
    const previousRows = new Map(previous.rows.map((row, index) => [rowKey(row, index), row]))
    rows = next.rows.map((row, index) => {
      const before = previousRows.get(rowKey(row, index))
      return before && sameRow(before, row) ? before : row
    })
  }
  return {
    rows,
    me: sameMe ? previous.me : me,
    total_players,
    finished,
    diving,
  }
}
