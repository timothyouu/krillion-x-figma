import { memo, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import type { DivePrompt } from '../features/dive/diveMachine'
import { clearLift, rememberLift } from '../features/dive/diveMotion'
import { readClock } from '../lib/clock'
import type { AnswerCorrection } from '../lib/types'
import { canAnimate } from '../lib/motion/reducedMotion'
import { playSound, useSoundCue } from '../lib/sound'
import { FigButton } from './FigButton'
import { SelectionFrame } from './SelectionFrame'
import { Timer } from './Timer'
import { usePrefersReducedMotion } from './usePrefersReducedMotion'

const SNAP_BACK_MS = 260
const COMPLETION_DELAY_MS = 180
/** Resting offset of the picked-up answer (matches the end of the answer-pickup keyframes). */
const LIFT_OFFSET = { x: 4, y: -14 }

interface AnswerInputProps {
  /** Changes per round and per rejected answer: clears the box and refocuses it. */
  resetKey: string
  disabled: boolean
  checking: boolean
  seconds: number
  pending: boolean
  /** The clock ran out: the box deselects while the round finishes. */
  expired?: boolean
  prompt: DivePrompt | null
  correction?: AnswerCorrection | null
  onEdit?: () => void
  onComplete?: (prefix: string, signal: AbortSignal) => Promise<string | null>
  onSubmit: (answer: string) => void
}

type Lift = { text: string; returning: boolean }
type Completion = { prefix: string; resetKey: string; text: string }

function caretAtEnd(input: HTMLInputElement): boolean {
  return input.selectionStart === input.value.length && input.selectionEnd === input.value.length
}

/** Oscar's bottom nav (108:12991): timer, answer box with selection handles, time bar, ENTER. */
export function AnswerInput({ resetKey, disabled, checking, seconds, pending, expired = false, prompt, correction, onEdit, onComplete, onSubmit }: AnswerInputProps) {
  const [value, setValue] = useState('')
  const [lift, setLift] = useState<Lift | null>(null)
  const [completion, setCompletion] = useState<Completion | null>(null)
  const [atEnd, setAtEnd] = useState(true)
  const [composing, setComposing] = useState(false)
  const [scrollLeft, setScrollLeft] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const liftRef = useRef<HTMLSpanElement>(null)
  const urgent = !pending && !expired && seconds <= 5 && seconds > 0
  const canComplete = !disabled && !pending && !expired && !correction && atEnd && !composing
  const completionText = canComplete && completion?.resetKey === resetKey && completion.prefix === value
    ? completion.text : null

  useEffect(() => {
    setValue('')
  }, [resetKey])

  useEffect(() => {
    if (!disabled) inputRef.current?.focus()
  }, [disabled, resetKey])

  useEffect(() => {
    if (!onComplete || !canComplete || value.trimStart().length < 3 || value.length >= 100) return
    const request = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const text = await onComplete(value, request.signal)
        if (request.signal.aborted) return
        setCompletion(text && text.length > value.length && text.length <= 100 && text.startsWith(value)
          ? { prefix: value, resetKey, text } : null)
      } catch {
        // Typing and submitting continue if the suggestion request fails.
      }
    }, COMPLETION_DELAY_MS)
    return () => {
      window.clearTimeout(timer)
      request.abort()
    }
  }, [canComplete, onComplete, resetKey, value])

  useSoundCue(completionText ? `${resetKey}:${completionText}` : null, 'suggest')

  function acceptCompletion() {
    if (!completionText) return
    setValue(completionText)
    setCompletion(null)
    inputRef.current?.focus()
    playSound('suggestPick')
  }

  // Record where the lifted answer hovers so the reveal can carry it to the tier ladder.
  useLayoutEffect(() => {
    const element = liftRef.current
    if (!lift || lift.returning || !element) return
    const rect = element.getBoundingClientRect()
    rememberLift(new DOMRect(rect.left + LIFT_OFFSET.x, rect.top + LIFT_OFFSET.y, rect.width, rect.height))
  }, [lift])

  // Checking ended without a reveal (no echo or time up): drop the answer back into the box.
  useEffect(() => {
    if (checking || !lift || lift.returning) return
    clearLift()
    setLift({ ...lift, returning: true })
  }, [checking, lift])

  useEffect(() => {
    if (!lift?.returning) return
    const timer = window.setTimeout(() => setLift(null), SNAP_BACK_MS)
    return () => window.clearTimeout(timer)
  }, [lift])

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (disabled || value.trim() === '') return
    setLift({ text: value.trim(), returning: false })
    onSubmit(value)
  }

  const lifted = lift !== null && !lift.returning

  return (
    <div>
      <form
        onSubmit={handleSubmit}
        className={'answer-box flex w-full items-center gap-3 sm:gap-4 max-[359px]:grid max-[359px]:grid-cols-[auto_minmax(0,1fr)]' + (urgent ? ' answer-box--urgent' : '') + (expired ? ' answer-box--expired' : '')}
        aria-busy={checking}
      >
        <Timer seconds={seconds} pending={pending} />
        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <SelectionFrame className="w-full">
            <label className="sr-only" htmlFor="answer">
              Your answer
            </label>
            <div className="relative">
              <input
                ref={inputRef}
                id="answer"
                name="answer"
                type="text"
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint={correction ? 'done' : 'go'}
                aria-autocomplete={onComplete ? 'inline' : undefined}
                aria-keyshortcuts={completionText ? 'Tab ArrowRight' : undefined}
                aria-describedby={correction ? 'answer-correction' : completionText ? 'answer-completion' : undefined}
                maxLength={100}
                value={value}
                disabled={disabled && !checking}
                aria-readonly={checking || undefined}
                onFocus={(event) => setAtEnd(caretAtEnd(event.currentTarget))}
                onBlur={() => setAtEnd(false)}
                onSelect={(event) => setAtEnd(caretAtEnd(event.currentTarget))}
                onCompositionStart={() => setComposing(true)}
                onCompositionEnd={() => setComposing(false)}
                onScroll={(event) => setScrollLeft(event.currentTarget.scrollLeft)}
                onKeyDown={(event) => {
                  if (!completionText || event.nativeEvent.isComposing) return
                  if (event.key === 'Escape') {
                    setCompletion(null)
                    return
                  }
                  if ((event.key === 'Tab' || event.key === 'ArrowRight') &&
                      !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey &&
                      caretAtEnd(event.currentTarget)) {
                    event.preventDefault()
                    acceptCompletion()
                  }
                }}
                onChange={(event) => {
                  if (disabled) return
                  setValue(event.currentTarget.value)
                  setAtEnd(caretAtEnd(event.currentTarget))
                  if (correction) onEdit?.()
                }}
                placeholder={pending ? 'GET READY' : 'YOUR ANSWER'}
                className={'h-[51px] w-full bg-paper pl-5 pr-3 font-mono text-[20px] text-ink outline-none placeholder:text-ink-soft disabled:text-mute' + (lifted ? ' text-transparent!' : '') + (lift ? ' placeholder:text-transparent' : '')}
              />
              {completionText ? (
                <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-5 right-3 flex items-center overflow-hidden whitespace-pre font-mono text-[20px] text-ink-soft">
                  <span style={{ transform: `translateX(-${scrollLeft}px)` }}>
                    <span className="invisible">{value}</span>{completionText.slice(value.length)}
                  </span>
                </span>
              ) : null}
            </div>
            {lift ? (
              <span
                key={lift.returning ? 'return' : 'lift'}
                ref={liftRef}
                className={'answer-lift' + (lift.returning ? ' answer-lift--return' : '')}
                aria-hidden="true"
              >
                <SelectionFrame className="max-w-full">
                  <span className="block truncate bg-paper px-1.5 py-0.5 font-mono text-[20px] leading-[26px] text-ink">{lift.text}</span>
                </SelectionFrame>
              </span>
            ) : null}
          </SelectionFrame>
          <AnswerTimeBar prompt={prompt} pending={pending} expired={expired} urgent={urgent} />
        </div>
        <FigButton
          type="submit"
          icon={correction ? 'none' : 'enter'}
          disabled={disabled}
          className={'shrink-0 max-[359px]:col-start-2 max-[359px]:justify-self-end' + (correction ? ' min-h-11 text-ink! max-sm:text-[16px]!' : '')}
        >
          {checking ? 'Wait' : correction ? 'Confirm' : 'Enter'}
        </FigButton>
      </form>
      <div role="status" aria-atomic="true">
        {correction ? (
          <p id="answer-correction" className="mt-2.5 w-fit max-w-full rounded-sm bg-select-ice px-3 py-2 text-[14px] leading-snug wrap-anywhere text-select-deep sm:text-[15px]">
            Did you mean <strong className="font-semibold text-ink">{correction.suggestion}</strong>?
          </p>
        ) : completionText ? (
          <>
            <span id="answer-completion" className="sr-only">Suggestion {completionText}. Press Tab or right arrow to fill.</span>
            <button
              type="button"
              aria-label={`Use suggestion ${completionText}`}
              className="mt-1 inline-flex min-h-11 max-w-full items-center gap-1 rounded-sm px-2 text-left text-sm text-select-deep hover:bg-select-ice focus-visible:outline-2"
              onPointerDown={(event) => event.preventDefault()}
              onClick={acceptCompletion}
            >
              <span className="truncate sm:hidden">{completionText}</span>
              <span className="hidden sm:inline">Use suggestion</span>
              <kbd className="hidden rounded border px-1 font-mono text-xs sm:inline">Tab</kbd>
            </button>
          </>
        ) : null}
      </div>
    </div>
  )
}

