import { useLayoutEffect, useRef, useState } from 'react'
import { readClock, type ClockReading } from '../../lib/clock'
import type { DivePrompt } from './diveMachine'

type ClockDisplay = Pick<ClockReading, 'phase' | 'displaySeconds'>

interface ClockSnapshot {
  prompt: DivePrompt
  display: ClockDisplay
}

function readDisplay(prompt: DivePrompt): ClockDisplay {
  const { phase, displaySeconds } = readClock(Date.now(), prompt.clockStartsAtMs, prompt.deadlineMs)
  return { phase, displaySeconds }
}

/** Update React only when the displayed second or clock phase changes. */
export function useCountdown(prompt: DivePrompt | null, active: boolean): ClockDisplay | null {
  const [snapshot, setSnapshot] = useState<ClockSnapshot | null>(
    () => prompt ? { prompt, display: readDisplay(prompt) } : null,
  )
  const latest = useRef(snapshot)

  useLayoutEffect(() => {
    if (!prompt || !active) return
    const livePrompt = prompt
    let timer: number | undefined

    function sync() {
      window.clearTimeout(timer)
      const { phase, displaySeconds, remainingMs } = readClock(Date.now(), livePrompt.clockStartsAtMs, livePrompt.deadlineMs)
      const previous = latest.current
      if (previous?.prompt !== livePrompt || previous.display.phase !== phase || previous.display.displaySeconds !== displaySeconds) {
        const next = { prompt: livePrompt, display: { phase, displaySeconds } }
        latest.current = next
        setSnapshot(next)
      }
      if (remainingMs > 0 && !document.hidden) {
        const untilNextSecond = remainingMs - (displaySeconds - 1) * 1000
        timer = window.setTimeout(sync, untilNextSecond)
      }
    }

    sync()
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('pageshow', sync)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('pageshow', sync)
    }
  }, [prompt, active])

  if (!prompt) return null
  return snapshot?.prompt === prompt ? snapshot.display : readDisplay(prompt)
}
