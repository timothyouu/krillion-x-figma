import { memo, useEffect, useLayoutEffect, useRef, type CSSProperties, type RefObject } from 'react'
import '../features/dive/play-motion.css'
import { FALL_CURVE, peekLift, pickupTravelMs, sinkDurationMs, waypointTime } from '../features/dive/diveMotion'
import { useRareStampErrand } from '../features/dive/useRevealErrands'
import { canAnimate, prefersReducedMotion } from '../lib/motion/reducedMotion'
import { playSound } from '../lib/sound'
import { TIERS, formatDepth } from '../lib/tiers'
import type { TierKey } from '../lib/types'
import { FigPalAvatar } from './FigPalAvatar'
import { SelectionFrame } from './SelectionFrame'
import { Stamp } from './Stamp'

interface TierLadderProps {
  tier: TierKey | null
  chipText: string
  /** What the player typed, when the server matched it to a differently spelled answer. */
  typedText?: string | null
  figpalSlug: string
  /** Rare reveal: a crew cursor presses a small tier stamp onto the landed chip's corner. */
  cornerStamp?: boolean
  /** Picks the crew member who enters when no roaming cursor is nearby. */
  round?: number
  exiting?: boolean
}

/** The tier stamp makes contact 48% into its 230 ms press (index.css stamp-press). */
const STAMP_CONTACT_MS = Math.round(230 * 0.48)
const SQUASH_MS = 200
/** The squash peaks 40% of the way in, on the stamp's contact. */
const SQUASH_PEAK = 0.4

export function TierLadder({ tier, chipText, typedText = null, figpalSlug, cornerStamp = false, round = 0, exiting = false }: TierLadderProps) {
  const duration = sinkDurationMs(tier)
  const chip = useRef<HTMLDivElement>(null)
  const squash = useRef<HTMLDivElement>(null)
  const stamp = useRef<HTMLSpanElement>(null)
  useCarryFromAnswerBox(chip, !exiting && tier !== null, duration)
  useContactSquash(squash, !exiting && tier !== null, duration)
  useTierSounds(tier, !exiting, duration)
  useRareStampErrand(chip, stamp, !exiting && cornerStamp && tier !== null, duration, round)
  return (
    <TierTrack
      tier={tier}
      duration={duration}
      chipText={chipText}
      typedText={typedText}
      figpalSlug={figpalSlug}
      cornerStamp={cornerStamp}
      chip={chip}
      squash={squash}
      stamp={stamp}
    />
  )
}

interface TierTrackProps extends Pick<TierLadderProps, 'tier' | 'chipText' | 'figpalSlug'> {
  duration: number
  typedText: string | null
  cornerStamp: boolean
  chip: RefObject<HTMLDivElement | null>
  squash: RefObject<HTMLDivElement | null>
  stamp: RefObject<HTMLSpanElement | null>
}

// Starting a pan stops the reveal's effects while this artwork keeps its pose.
const TierTrack = memo(function TierTrack({ tier, duration, chipText, typedText, figpalSlug, cornerStamp, chip, squash, stamp }: TierTrackProps) {
  const index = TIERS.findIndex((entry) => entry.key === tier)
  const motion = {
    '--sink-steps': Math.max(0, index + 1),
    '--sink-duration': duration + 'ms',
    '--fall-curve': FALL_CURVE,
    // Krillion-style autocorrect: the typed text corrects itself once the chip reaches the surface row.
    '--autocorrect-at': pickupTravelMs(duration) + 'ms',
  } as CSSProperties

  return (
    <div className="tier-track relative select-none" style={motion}>
      <div className="tier-row flex items-center justify-end border-b border-dashed border-line px-2" data-reveal-fade>
        <span className="font-mono text-[11px] text-mute">start · 0 px</span>
      </div>
      {tier ? <div className="tier-travel-line" aria-hidden="true" /> : null}
      <ol aria-hidden="true" data-reveal-fade>
        {TIERS.map((entry, i) => {
          const isHit = i === index
          const passed = i <= index
          const connectDepth = isHit && entry.points >= 60
          const rowMotion = {
            '--tier-color': entry.color,
            '--waypoint-delay': (passed ? waypointTime((i + 1) / (index + 1), duration) : 0) + 'ms',
          } as CSSProperties

          return (
            <li
              key={entry.key}
              className="tier-row relative isolate grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1.5 border-b border-dashed border-line pl-[41%] pr-2 lg:grid-cols-[minmax(0,1fr)_auto_66px] lg:gap-2 lg:pl-[36%]"
              style={rowMotion}
            >
              {passed ? <span className={'tier-waypoint' + (isHit ? ' tier-landing' : '')} /> : null}
              <span className="flex min-w-0 items-center gap-1 sm:gap-2">
                <Stamp tier={entry.key} size={28} className={'size-5! shrink-0 sm:size-7! ' + (isHit ? '' : 'opacity-65')} />
                <span className="truncate text-[14px] leading-tight sm:text-[17px] lg:text-[19px]">{entry.word}</span>
              </span>
              <span className="font-mono text-[11px] text-mute tabular">{entry.points}</span>
              <span className={'hidden w-[66px] text-right font-mono text-[11px] tabular lg:inline ' + (connectDepth ? 'text-[#14609c]' : 'text-mute')}>
                {formatDepth(entry.points * 10)}
              </span>
              {connectDepth ? <DepthConnector /> : null}
            </li>
          )
        })}
      </ol>
      <div className={'tier-answer absolute left-1 top-0.5 w-[38%] lg:w-[33%] ' + (tier ? 'tier-sink' : '')}>
        <div ref={chip} className="relative w-fit max-w-full origin-top-left" data-testid="tier-chip">
          <div ref={squash} className="tier-chip-squash">
            <SelectionFrame className="w-fit max-w-full">
              <span className="flex min-w-0 items-center gap-0.5 bg-paper px-1.5 py-0.5 font-mono text-[13px] leading-[20px] sm:gap-1.5 sm:text-[15px]" title={chipText}>
                {tier ? <FigPalAvatar slug={figpalSlug} width={20} className="shrink-0" decorative /> : null}
                {typedText ? (
                  <span className="chip-autocorrect">
                    <span className="chip-autocorrect__typed truncate">{typedText}</span>
                    <span className="chip-autocorrect__fixed truncate">{chipText}</span>
                  </span>
                ) : (
                  <span className="truncate">{chipText}</span>
                )}
              </span>
            </SelectionFrame>
          </div>
          {cornerStamp && tier ? (
            <span ref={stamp} className="reveal-corner-stamp" aria-hidden="true" data-testid="corner-stamp">
              <Stamp tier={tier} size={24} rotate={12} />
            </span>
          ) : null}
        </div>
      </div>
    </div>
  )
})

