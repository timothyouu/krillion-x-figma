import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type RefObject } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { CanvasCursors, type CursorReaction } from '../../components/CanvasCursors'
import { CanvasPlayerCursor } from '../../components/CanvasPlayerCursor'
import { AnswerInput } from '../../components/AnswerInput'
import { DepthGauge } from '../../components/DepthGauge'
import { DepthMeasure, type DepthMeasureCue } from '../../components/DepthMeasure'
import { DiveCanvas } from '../../components/DiveCanvas'
import { DiveTotal } from '../../components/DiveTotal'
import { ErrorScreen } from '../../components/ErrorScreen'
import { FigButton } from '../../components/FigButton'
import { FigPalStage } from '../../components/FigPalStage'
import { Nametag } from '../../components/Nametag'
import { NoEchoMessage } from '../../components/NoEchoMessage'
import { ProgressPips } from '../../components/ProgressPips'
import { PromptCard } from '../../components/PromptCard'
import { LandingAnnouncement, RevealCard } from '../../components/RevealCard'
import { SoundToggle } from '../../components/SoundToggle'
import { LoadingScreen } from '../../components/StatusPanel'
import { useMediaQuery } from '../../components/useMediaQuery'
import { DESCENT_MS, sinkDurationMs } from '../../features/dive/diveMotion'
import type { DiveState } from '../../features/dive/diveMachine'
import { animatePanFrame, capturePanPose } from '../../features/dive/framePan'
import { useAnswerViewport } from '../../features/dive/useAnswerViewport'
import { useCountdown } from '../../features/dive/useCountdown'
import { useDive } from '../../features/dive/useDive'
import { useNoEchoErrand } from '../../features/dive/useRevealErrands'
import { primeResults } from '../../features/results/useResults'
import { useSoundCue } from '../../lib/sound'
import { formatDepth } from '../../lib/tiers'
import { loadResultsRoute } from './lazyRoutes'

function readAutoStart(state: unknown): boolean {
  return typeof state === 'object' && state !== null && (state as { autoStart?: unknown }).autoStart === true
}

/** A server-rejected guess (never typing or the pending check). */
function noEchoId(state: DiveState): string | null {
  return state.phase === 'answering' && state.noEcho !== null && state.attempt > 0 ? `miss-${state.round}-${state.attempt}` : null
}

/**
 * The in-lane crew reaction for a confirmed outcome. Rare reveals get a crew errand to the chip
 * instead (TierLadder), and so does a no-echo whenever there is a safe spot for it, so one outcome
 * never triggers two reactions.
 */
function guessReaction(state: DiveState, noEchoByErrand: boolean): CursorReaction | undefined {
  const { reveal, round } = state
  if (state.phase === 'reveal' && reveal) {
    if (reveal.accepted && reveal.points >= 60) return undefined
    return { id: `reveal-${round}`, kind: reveal.accepted ? 'landed' : 'timeout', tier: reveal.tier ?? 'no_echo' }
  }
  const missId = noEchoId(state)
  if (missId && !noEchoByErrand) return { id: missId, kind: 'no-echo', tier: 'no_echo' }
}

/** Sound cues read straight from dive state; each fires once per new key (see useSoundCue). */
function useDiveSounds(state: DiveState) {
  // The prompt text replaces "Panning…" when the round's answering phase begins.
  useSoundCue(state.phase === 'answering' && state.prompt ? `prompt-${state.round}` : null, 'prompt')
  useSoundCue(noEchoId(state), 'miss')
  const { correction } = state
  useSoundCue(correction ? `${state.round}-${state.attempt}-${correction.input}-${correction.suggestion}` : null, 'didYouMean')
}

/** A scored landing draws the blue depth measurement beside the ruler or under the HUD tag. */
function measureCue(state: DiveState, fallMs: number): DepthMeasureCue | null {
  const { reveal } = state
  if (state.phase !== 'reveal' || !reveal?.accepted || reveal.points <= 0 || fallMs <= 0) return null
  return { id: `measure-${reveal.round}`, depthPx: reveal.depthM, fallMs }
}

