import { useEffect, useState, type CSSProperties } from 'react'
import { VERDICT_LEAD_MS, VERDICT_STAGGER_MS, sinkDurationMs } from '../features/dive/diveMotion'
import type { RevealData } from '../features/dive/diveMachine'
import { displayedAnswer } from '../lib/answerDisplay'
import { useSoundCue } from '../lib/sound'
import { formatDepth, getTier } from '../lib/tiers'
import { Nametag } from './Nametag'
import { Stamp } from './Stamp'
import { TierLadder } from './TierLadder'
import { usePrefersReducedMotion } from './usePrefersReducedMotion'

interface RevealCardProps {
  reveal: RevealData
  roundCount: number
  promptText: string | null
  figpalSlug?: string
  exiting?: boolean
}

function normalize(text: string | null): string {
  return (text ?? '').trim().toLowerCase()
}

/** Each verdict line rises in turn after the stamp presses. */
function lineDelay(index: number): CSSProperties {
  return { '--verdict-index': index } as CSSProperties
}

/** Per-answer reveal: the sinking ladder on the left, the verdict on the right. */
export function RevealCard({ reveal, roundCount, promptText, figpalSlug = 'figgy', exiting = false }: RevealCardProps) {
  const reducedMotion = usePrefersReducedMotion()
  const landed = reveal.accepted && reveal.tier !== null
  const tier = landed && reveal.tier ? getTier(reveal.tier) : null
  // The verdict waits for the chip to land so the fall carries the suspense.
  const landMs = tier && !reducedMotion ? sinkDurationMs(reveal.tier) : 0
  const answer = displayedAnswer(reveal)
  const shortcutAction = landed && reveal.shortcut && answer !== reveal.answer ? reveal.answer : null
  const typedDifferently = landed && !reveal.shortcut && reveal.yourInput && normalize(reveal.yourInput) !== normalize(answer)
  const heavy = tier !== null && tier.points >= 85
  // An answer matched as a typed keyboard shortcut (e.g. Cmd+R) gets a quick action click.
  useSoundCue(landed && reveal.shortcut && !exiting ? `shortcut-${reveal.round}` : null, 'shortcut')

  const verdictMotion = {
    '--land-at': landMs + 'ms',
    '--verdict-lead': VERDICT_LEAD_MS + 'ms',
    '--verdict-stagger': VERDICT_STAGGER_MS + 'ms',
    '--ink-color': tier?.color ?? 'transparent',
  } as CSSProperties

  return (
    <section className="reveal-open flex w-full flex-col gap-[5px]" aria-labelledby="reveal-title" data-pan-frame>
      <Nametag>
        Prompt {reveal.round} of {roundCount}
        <span className="font-normal text-ink-soft">&nbsp;·&nbsp;{landed ? 'landed' : 'nothing landed'}</span>
      </Nametag>
      <div
        className={'grid w-full gap-5 border border-line bg-paper px-4 py-5 sm:px-10 sm:py-9 md:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] md:gap-8 lg:px-14 ' + (heavy ? 'reveal-thud' : '')}
        style={verdictMotion}
        data-reveal-paper
        data-pan-select
      >
        <div className="flex min-w-0 flex-col gap-4">
          {promptText ? <p className="font-mono text-[16px] text-ink-soft sm:text-[18px]" data-reveal-fade>{promptText}</p> : null}
          <TierLadder
            figpalSlug={figpalSlug}
            tier={landed ? reveal.tier : null}
            chipText={landed ? (answer ?? '') : 'nothing landed'}
            typedText={typedDifferently ? reveal.yourInput : null}
            cornerStamp={landed && reveal.points >= 60}
            round={reveal.round}
            exiting={exiting}
          />
        </div>

        <div className="reveal-verdict relative flex min-w-0 flex-col justify-center gap-3 md:gap-4" data-holding={landMs > 0 || undefined} data-reveal-fade>
          {landMs > 0 ? (
            <div className="reveal-verdict__ghost" aria-hidden="true">
              <span>landing…</span>
            </div>
          ) : null}
          <div className="flex items-center gap-3 sm:gap-4">
            <div className="relative shrink-0">
              {tier ? <span className="stamp-ink" aria-hidden="true" /> : null}
              <Stamp
                tier={tier ? tier.key : 'no_echo'}
                size={80}
                rotate={tier ? -8 : 10}
                press
                hoverable
                style={{ '--stamp-delay': landMs + 'ms' } as CSSProperties}
                label={tier ? tier.label : 'Nothing landed'}
                className="size-14! sm:size-20!"
              />
            </div>
            <h2 id="reveal-title" className="reveal-line min-w-0 text-[clamp(1.75rem,8vw,2.125rem)] leading-[1.05] wrap-break-word sm:text-[40px]" style={lineDelay(0)}>
              {tier ? tier.word : 'nothing landed'}
            </h2>
          </div>
          {tier && answer ? (
            <div className="reveal-line" style={lineDelay(1)}>
              <p className="font-mono text-[20px] leading-snug break-words sm:text-[22px]">{answer}</p>
              {shortcutAction ? <p className="text-[15px] text-ink-soft">{shortcutAction}</p> : null}
            </div>
          ) : null}
          <p className="reveal-line font-mono text-[18px] uppercase sm:text-[20px]" style={lineDelay(2)}>
            +{reveal.points} pts
            <span className="text-ink-soft"> · {tier ? `pan ${formatDepth(reveal.depthM)}` : 'the clock beat you to it.'}</span>
          </p>
          {tier ? (
            <p className="reveal-line text-[18px] text-ink-soft sm:text-[20px]" style={lineDelay(2)}>
              {reveal.tierDescription ?? tier.description}
            </p>
          ) : null}
          {typedDifferently ? (
            <p className="reveal-line text-[15px] text-ink-soft" style={lineDelay(3)}>
              Autocorrected from <span className="font-mono text-ink">“{reveal.yourInput}”</span>
            </p>
          ) : null}
        </div>
      </div>
    </section>
  )
}

/** Screen readers hear the verdict when the chip lands, not while it is still falling. */
export function LandingAnnouncement({ reveal }: { reveal: RevealData | null }) {
  const reducedMotion = usePrefersReducedMotion()
  const tier = reveal?.accepted && reveal.tier ? getTier(reveal.tier) : null
  const text = !reveal ? '' : tier
    ? `Landed ${tier.word}. ${reveal.points} points, pan ${formatDepth(reveal.depthM)}.`
    : 'Nothing landed. The clock beat you to it.'
  const delayMs = tier && !reducedMotion ? sinkDurationMs(tier.key) : 0
  const [announcement, setAnnouncement] = useState<{ reveal: RevealData | null; text: string }>({ reveal: null, text: '' })

  useEffect(() => {
    if (!reveal) return
    const timer = window.setTimeout(() => setAnnouncement({ reveal, text }), delayMs)
    return () => window.clearTimeout(timer)
  }, [reveal, text, delayMs])

  return (
    <p className="sr-only" role="status" aria-atomic="true">
      {announcement.reveal === reveal ? announcement.text : ''}
    </p>
  )
}