const LIFTED_SHADOW = 'drop-shadow(0 6px 8px rgb(32 38 52 / 0.18))'
const FLAT_SHADOW = 'drop-shadow(0 0 0 rgb(32 38 52 / 0))'

/**
 * The accepted answer was picked up out of the answer box. Carry that same object to the surface
 * row on a gentle arc (a FLIP on the chip's wrapper, handles and all), keeping the pickup's tilt
 * and shadow until it levels on arrival, while the outer element starts its fall. The chip starts
 * exactly in its lifted pose, so the lift is not replayed.
 */
function useCarryFromAnswerBox(chip: RefObject<HTMLDivElement | null>, active: boolean, sinkMs: number) {
  useLayoutEffect(() => {
    const element = chip.current
    const origin = peekLift()
    if (!active || !canAnimate(element) || !origin || prefersReducedMotion()) return
    const rect = element.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const dx = origin.x - rect.left
    const dy = origin.y - rect.top
    const scale = Math.min(1.6, Math.max(0.7, origin.height / rect.height))
    const arc = Math.min(56, 18 + Math.hypot(dx, dy) * 0.12)
    const midScale = (scale + 1) / 2
    element.style.willChange = 'transform, filter'
    const animation = element.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) rotate(-2deg) scale(${scale})`, filter: LIFTED_SHADOW },
        { transform: `translate(${dx * 0.42}px, ${dy * 0.42 - arc}px) rotate(-2deg) scale(${midScale})`, filter: LIFTED_SHADOW, offset: 0.5 },
        { transform: 'translate(0, 0) rotate(0) scale(1)', filter: FLAT_SHADOW },
      ],
      { duration: pickupTravelMs(sinkMs), easing: 'cubic-bezier(0.3, 0, 0.25, 1)' },
    )
    const release = () => { element.style.willChange = '' }
    animation.finished.then(release, release)
    return () => animation.cancel()
  }, [chip, active, sinkMs])
}

/** On landing the chip compresses from its base, timed to the tier stamp's contact, and settles with it. */
function useContactSquash(squash: RefObject<HTMLDivElement | null>, active: boolean, landMs: number) {
  useLayoutEffect(() => {
    const element = squash.current
    if (!active || landMs <= 0 || !canAnimate(element) || prefersReducedMotion()) return
    const animation = element.animate(
      [
        { transform: 'none' },
        { transform: 'scale(1.05, 0.9)', offset: SQUASH_PEAK, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
        { transform: 'none' },
      ],
      { duration: SQUASH_MS, delay: landMs + STAMP_CONTACT_MS - SQUASH_MS * SQUASH_PEAK, easing: 'cubic-bezier(0.5, 0, 0.75, 0)' },
    )
    return () => animation.cancel()
  }, [squash, active, landMs])
}

/**
 * One rising pop as the chip reaches each tier row (the same times the waypoint dots light up),
 * then a sparkle on the stamp's contact for deep cut and figillion. Reduced motion skips the
 * fall, so it plays just the landing pop. Cancelled when the reveal pans away.
 */
function useTierSounds(tier: TierKey | null, active: boolean, sinkMs: number) {
  useEffect(() => {
    const index = TIERS.findIndex((entry) => entry.key === tier)
    const landed = TIERS[index]
    if (!active || !landed) return
    const reduced = prefersReducedMotion()
    const timers: number[] = []
    const at = (ms: number, play: () => void) => timers.push(window.setTimeout(play, ms))
    for (let row = reduced ? index : 0; row <= index; row += 1) {
      const step = row
      at(reduced ? 0 : waypointTime((row + 1) / (index + 1), sinkMs), () => playSound('tierPop', { step }))
    }
    if (landed.points >= 85) {
      at(reduced ? 90 : sinkMs + STAMP_CONTACT_MS, () => playSound('sparkle', { step: landed.key === 'figillion' ? 1 : 0 }))
    }
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [tier, active, sinkMs])
}

/** The connector runs in the space below the landed chip and tier labels. */
function DepthConnector() {
  return (
    <div className="tier-connector">
      <span className="tier-connector__anchor" />
      <span className="tier-connector__line" />
      <span className="tier-connector__drag">
        <svg viewBox="0 0 20 22" width="13" height="14" fill="none">
          <path d="M2 1.5 18 13l-7.6.5L7 20 2 1.5Z" fill="currentColor" stroke="white" strokeWidth="1.4" strokeLinejoin="round" />
        </svg>
      </span>
      <span className="tier-connector__target" />
    </div>
  )
}