export function DiveRoute() {
  const navigate = useNavigate()
  const location = useLocation()
  const surfaced = useRef(false)
  const mainRef = useRef<HTMLElement>(null)
  const answerArea = useRef<HTMLDivElement>(null)
  const [outgoing, setOutgoing] = useState<{ state: DiveState; pose: NonNullable<ReturnType<typeof capturePanPose>> } | null>(null)
  const { state, countdownLeft, submit, complete, editAnswer, start, descend, retry } = useDive(readAutoStart(location.state))
  useAnswerViewport(answerArea, state.phase === 'answering' || state.phase === 'checking')
  const lastReveal = state.phase === 'reveal' && (state.reveal?.finished || state.round >= state.roundCount)
  const noEchoByErrand = useNoEchoErrand(answerArea, noEchoId(state), state.round + state.attempt)
  useDiveSounds(state)

  useLayoutEffect(() => {
    if (!outgoing) return
    const frame = mainRef.current?.querySelector<HTMLElement>('[data-pan-frame]')
    if (frame) return animatePanFrame(frame, outgoing.pose, DESCENT_MS, () => setOutgoing(null))
    setOutgoing(null)
  }, [outgoing])

  // The server marks the dive finished when the last round resolves. Fetch the results route and
  // data during the last reveal, so Surface goes straight to the rising results page.
  useEffect(() => {
    if (!lastReveal) return
    void loadResultsRoute()
    primeResults()
  }, [lastReveal])

  useEffect(() => {
    if (state.phase === 'needs_join') navigate('/', { replace: true })
    else if (state.phase === 'closed') navigate('/closed', { replace: true })
    else if (state.phase === 'finished') {
      navigate('/results', { replace: true, state: surfaced.current ? { surfaced: true } : null })
    }
  }, [state.phase, navigate])

  // Keep the canvas (not a loading screen) for the frame before /results takes over the surfacing.
  if (state.phase === 'finished' && surfaced.current) return <DiveCanvas depthM={state.depthM} round={state.round} duration={DESCENT_MS} />
  if (state.phase === 'error' && state.error) return <ErrorScreen code={state.error} onRetry={retry} />
  if (state.phase === 'loading' || state.phase === 'needs_join' || state.phase === 'closed' || state.phase === 'finished') {
    return <LoadingScreen />
  }

  const reaction = guessReaction(state, noEchoByErrand)
  const sinkTime = state.reveal?.accepted ? sinkDurationMs(state.reveal.tier) : 0
  const measure = measureCue(state, sinkTime)
  const isDescending = state.phase === 'countdown' ||
    (state.phase === 'starting' && state.prompt === null && state.countdownSeconds > 0)
  const cue = sinkTime > 0 ? 'land-' + state.round : isDescending ? 'descend-' + state.round : undefined

  // Capture the outgoing pose before dispatching the descent.
  function panOutgoingFrame(button: HTMLButtonElement) {
    // Pan removes this focused button. Release focus before changing the frame so the browser
    // does not force a layout for blur in the middle of React's commit.
    if (document.activeElement === button) button.blur()
    if (state.countdownSeconds <= 0) return
    const frame = mainRef.current?.querySelector<HTMLElement>('[data-pan-frame]')
    const pose = frame ? capturePanPose(frame, window.innerHeight) : null
    if (pose) setOutgoing({ state, pose })
  }

  function advance(event: MouseEvent<HTMLButtonElement>) {
    surfaced.current = lastReveal
    // The last round surfaces to /results, which has its own motion.
    if (!surfaced.current) panOutgoingFrame(event.currentTarget)
    descend()
  }

  function startPanning(event: MouseEvent<HTMLButtonElement>) {
    panOutgoingFrame(event.currentTarget)
    start()
  }

  return (
    <div className="overflow-x-clip">
      <DiveCanvas
        depthM={state.depthM}
        round={state.round}
        duration={sinkTime || DESCENT_MS}
        cue={cue}
        descending={isDescending}
        playerName={state.displayName}
        roundCount={state.roundCount}
        previous={state.previous}
      />
      <DepthGauge depthM={state.depthM} duration={sinkTime || DESCENT_MS} measure={measure} />
      <CanvasCursors scene="dive" layout="margins" reaction={reaction} />
      <CanvasPlayerCursor nickname={state.displayName} />
      <main
        ref={mainRef}
        className="relative z-10 mx-auto flex min-h-[min(950px,var(--app-safe-height))] w-full max-w-[882px] flex-col px-4 pb-6 sm:px-6 lg:px-0"
        style={{ '--descent-duration': DESCENT_MS + 'ms' } as CSSProperties}
      >
        <LandingAnnouncement reveal={state.phase === 'reveal' ? state.reveal : null} />
        <Hud state={state} motionDuration={sinkTime || DESCENT_MS} measure={measure} />
        <DiveFrame state={outgoing?.state ?? state} exiting={outgoing !== null} />
        <DiveBody
          state={state}
          countdownLeft={countdownLeft}
          sinkTime={sinkTime}
          reaction={reaction}
          answerArea={answerArea}
          submit={submit}
          editAnswer={editAnswer}
          complete={complete}
          start={startPanning}
          descend={advance}
        />
      </main>
    </div>
  )
}

