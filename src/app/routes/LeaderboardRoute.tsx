import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { BoardLink } from '../../components/BoardLink'
import { FigPalStage } from '../../components/FigPalStage'
import { LeaderboardRow } from '../../components/LeaderboardRow'
import { SoundToggle } from '../../components/SoundToggle'
import { Stamp } from '../../components/Stamp'
import { usePrefersReducedMotion } from '../../components/usePrefersReducedMotion'
import { loadDraft, type PlayerDraft } from '../../lib/playerDraft'
import { LEADERBOARD_WINDOW_SIZE, PINNED_KEY, locateMe, pinnedRow, rowKey, type MeLocation } from '../../features/leaderboard/meWindow'
import { useLeaderboard } from '../../features/leaderboard/useLeaderboard'
import { describeError } from '../../lib/errors'
import { flySelection, type Box, type Flight } from '../../lib/motion/flySelection'
import { canAnimate, prefersReducedMotion } from '../../lib/motion/reducedMotion'
import { playSound } from '../../lib/sound'
import type { LeaderboardBoard } from '../../features/leaderboard/reconcileBoard'

const ROUND_COUNT = 5

/** Screen-share board: top 25, polled every 3 s. */
export function LeaderboardRoute() {
  const { data, error } = useLeaderboard(LEADERBOARD_WINDOW_SIZE)
  // get_leaderboard's "me" has no name; match it to the name and FigPal this device joined with.
  const [draft] = useState(loadDraft)

  return (
    <main className="mx-auto flex w-full max-w-[1200px] flex-col gap-8 px-4 py-8 sm:px-8 sm:py-10">
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div className="flex items-center gap-5">
          <Stamp kind="star" size={64} rotate={-10} className="hidden sm:block" />
          <div>
            <h1 className="font-mono text-[40px] leading-none tracking-[0.02em] sm:text-[56px]">
              Leaderboard
            </h1>
            <p className="mt-2 text-[20px] text-ink-soft sm:text-[24px]">FIGILLION · Deepest on the board</p>
          </div>
        </div>
        <nav aria-label="Board navigation" className="flex flex-wrap items-center gap-2">
          <BoardLink to="/">Home</BoardLink>
          {data?.me?.finished ? <BoardLink to="/results">Your results</BoardLink> : null}
          <SoundToggle />
        </nav>
      </header>

      {data ? <Counts data={data} /> : !error ? <p role="status">Counting players…</p> : null}

      {error ? (
        <p role="status" className="w-fit rounded-tag border border-line bg-paper px-3 py-2 text-[15px] text-ink-soft">
          {describeError(error).title}. Retrying every 3 seconds{data ? '; showing the last board.' : '.'}
        </p>
      ) : null}

      {data && data.rows.length === 0 ? (
        <section className="flex flex-col items-center gap-6 py-16 text-center">
          <FigPalStage slug="rock" width={120} glow={false} />
          <p className="font-mono text-[28px] sm:text-[36px]">Nobody has panned yet.</p>
          <p className="text-[18px] text-ink-soft">Open the game link and be the first name on the board.</p>
        </section>
      ) : null}

      {data && (data.rows.length > 0 || data.me) ? (
        <RankedRows rows={data.rows} me={data.me} draft={draft} />
      ) : null}

      <footer className="font-mono text-[12px] uppercase text-mute">updates every 3 seconds</footer>
    </main>
  )
}

interface DocBox {
  key: string
  left: number
  top: number
  width: number
  height: number
}

const CARRY_MS = 560

/** Page-coordinate rect, so a later flight still starts in the right place after scrolling. */
function docBox(key: string, element: HTMLElement): DocBox {
  const rect = element.getBoundingClientRect()
  return { key, left: rect.left + window.scrollX, top: rect.top + window.scrollY, width: rect.width, height: rect.height }
}

function viewportBox(box: DocBox): Box {
  return { left: box.left - window.scrollX, top: box.top - window.scrollY, width: box.width, height: box.height }
}

function pulseHandles(row: HTMLElement): void {
  if (prefersReducedMotion()) return
  row.querySelectorAll('.lb-selection__handle').forEach((handle) => {
    if (!canAnimate(handle)) return
    handle.animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.9)', offset: 0.4 }, { transform: 'scale(1)' }],
      { duration: 520, delay: 280, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
    )
  })
}

/**
 * Keeps the player's selection attached to their row element. When that element changes (a new
 * matched row, or entering the ranking from the pinned row), the selection flies from the old rect
 * to the new one and the in-row frame appears after landing.
 */
function useCarriedSelection(where: MeLocation, elements: Map<string, HTMLLIElement>): boolean {
  const last = useRef<DocBox | null>(null)
  const flight = useRef<Flight | null>(null)
  const [flying, setFlying] = useState(false)

  useLayoutEffect(() => {
    const element = where.key ? elements.get(where.key) : undefined
    const previous = last.current
    const next = where.key && element ? docBox(where.key, element) : null
    last.current = next
    if (!previous || !next || previous.key === next.key) return
    flight.current?.cancel()
    const current = flySelection(viewportBox(previous), viewportBox(next), { duration: CARRY_MS, lift: 14 })
    flight.current = current
    setFlying(true)
    void current.finished.then(() => {
      if (flight.current !== current) return
      flight.current = null
      setFlying(false)
    })
  }, [where, elements])

  useEffect(() => () => flight.current?.cancel(), [])
  return flying
}

