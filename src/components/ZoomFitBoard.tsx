import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from 'react'
import { REPLAY_OUTRO_MS, REPLAY_ZOOM_MS, replayShowsRound } from '../features/results/replay'
import type { RoundEntry } from '../features/results/roundEntry'
import { useReplay } from '../features/results/useReplay'
import {
  boardLayout,
  fitTransform,
  focusTransform,
  transformCss,
  type Rect,
  type Size,
  type ZoomTransform,
} from '../features/results/zoomFit'
import { prefersReducedMotion } from '../lib/motion/reducedMotion'
import { formatDepth } from '../lib/tiers'
import { FigButton } from './FigButton'
import { Nametag } from './Nametag'
import { REPLAY_TRACK_WIDTH, ReplayTrack } from './ReplayTrack'
import { Stamp } from './Stamp'
import { usePrefersReducedMotion } from './usePrefersReducedMotion'
import { playSound } from '../lib/sound'
import '../features/results/results-motion.css'

const ENTRY_ZOOM = 1.4
const INTRO_ZOOM = 2
const INTRO_MS = 900
/** Below this viewport width the replay track sits under the board instead of over it. */
const NARROW_VIEWPORT = 460

type Intro = 'start' | 'run' | 'done'

interface ZoomFitBoardProps {
  entries: readonly RoundEntry[]
  /** The open dive-log entry, shared with the Pan log. */
  selectedRound: number | null
  onSelectRound: (round: number | null) => void
  /** Arrived from a run: play the pull-back from the last frame. */
  surfacing: boolean
  panelId: string
  /**
   * False while the open entry was opened from the Pan log, which shows it inline: the board still
   * zooms to the frame, but its own panel keeps its height so nothing above the log moves.
   */
  showSelectedEntry?: boolean
}

function useElementSize(ref: RefObject<HTMLElement | null>): Size {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const updateSize = (width: number, height: number) => {
      setSize((previous) => (previous.width === width && previous.height === height ? previous : { width, height }))
    }
    if (typeof ResizeObserver === 'undefined') {
      updateSize(element.clientWidth, element.clientHeight)
      return
    }
    // Use the viewport's completed layout. Reading clientWidth here would force the new Results
    // page to lay out inside React's commit, before the camera can start.
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return
      updateSize(Math.round(entry.contentRect.width), Math.round(entry.contentRect.height))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return size
}

function initialIntro(surfacing: boolean, count: number): Intro {
  const visible = typeof document === 'undefined' || !document.hidden
  return surfacing && count > 0 && visible && !prefersReducedMotion() ? 'start' : 'done'
}

/** Plays the arrival pull-back once: zoomed onto the last frame, then out to the overview. */
function useIntro(surfacing: boolean, count: number, measured: boolean): [Intro, () => void] {
  const [intro, setIntro] = useState<Intro>(() => initialIntro(surfacing, count))

  useEffect(() => {
    if (intro !== 'start' || !measured) return
    // Two frames: the zoomed-in transform must be painted before the transition target is set.
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setIntro('run'))
    })
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [intro, measured])

  useEffect(() => {
    if (intro !== 'run') return
    // The arrival pull-back is a Zoom to fit of its own.
    playSound('zoomFit')
    const timer = window.setTimeout(() => setIntro('done'), INTRO_MS + 60)
    return () => window.clearTimeout(timer)
  }, [intro])

  const finish = useCallback(() => setIntro('done'), [])
  return [intro, finish]
}

/** False until the frame after the viewport is first measured, so that placement never transitions. */
function usePlacedAfterMeasure(measured: boolean): boolean {
  const [placed, setPlaced] = useState(false)
  useEffect(() => {
    if (!measured || placed) return
    const id = window.requestAnimationFrame(() => setPlaced(true))
    return () => window.cancelAnimationFrame(id)
  }, [measured, placed])
  return placed
}

/** True while the camera transform is changing, for will-change during the known move only. */
function useMoving(css: string, durationMs: number): [boolean, () => void] {
  const [moving, setMoving] = useState(false)
  const last = useRef(css)
  useEffect(() => {
    if (last.current === css) return
    last.current = css
    if (durationMs <= 0) return
    setMoving(true)
    // transitionend can be skipped (interrupted, hidden tab), so also stop after the duration.
    const timer = window.setTimeout(() => setMoving(false), durationMs + 120)
    return () => window.clearTimeout(timer)
  }, [css, durationMs])
  const stop = useCallback(() => setMoving(false), [])
  return [moving, stop]
}

