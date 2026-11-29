import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import { FALL_CURVE, sinkDurationMs } from '../features/dive/diveMotion'
import type { RoundEntry } from '../features/results/roundEntry'
import type { ReplayPhase, ReplayStatus } from '../features/results/replay'
import { canAnimate, prefersReducedMotion } from '../lib/motion/reducedMotion'
import { TIERS } from '../lib/tiers'
import { Stamp } from './Stamp'
import '../features/results/results-motion.css'

export const REPLAY_TRACK_WIDTH = 152
const ROW_HEIGHT = 30
const SINK_EASE_FALLBACK = 'cubic-bezier(0.16, 1, 0.3, 1)'

interface ReplayTrackProps {
  entry: RoundEntry
  phase: ReplayPhase
  status: ReplayStatus
  /** Changes on every replay step, restarting the drop and the stamp press. */
  step: number
  reduced: boolean
  layout: 'overlay' | 'stacked'
}

function fallEasing(): string {
  const supported = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('animation-timing-function', FALL_CURVE)
  return supported ? FALL_CURVE : SINK_EASE_FALLBACK
}

function landedRow(entry: RoundEntry): number {
  return entry.tier ? TIERS.findIndex((tier) => tier.key === entry.tier?.key) + 1 : 0
}

function chipRests(phase: ReplayPhase, status: ReplayStatus, reduced: boolean): boolean {
  return reduced || status === 'cued' || phase === 'hold' || phase === 'outro'
}

/** Compact six-tier track for the descent replay: the selected chip drops to its tier and the stamp presses. */
export function ReplayTrack({ entry, phase, status, step, reduced, layout }: ReplayTrackProps) {
  const chip = useRef<HTMLDivElement>(null)
  const landedStamp = useRef<HTMLSpanElement>(null)
  const row = landedRow(entry)
  const distance = row * ROW_HEIGHT
  const atTier = chipRests(phase, status, reduced)
  const dropping = phase === 'drop' && !reduced && row > 0

  useLayoutEffect(() => {
    const element = chip.current
    if (!dropping || !entry.tier || !canAnimate(element) || prefersReducedMotion()) return
    const animation = element.animate(
      [{ transform: 'translateY(0px)' }, { transform: `translateY(${distance}px)` }],
      { duration: sinkDurationMs(entry.tier.key), easing: fallEasing(), fill: 'forwards' },
    )
    return () => animation.cancel()
  }, [dropping, distance, entry.tier, step])

  useLayoutEffect(() => {
    const element = landedStamp.current
    if (phase !== 'hold' || status !== 'playing' || reduced || !canAnimate(element) || prefersReducedMotion()) return
    const animation = element.animate(
      [
        { transform: 'scale(1.35)', opacity: 0.35 },
        { transform: 'scale(0.94)', opacity: 1, offset: 0.48 },
        { transform: 'scale(1)', opacity: 1 },
      ],
      { duration: 230, easing: 'cubic-bezier(0.5, 0, 0.75, 0)' },
    )
    return () => animation.cancel()
  }, [phase, status, reduced, step])

  const chipStyle: CSSProperties = { transform: `translateY(${atTier ? distance : 0}px)` }

  return (
    <div
      className={`replay-track flex flex-col border border-line bg-paper ${layout === 'overlay' ? 'replay-track--overlay' : 'w-full'}`}
      style={layout === 'overlay' ? { width: REPLAY_TRACK_WIDTH } : undefined}
      aria-hidden
    >
      <p className="truncate border-b border-line px-2 py-1 font-mono text-[11px] uppercase text-mute">
        P{entry.round} replay
      </p>
      <div className="relative">
        <ol className="flex flex-col">
          <li className="flex items-center gap-1.5 border-b-2 border-mute px-2 font-mono text-[11px] uppercase text-mute" style={{ height: ROW_HEIGHT }}>
            <span className="flex size-[18px] shrink-0 items-center justify-center">
              {row === 0 && atTier ? (
                <span ref={landedStamp} className="block">
                  <Stamp tier="no_echo" size={18} />
                </span>
              ) : null}
            </span>
            surface
          </li>
          {TIERS.map((tier, index) => {
            const landed = atTier && index + 1 === row
            return (
              <li
                key={tier.key}
                className="flex items-center gap-1.5 border-b border-line px-2 text-[12px] last:border-b-0"
                style={{ height: ROW_HEIGHT, backgroundColor: landed ? `color-mix(in srgb, ${tier.color} 22%, white)` : undefined }}
              >
                <span ref={landed ? landedStamp : undefined} className="block size-[18px] shrink-0">
                  <Stamp tier={tier.key} size={18} className={landed ? '' : 'opacity-60'} />
                </span>
                <span className={`truncate ${landed ? 'text-ink' : 'text-mute'}`}>{tier.word}</span>
              </li>
            )
          })}
        </ol>
        <div
          ref={chip}
          className={`replay-chip absolute left-[30px] top-[3px] ${layout === 'overlay' ? 'right-2' : 'w-[min(60%,220px)]'} ${dropping ? 'will-change-transform' : ''}`}
          style={chipStyle}
        >
          <div className="relative flex h-[24px] items-center border-2 border-select bg-paper px-1.5 shadow-[0_2px_6px_rgba(0,0,0,0.12)]">
            <span className="truncate font-mono text-[12px] leading-none">{entry.tier ? entry.answer : 'nothing landed'}</span>
            <span className="replay-chip__handle -left-[3px] -top-[3px]" />
            <span className="replay-chip__handle -right-[3px] -top-[3px]" />
            <span className="replay-chip__handle -bottom-[3px] -left-[3px]" />
            <span className="replay-chip__handle -bottom-[3px] -right-[3px]" />
          </div>
        </div>
      </div>
    </div>
  )
}
