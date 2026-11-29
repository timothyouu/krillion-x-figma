import { describe, expect, it } from 'vitest'
import { DEFAULT_FIGPAL } from '../../lib/figpals'
import type { LeaderboardMe, LeaderboardRow } from '../../lib/types'
import { PINNED_KEY, isMeRow, locateMe, pinnedRow, rowKey } from './meWindow'

const row = (rank: number, name: string, score: number, id?: string): LeaderboardRow => ({
  row_id: id,
  rank,
  display_name: name,
  figpal_slug: 'figgy',
  score,
  depth_m: score * 10,
  rounds_done: 5,
  finished: true,
})

const me = (rank: number, score: number): LeaderboardMe => ({ rank, score, depth_m: score * 10, rounds_done: 5, finished: true })

const rows = [row(1, 'Ada', 400, 'a'), row(2, 'Bo', 300, 'b'), row(3, 'Cy', 200, 'c')]

describe('isMeRow', () => {
  it('needs rank, score and the draft name to agree', () => {
    expect(isMeRow(rows[1]!, me(2, 300), 'Bo')).toBe(true)
    expect(isMeRow(rows[1]!, me(2, 301), 'Bo')).toBe(false)
    expect(isMeRow(rows[1]!, me(2, 300), 'Ada')).toBe(false)
    expect(isMeRow(rows[1]!, null, 'Bo')).toBe(false)
  })
})

describe('locateMe', () => {
  it('finds the matched row by its stable key', () => {
    expect(locateMe(rows, me(2, 300), 'Bo')).toEqual({ key: 'b', index: 1, pinned: false, hiddenBetween: 0 })
  })

  it('falls back to an index key without row ids', () => {
    const plain = rows.map((r) => ({ ...r, row_id: undefined }))
    expect(locateMe(plain, me(3, 200), 'Cy').key).toBe(rowKey(plain[2]!, 2))
  })

  it('pins the player below the window with the count of hidden ranks', () => {
    expect(locateMe(rows, me(40, 20), 'Zed')).toEqual({ key: PINNED_KEY, index: -1, pinned: true, hiddenBetween: 36 })
    expect(locateMe(rows, me(4, 20), 'Zed').hiddenBetween).toBe(0)
  })

  it('counts hidden players exactly when ranks are tied', () => {
    const tied = [1, 2, 2, 2].map((rank, i) => ({ ...rows[0]!, row_id: 'tie-' + i, rank, display_name: 'P' + i }))
    // rank 9 means 8 players are ahead; 4 of them are shown.
    expect(locateMe(tied, me(9, 10), 'Zed').hiddenBetween).toBe(4)
    // Immediately after the last shown rank: nobody hidden ahead.
    expect(locateMe(tied, me(5, 10), 'Zed').hiddenBetween).toBe(0)
  })

  it('pins a player omitted by the cutoff who ties the last visible rank', () => {
    const top = Array.from({ length: 25 }, (_, i) => row(Math.min(i + 1, 24), 'P' + i, 100))
    expect(locateMe(top, me(24, 100), 'Zed')).toEqual({ key: PINNED_KEY, index: -1, pinned: true, hiddenBetween: 0 })
  })

  it('selects nothing when the rank is inside the window but no row matches', () => {
    expect(locateMe(rows, me(2, 300), 'Someone else')).toEqual({ key: null, index: -1, pinned: false, hiddenBetween: 0 })
  })

  it('selects nothing without me', () => {
    expect(locateMe(rows, null, 'Bo').key).toBeNull()
  })

  it('pins against an empty list', () => {
    expect(locateMe([], me(1, 0), 'Ada')).toMatchObject({ pinned: true, hiddenBetween: 0 })
  })
})

describe('pinnedRow', () => {
  it('builds the row from me plus the draft name and FigPal', () => {
    const pinned = pinnedRow(me(40, 20), { name: ' Zed ', figpal: 'duck' })
    expect(pinned).toMatchObject({ row_id: PINNED_KEY, rank: 40, display_name: 'Zed', figpal_slug: 'duck', score: 20, depth_m: 200 })
  })

  it('falls back to the default FigPal and a neutral name', () => {
    const pinned = pinnedRow(me(40, 20), { name: '', figpal: null })
    expect(pinned.figpal_slug).toBe(DEFAULT_FIGPAL)
    expect(pinned.display_name).toBe('you')
  })
})