const RankedRows = memo(function RankedRows({ rows, me, draft }: Pick<LeaderboardBoard, 'rows' | 'me'> & { draft: PlayerDraft }) {
  const list = useRef<HTMLOListElement>(null)
  const previous = useRef(new Map<HTMLElement, number>())
  const elements = useRef(new Map<string, HTMLLIElement>()).current
  const reducedMotion = usePrefersReducedMotion()
  const where = useMemo(() => locateMe(rows, me, draft.name), [rows, me, draft.name])
  const pinned = useMemo(() => where.pinned && me ? pinnedRow(me, draft) : null, [where.pinned, me, draft])
  // Declared before the FLIP effect so it reads resting rects before rows start gliding.
  const flying = useCarriedSelection(where, elements)

  const keepElement = useCallback((key: string, element: HTMLLIElement | null) => {
    if (element) elements.set(key, element)
    else elements.delete(key)
  }, [elements])

  const findMe = () => {
    const element = where.key ? elements.get(where.key) : undefined
    if (!element) return
    element.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    element.focus({ preventScroll: true })
    pulseHandles(element)
  }

  useLayoutEffect(() => {
    if (!list.current) return

    // Read every resting position before applying any row transforms.
    const positions = new Map(Array.from(list.current.children, (child) => {
      const row = child as HTMLElement
      return [row, row.offsetTop]
    }))
    const before = previous.current
    previous.current = positions
    // One light ping per poll when any ranked row changed place (not on the first load).
    for (const [row, top] of positions) {
      const oldTop = before.get(row)
      if (oldTop !== undefined && oldTop !== top) {
        playSound('leaderboard')
        break
      }
    }
    if (reducedMotion) return

    const animations: Animation[] = []
    for (const [row, top] of positions) {
      const oldTop = before.get(row)
      if (oldTop === undefined || oldTop === top || !row.animate) continue
      animations.push(row.animate(
        [{ transform: 'translateY(' + (oldTop - top) + 'px)' }, { transform: 'translateY(0)' }],
        { duration: 340, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
      ))
    }
    return () => animations.forEach((animation) => animation.cancel())
  }, [rows, reducedMotion])

  return (
    <div className="flex flex-col gap-3">
      {where.key ? (
        <button
          type="button"
          onClick={findMe}
          className="min-h-11 w-fit self-end rounded-button border border-select bg-paper px-4 font-mono text-[16px] uppercase leading-none text-ink hover:bg-select-ice"
        >
          Find me
        </button>
      ) : null}
      {rows.length > 0 ? (
        <ol ref={list} className="relative flex flex-col gap-2" aria-label="Leaderboard">
          {rows.map((row, index) => {
            const key = rowKey(row, index)
            const isMe = key === where.key
            return (
              <LeaderboardRow
                key={row.row_id ?? index}
                row={row}
                roundCount={ROUND_COUNT}
                isMe={isMe}
                selectionHidden={isMe && flying}
                rowKey={key}
                keepElement={keepElement}
              />
            )
          })}
        </ol>
      ) : null}
      {pinned ? (
        <div className="flex flex-col gap-2">
          {where.hiddenBetween > 0 ? (
            <p className="py-1 text-center font-mono text-[16px] text-mute">⋯ {where.hiddenBetween} more ahead of you</p>
          ) : null}
          <ol aria-label="Your position" className="flex flex-col">
            <LeaderboardRow
              row={pinned}
              roundCount={ROUND_COUNT}
              isMe
              selectionHidden={flying}
              rowKey={PINNED_KEY}
              keepElement={keepElement}
            />
          </ol>
        </div>
      ) : null}
    </div>
  )
})

function Counts({ data }: { data: LeaderboardBoard }) {
  return (
    <dl className="flex flex-wrap gap-2" aria-live="polite">
      <Count label="players" value={data.total_players} />
      <Count label="zoomed out" value={data.finished} />
      <Count label="still panning" value={data.diving} live />
    </dl>
  )
}

function Count({ label, value, live = false }: { label: string; value: number; live?: boolean }) {
  return (
    <div className="flex flex-col gap-[5px]">
      <dt className="flex w-fit items-center gap-1.5 rounded-tag border border-line bg-paper px-2.5 py-[5px] text-[15px] font-medium leading-none">
        {live ? <span className="size-2 rounded-full bg-select animate-live" aria-hidden /> : null}
        {label}
      </dt>
      <dd className="min-w-[120px] border border-line bg-paper px-4 py-2 font-mono text-[32px] leading-none tabular sm:text-[40px]">
        {value}
      </dd>
    </div>
  )
}
