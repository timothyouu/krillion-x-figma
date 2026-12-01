import { memo, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { Nametag } from './Nametag'
import { SelectionFrame } from './SelectionFrame'
import { Stamp } from './Stamp'
import { useMediaQuery } from './useMediaQuery'

interface PromptCardProps {
  round: number
  roundCount: number
  theme: string
  descending: boolean
  /** Prompt text, straight from start_prompt. */
  text: string
  subline: ReactNode
}

/** Oscar's question component (108:11014): nametag tab, white card, mono prompt, stamps. */
export const PromptCard = memo(function PromptCard({ round, roundCount, theme, descending, text, subline }: PromptCardProps) {
  const frameRef = useRef<HTMLDivElement>(null)
  return (
    <section
      className="prompt-frame relative flex w-full flex-col gap-[5px]"
      data-descending={descending}
      aria-labelledby="prompt-text"
    >
      <Nametag>
        Prompt {round} of {roundCount}
        {theme ? <span className="font-normal text-ink-soft">&nbsp;·&nbsp;{theme}</span> : null}
      </Nametag>
      <div className="relative w-full">
        <div ref={frameRef} className="relative w-full overflow-hidden border border-line bg-paper px-6 py-8 sm:p-12 lg:p-16 [@media(max-height:520px)]:px-6 [@media(max-height:520px)]:py-4 [@media(max-width:359px)_and_(max-height:640px)]:p-4">
          <div className="relative z-10 flex max-w-[640px] flex-col gap-5 md:mr-24 lg:mr-28 [@media(max-height:520px)]:mr-0 [@media(max-height:520px)]:gap-2 [@media(max-width:359px)_and_(max-height:640px)]:gap-2">
            {/* Keyed by text: the countdown line is wiped away top-down by the prompt in the same frame. */}
            <h1
              key={text}
              id="prompt-text"
              className="prompt-text font-mono text-[32px] leading-[1.15] font-medium text-balance sm:text-[40px] lg:text-[50px] [@media(max-height:520px)]:text-[30px] [@media(max-width:359px)_and_(max-height:640px)]:text-[26px]"
            >
              {text}
            </h1>
            <p className="text-[18px] text-ink-soft sm:text-[20px] [@media(max-width:359px)_and_(max-height:640px)]:text-[15px]" aria-live="polite">
              {subline}
            </p>
          </div>
          <PromptStamps />
        </div>
        {descending ? <FrameSnap frame={frameRef} /> : null}
      </div>
    </section>
  )
})

const PromptStamps = memo(function PromptStamps() {
  const wide = useMediaQuery('(min-width: 48rem)', true)
  return wide ? <TallPromptStamps /> : null
})

function TallPromptStamps() {
  const short = useMediaQuery('(max-height: 520px)', false)
  if (short) return null
  return (
    <div className="pointer-events-none absolute right-0 top-0 hidden h-full w-[230px] origin-top-right scale-[.65] md:block lg:scale-75 [@media(max-height:520px)]:hidden" aria-hidden>
      <Stamp hoverable kind="star" size={100} rotate={8} className="absolute right-[-17px] top-[14px]" />
      <Stamp hoverable kind="dot" size={149} className="absolute right-[14px] top-[113px]" />
      <Stamp hoverable kind="heart" size={128} rotate={-12} className="absolute right-[75px] top-[109px]" />
    </div>
  )
}

/**
 * The countdown card snaps into place like a frame dropped onto the canvas: pink alignment
 * guides flash, the blue selection and its handles pop on, and a size badge reads out the frame.
 * The selection holds until the prompt arrives.
 */
const FrameSnap = memo(function FrameSnap({ frame }: { frame: RefObject<HTMLDivElement | null> }) {
  const badge = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    const element = frame.current
    const label = badge.current
    if (!element || !label) return
    const updateLabel = (width: number, height: number) => {
      const text = `${Math.round(width)} × ${Math.round(height)}`
      if (label.textContent !== text) label.textContent = text
    }
    const measure = () => updateLabel(element.offsetWidth, element.offsetHeight)
    if (typeof ResizeObserver === 'undefined') {
      measure()
      return
    }

    // The badge appears as the frame settles. Use its untransformed border box after layout.
    const observer = new ResizeObserver(([entry]) => {
      const box = entry?.borderBoxSize?.[0]
      if (box) updateLabel(box.inlineSize, box.blockSize)
      else if (entry) measure()
    })
    observer.observe(element, { box: 'border-box' })
    return () => observer.disconnect()
  }, [frame])

  return (
    <div className="prompt-frame__snap" aria-hidden="true">
      <div className="prompt-frame__guides">
        <span className="prompt-frame__guide prompt-frame__guide--rows" />
        <span className="prompt-frame__guide prompt-frame__guide--columns" />
      </div>
      <SelectionFrame className="prompt-frame__selection h-full">{null}</SelectionFrame>
      <span ref={badge} className="prompt-frame__size" />
    </div>
  )
})