function Hud({ state, motionDuration, measure }: { state: DiveState; motionDuration: number; measure: DepthMeasureCue | null }) {
  return (
    <header className="flex h-16 shrink-0 items-center justify-between gap-3 sm:h-[60px] [@media(max-height:520px)]:h-12 [@media(max-width:359px)_and_(max-height:640px)]:h-12">
      <span className="relative">
        <Nametag>
          <span className="sr-only">Depth </span>
          <span className="font-mono tabular">
            <DiveTotal value={state.depthM} format={formatDepth} duration={motionDuration} />
          </span>
        </Nametag>
        {measure ? <DepthMeasure key={measure.id} variant="hud" depthPx={measure.depthPx} fallMs={measure.fallMs} /> : null}
      </span>
      <ProgressPips pips={state.pips} current={state.round} />
      <span className="flex items-center gap-2">
        <Nametag>
          <span className="font-mono tabular">
            <DiveTotal value={state.score} format={String} duration={motionDuration} />
            <span className="text-mute">/{state.maxScore}</span>
          </span>
          <span className="sr-only"> points</span>
        </Nametag>
        <SoundToggle className="size-9! [@media(max-height:520px)]:size-8!" />
      </span>
    </header>
  )
}

function DiveFrame({ state, exiting }: { state: DiveState; exiting: boolean }) {
  if (state.phase === 'reveal' && state.reveal) {
    return <RevealCard reveal={state.reveal} roundCount={state.roundCount} promptText={state.prompt?.text ?? null} figpalSlug={state.figpalSlug} exiting={exiting} />
  }
  if (state.phase !== 'between') return null
  return (
    <section className="flex w-full flex-col gap-[5px]" aria-live="polite" data-pan-frame>
      <Nametag>
        Prompt {state.round} of {state.roundCount}
      </Nametag>
      <div className="flex min-h-[220px] flex-col justify-center gap-4 border border-line bg-paper px-6 py-10 sm:px-16" data-pan-select>
        <p className="font-mono text-[32px] font-medium leading-[1.15] sm:text-[44px]">Next prompt is waiting.</p>
        <p className="text-[18px] text-ink-soft sm:text-[20px]">The clock starts 3 seconds after you pan.</p>
      </div>
    </section>
  )
}

interface DiveBodyProps {
  state: DiveState
  countdownLeft: number | null
  sinkTime: number
  reaction?: CursorReaction
  /** Wraps the no-echo line and the answer form; the no-echo errand keeps clear of it. */
  answerArea: RefObject<HTMLDivElement | null>
  submit: (answer: string) => void
  editAnswer: () => void
  complete: (prefix: string, signal: AbortSignal) => Promise<string | null>
  start: (event: MouseEvent<HTMLButtonElement>) => void
  descend: (event: MouseEvent<HTMLButtonElement>) => void
}