function frameLabel(entry: RoundEntry): string {
  const verdict = entry.tier ? `${entry.answer ?? ''}, ${entry.tier.word}, ${entry.scoreLine}` : 'nothing landed'
  return `P${entry.round} · ${entry.theme}. ${entry.prompt}. You: ${verdict}`
}

/** Interactive Zoom to fit board with the descent replay. */
export function ZoomFitBoard({ entries, selectedRound, onSelectRound, surfacing, panelId, showSelectedEntry = true }: ZoomFitBoardProps) {
  const reduced = usePrefersReducedMotion()
  const root = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const frameButtons = useRef(new Map<number, HTMLButtonElement>())
  const viewport = useElementSize(viewportRef)
  const layoutWidth = viewport.width > 0 ? viewport.width : Infinity
  const layout = useMemo(() => boardLayout(entries.length, layoutWidth), [entries.length, layoutWidth])
  const measured = viewport.width > 0 && viewport.height > 0
  const waitingForViewport = !measured && typeof ResizeObserver !== 'undefined'
  const [intro, finishIntro] = useIntro(surfacing, entries.length, measured)
  const replay = useReplay(entries, reduced, root)
  const { state: replayState, skip: skipReplay } = replay

  const replayActive = replayShowsRound(replayState)
  const narrow = measured && viewport.width < NARROW_VIEWPORT
  const trackOverlay = replayActive && !narrow
  const inset = trackOverlay ? REPLAY_TRACK_WIDTH + 16 : 0
  const activeRound = replayActive ? replayState.round : selectedRound
  const panelRound = (showSelectedEntry ? selectedRound : null) ?? (replayActive ? replayState.round : null)
  const panelEntry = entries.find((entry) => entry.round === panelRound) ?? null
  const replayEntry = entries.find((entry) => entry.round === replayState.round) ?? null

  const frameRect = (round: number | null): Rect | undefined => (round === null ? undefined : layout.frames[round - 1])
  let camera: ZoomTransform
  const introFrame = layout.frames[layout.frames.length - 1]
  const replayFrame = frameRect(replayState.round)
  const selectedFrame = frameRect(selectedRound)
  if (intro === 'start' && introFrame) camera = focusTransform(viewport, introFrame, { zoom: INTRO_ZOOM })
  else if (replayActive && !reduced && replayFrame) camera = focusTransform(viewport, replayFrame, { zoom: ENTRY_ZOOM, insetRight: inset })
  else if (selectedFrame) camera = focusTransform(viewport, selectedFrame, { zoom: ENTRY_ZOOM })
  else camera = fitTransform(viewport, layout.size, { insetRight: inset })
  const atOverview = !replayActive && selectedRound === null && intro !== 'start'

  const placed = usePlacedAfterMeasure(measured)
  // The first camera after measuring lands instantly; only later moves glide.
  const zoomMs = intro === 'start' ? 0 : intro === 'run' ? INTRO_MS : !placed ? 0 : replayState.phase === 'outro' ? REPLAY_OUTRO_MS : REPLAY_ZOOM_MS
  const css = transformCss(camera)
  const [moving, stopMoving] = useMoving(css, reduced ? 0 : zoomMs)

  // Opening an entry (from a frame or the Pan log) takes the camera back from the replay.
  useEffect(() => {
    if (selectedRound !== null) skipReplay()
  }, [selectedRound, skipReplay])

  const focusFrame = useCallback((round: number | null) => {
    if (round !== null) frameButtons.current.get(round)?.focus()
  }, [])

  const keepFrame = useCallback((round: number, element: HTMLButtonElement | null) => {
    if (element) frameButtons.current.set(round, element)
    else frameButtons.current.delete(round)
  }, [])

  const zoomToFit = useCallback(() => {
    const open = selectedRound ?? (replayActive ? replayState.round : null)
    playSound('zoomFit')
    finishIntro()
    if (selectedRound !== null) onSelectRound(null)
    skipReplay()
    focusFrame(open)
  }, [selectedRound, replayActive, replayState.round, finishIntro, onSelectRound, skipReplay, focusFrame])

  const engaged = selectedRound !== null || replayState.status !== 'idle'
  useEffect(() => {
    if (!engaged) return
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      zoomToFit()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [engaged, zoomToFit])

  const hasSelection = selectedRound !== null
  const onFrameKey = useCallback((event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    const target = step ? entries[index + step] : undefined
    if (!target) return
    event.preventDefault()
    focusFrame(target.round)
    if (hasSelection) onSelectRound(target.round)
  }, [entries, focusFrame, hasSelection, onSelectRound])

  const onPlay = () => {
    finishIntro()
    if (selectedRound !== null) onSelectRound(null)
    replay.toggle()
  }

  const onRound = (round: number) => {
    finishIntro()
    if (selectedRound !== null) onSelectRound(null)
    replay.select(round)
  }

  const playText = replayState.status === 'playing' ? 'Pause' : replayState.status === 'paused' ? 'Resume' : 'Play'
  const viewportStyle = { '--zoom-inv': String(1 / (camera.scale || 1)) } as CSSProperties
  const boardStyle = {
    width: layout.size.width,
    height: layout.size.height,
    visibility: waitingForViewport ? 'hidden' : undefined,
    transform: css,
    '--zoom-ms': zoomMs + 'ms',
  } as CSSProperties

  return (
    <div ref={root} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Descent replay">
        <FigButton variant="quiet" className="min-w-[104px]" onClick={onPlay} aria-label={`${playText} replay`}>
          {playText}
        </FigButton>
        <div role="group" aria-label="Replay round" className="flex">
          {entries.map((entry) => {
            const pressed = replayState.status !== 'idle' && replayState.round === entry.round
            return (
              <button
                key={entry.round}
                type="button"
                aria-pressed={pressed}
                aria-label={`Replay round ${entry.round}`}
                onClick={() => onRound(entry.round)}
                className={`-ml-px size-11 border font-mono text-[16px] tabular first:ml-0 first:rounded-l-button last:rounded-r-button ${
                  pressed ? 'relative z-[1] border-select bg-select text-white' : 'border-line bg-paper text-ink hover:border-select'
                }`}
              >
                {entry.round}
              </button>
            )
          })}
        </div>
        <FigButton
          variant="quiet"
          onClick={() => {
            if (replayState.status !== 'idle') skipReplay()
          }}
          aria-disabled={replayState.status === 'idle'}
          className={replayState.status === 'idle' ? 'opacity-55' : ''}
        >
          Skip
        </FigButton>
      </div>

      <div ref={viewportRef} className="zoom-viewport" style={viewportStyle}>
        <div
          // Promote the layer before the intro's first frame, not one commit after the move starts.
          className={`zoom-board ${moving || intro !== 'done' ? 'zoom-board--moving' : ''}`}
          style={boardStyle}
          onTransitionEnd={(event) => {
            if (event.target === event.currentTarget) stopMoving()
          }}
        >
          {!waitingForViewport && entries.map((entry, index) => {
            const frame = layout.frames[index]
            if (!frame) return null
            return (
              <ZoomFrame
                key={entry.round}
                entry={entry}
                frame={frame}
                active={activeRound === entry.round}
                expanded={selectedRound === entry.round}
                // Zoomed in, the other frames are clipped out of view: only the shown frame takes Tab;
                // Arrow Up/Down still moves between frames and the camera follows.
                tabbable={atOverview || activeRound === entry.round}
                panelId={panelId}
                index={index}
                keepFrame={keepFrame}
                onSelectRound={onSelectRound}
                onFrameKey={onFrameKey}
              />
            )
          })}
        </div>
        {trackOverlay && replayEntry ? (
          <ReplayTrack entry={replayEntry} phase={replayState.phase} status={replayState.status} step={replayState.step} reduced={reduced} layout="overlay" />
        ) : null}
      </div>

      {/* Figma's zoom readout and Zoom to fit, under the board so the frames get its full height. */}
      <div className="-mt-2 flex items-center justify-between gap-3">
        <span className="font-mono text-[13px] text-mute tabular" aria-hidden>
          {Math.round(camera.scale * 100)}%
        </span>
        <button
          type="button"
          className={`min-h-11 rounded-button border bg-paper px-3 font-mono text-[14px] uppercase leading-none ${
            atOverview ? 'border-line text-mute' : 'border-select text-ink'
          }`}
          onClick={() => {
            if (!atOverview) zoomToFit()
          }}
          aria-disabled={atOverview}
        >
          Zoom to fit
        </button>
      </div>

      {replayActive && narrow && replayEntry ? (
        <ReplayTrack entry={replayEntry} phase={replayState.phase} status={replayState.status} step={replayState.step} reduced={reduced} layout="stacked" />
      ) : null}

      <div id={panelId} role="region" aria-label="Pan log entry" aria-live="polite">
        {panelEntry ? (
          <RoundEntryPanel key={panelEntry.round} entry={panelEntry} />
        ) : (
          <p className="text-[15px] text-ink-soft">Select a frame, or a column in the Pan log, to open its entry.</p>
        )}
      </div>
    </div>
  )
}

interface ZoomFrameProps {
  entry: RoundEntry
  frame: Rect
  active: boolean
  expanded: boolean
  tabbable: boolean
  panelId: string
  index: number
  keepFrame: (round: number, element: HTMLButtonElement | null) => void
  onSelectRound: ZoomFitBoardProps['onSelectRound']
  onFrameKey: (event: KeyboardEvent<HTMLButtonElement>, index: number) => void
}

const ZoomFrame = memo(function ZoomFrame({
  entry, frame, active, expanded, tabbable, panelId, index, keepFrame, onSelectRound, onFrameKey,
}: ZoomFrameProps) {
  const round = entry.round
  const buttonRef = useCallback((element: HTMLButtonElement | null) => keepFrame(round, element), [keepFrame, round])

  return (
    <button
      ref={buttonRef}
      type="button"
      className="zoom-frame"
      style={{ left: frame.x, top: frame.y, width: frame.width, height: frame.height }}
      aria-expanded={expanded}
      aria-controls={panelId}
      tabIndex={tabbable ? 0 : -1}
      aria-label={frameLabel(entry)}
      onClick={() => onSelectRound(expanded ? null : round)}
      onKeyDown={(event) => onFrameKey(event, index)}
    >
      <Nametag className="max-w-full">
        <span className="min-w-0 truncate">
          P{entry.round} · {entry.theme}
        </span>
      </Nametag>
      <span className="zoom-frame__paper flex min-h-0 flex-1 items-center gap-3 px-3 py-2">
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="zoom-frame__prompt font-mono text-[18px] leading-[22px]">{entry.prompt}</span>
          <span className="truncate font-mono text-[17px] leading-[21px] text-ink-soft tabular">{entry.scoreLine}</span>
        </span>
        <Stamp tier={entry.stamp} size={46} rotate={entry.round % 2 === 0 ? 8 : -8} className={`shrink-0 ${entry.tier ? '' : 'opacity-70'}`} />
        {active ? (
          <span className="zoom-frame__selection" aria-hidden>
            <span className="zoom-frame__handle zoom-frame__handle--tl" />
            <span className="zoom-frame__handle zoom-frame__handle--tr" />
            <span className="zoom-frame__handle zoom-frame__handle--bl" />
            <span className="zoom-frame__handle zoom-frame__handle--br" />
          </span>
        ) : null}
      </span>
    </button>
  )
})

/** One pan log entry: shown under the board, and inline in the Pan log when opened from there. */
export const RoundEntryPanel = memo(function RoundEntryPanel({ entry }: { entry: RoundEntry }) {
  const { tier } = entry
  return (
    <article className="zoom-entry flex flex-col gap-2 border-t border-line pt-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="font-mono text-[12px] uppercase text-mute">
            P{entry.round} · {entry.theme}
          </p>
          <p className="font-mono text-[17px] leading-snug break-words">{entry.prompt}</p>
        </div>
        <Stamp tier={entry.stamp} size={56} rotate={8} press className="shrink-0" />
      </div>
      <p className="font-mono text-[20px] leading-snug break-words">{tier ? entry.answer : 'nothing landed'}</p>
      {entry.shortcutAction ? <p className="text-[15px] text-ink-soft">{entry.shortcutAction}</p> : null}
      <p className="font-mono text-[15px] uppercase tabular">
        {tier ? (
          <>
            {tier.word}
            <span className="text-ink-soft"> · +{entry.points} pts · pan {formatDepth(entry.depth)}</span>
          </>
        ) : (
          <span className="text-ink-soft">+0 pts</span>
        )}
      </p>
      {entry.autocorrectedFrom ? (
        <p className="text-[15px] text-ink-soft">
          Autocorrected from <span className="font-mono text-ink">“{entry.autocorrectedFrom}”</span>
        </p>
      ) : null}
    </article>
  )
})