const FALLBACK_TIME_BAR_MS = 100

function scaleBar(fraction: number): string {
  return `scaleX(${fraction})`
}

/** The bar runs against the same deadline as the digits without rendering React on every step. */
const AnswerTimeBar = memo(function AnswerTimeBar({
  prompt,
  pending,
  expired,
  urgent,
}: Pick<AnswerInputProps, 'prompt' | 'pending'> & { expired: boolean; urgent: boolean }) {
  const barRef = useRef<HTMLDivElement>(null)
  const reduced = usePrefersReducedMotion()

  useLayoutEffect(() => {
    const bar = barRef.current
    if (!bar) return
    if (pending || expired || !prompt) {
      bar.style.transform = scaleBar(expired ? 0 : 1)
      return
    }

    const { clockStartsAtMs, deadlineMs } = prompt
    let animation: Animation | undefined
    let timer: number | undefined
    const stop = () => {
      window.clearTimeout(timer)
      animation?.cancel()
      animation = undefined
    }
    const animate = canAnimate(bar) && !reduced
    // The fallback keeps the old CSS smoothing. WAAPI owns transform in the normal path.
    bar.style.transitionProperty = animate ? 'background-color' : ''

    const read = () => readClock(Date.now(), clockStartsAtMs, deadlineMs)

    const step = (reading = read()) => {
      bar.style.transform = scaleBar(reading.fractionLeft)
      if (reading.remainingMs > 0 && !document.hidden) {
        timer = window.setTimeout(step, Math.min(FALLBACK_TIME_BAR_MS, reading.remainingMs))
      }
    }

    const sync = () => {
      stop()
      const reading = read()
      if (animate && reading.phase === 'answering' && !document.hidden) {
        bar.style.transform = scaleBar(0)
        animation = bar.animate(
          [{ transform: scaleBar(reading.fractionLeft) }, { transform: scaleBar(0) }],
          { duration: reading.remainingMs, easing: 'linear', fill: 'both' },
        )
      } else {
        step(reading)
      }
    }

    sync()
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('pageshow', sync)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('pageshow', sync)
    }
  }, [prompt, pending, expired, reduced])

  return (
    <div className="h-[5px] w-full overflow-hidden rounded-[20px] bg-line" aria-hidden>
      <div
        ref={barRef}
        className={'answer-box__time h-full w-full origin-left rounded-[20px] transition-[transform,background-color] duration-100 ease-linear ' + (urgent ? 'bg-[#f24e1e]' : 'bg-mute')}
      />
    </div>
  )
})