function DiveBody({ state, countdownLeft, sinkTime, reaction, answerArea, submit, complete, editAnswer, start, descend }: DiveBodyProps) {
  const live = state.phase === 'countdown' || state.phase === 'answering' || state.phase === 'checking'
  const clock = useCountdown(state.prompt, live)
  const lastRound = state.reveal?.finished || state.round >= state.roundCount

  if (state.phase === 'reveal' && state.reveal) {
    return (
      <>
        <Stage reaction={reaction} slug={sinkTime ? state.figpalSlug : undefined} sinkTime={sinkTime} sinkDepth={state.reveal.depthM} />
        <div className="flex justify-center pt-2">
          <FigButton icon={lastRound ? 'up' : 'down'} onClick={descend} ref={focusAdvance}>
            {lastRound ? 'Zoom to fit' : 'Pan deeper'}
          </FigButton>
        </div>
      </>
    )
  }

  if (state.phase === 'between') {
    return (
      <>
        <Stage slug={state.figpalSlug} />
        <div className="flex justify-center pt-2">
          <FigButton icon="down" onClick={start} ref={focusAdvance}>
            Pan deeper
          </FigButton>
        </div>
      </>
    )
  }

  // starting (countdown, then fetching the prompt), countdown, answering, checking, finishing
  const prompt = state.prompt
  const starting = state.phase === 'starting'
  if (!prompt && !starting) return null
  const pending = starting || clock?.phase === 'countdown'
  let seconds = clock?.displaySeconds ?? 0
  if (state.phase === 'finishing') seconds = 0
  else if (starting && countdownLeft !== null) seconds = countdownLeft
  else if (starting && !prompt) seconds = state.countdownSeconds
  let subline = 'Rarer answers pan deeper'
  // Resuming after a refresh: the server clock is already running, so there is no countdown to show.
  const resuming = starting && prompt !== null && countdownLeft === null
  if (pending) subline = seconds > 0 && !resuming ? `The clock starts in ${seconds}` : 'Here it comes'
  else if (state.phase === 'checking') subline = 'checking the board…'
  else if (state.phase === 'finishing') subline = 'time’s up · zooming out…'

  const inputEnabled = state.phase === 'answering'

  return (
    <>
      <PromptCard
        key={state.round}
        round={state.round}
        roundCount={state.roundCount}
        theme={pending ? '' : (prompt?.theme ?? '')}
        descending={pending && !resuming && state.countdownSeconds > 0}
        text={pending ? 'Panning…' : (prompt?.text ?? '')}
        subline={subline}
      />
      <Stage slug={state.figpalSlug} descending={pending} reaction={reaction} aside={!pending} compact={state.correction !== null} />
      <div ref={answerArea} className="flex flex-col gap-1 pb-[var(--answer-keyboard-space,0px)]">
        <NoEchoMessage input={state.noEcho} attempt={state.attempt} />
        <AnswerInput
          resetKey={`${state.round}-${state.attempt}`}
          disabled={!inputEnabled}
          checking={state.phase === 'checking'}
          seconds={seconds}
          pending={pending}
          expired={state.phase === 'finishing'}
          prompt={prompt}
          correction={state.correction}
          onEdit={editAnswer}
          onComplete={complete}
          onSubmit={submit}
        />
      </div>
    </>
  )
}

function focusAdvance(button: HTMLButtonElement | null) {
  button?.focus({ preventScroll: true })
}

interface StageProps {
  slug?: string
  reaction?: CursorReaction
  descending?: boolean
  /** The timed question is up: compact cursors step out of the way of the prompt and input. */
  aside?: boolean
  compact?: boolean
  sinkTime?: number
  sinkDepth?: number
}

const Stage = memo(function Stage({ slug, reaction, descending = false, aside = false, compact = false, sinkTime = 0, sinkDepth = 0 }: StageProps) {
  const showFigPal = useMediaQuery('(min-width: 40rem) and (min-height: 761px)', true)
  const sinking = sinkTime > 0
  const sinkStyle = sinking ? {
    '--figpal-distance': Math.min(120, 40 + sinkDepth * 0.08) + 'px',
    '--figpal-duration': sinkTime + 'ms',
  } as CSSProperties : undefined

  return (
    <div className={'relative flex min-h-4 flex-1 items-center justify-center [@media(max-height:520px)]:py-0 ' + (compact ? 'py-1' : 'py-2 sm:py-4') + (sinking ? ' overflow-clip' : '')}>
      <CanvasCursors scene="dive" layout="compact" reaction={reaction} aside={aside} />
      {slug && showFigPal ? (
        <div
          className={'hidden sm:[@media(min-height:761px)]:block ' + (sinking ? 'dive-figpal-sink' : '')}
          style={sinkStyle}
        >
          <FigPalStage
            slug={slug}
            width={sinking || compact ? 88 : 120}
            glow={!sinking && !descending}
            bob={!descending && !sinking}
            className={descending ? 'dive-figpal-descend' : ''}
          />
        </div>
      ) : null}
    </div>
  )
})
