import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DepthGauge } from './DepthGauge'
import { DescentBoard } from './DescentBoard'
import { PromptCard } from './PromptCard'

function DiveChrome() {
  return (
    <>
      <DepthGauge depthM={400} duration={980} />
      <DescentBoard round={2} roundCount={5} playerName="Test" previous={null} depthM={400} />
      <PromptCard round={2} roundCount={5} theme="" descending={false} text="A prompt" subline="Rarer answers go deeper" />
    </>
  )
}

interface Viewport {
  width: number
  height: number
}

function setUpMedia(initial: Viewport, legacy: boolean) {
  let viewport = initial
  const subscriptions = new Map<string, Set<() => void>>()

  function matches(query: string, size: Viewport): boolean {
    switch (query) {
      case '(min-width: 1280px)': return size.width >= 1280
      case '(max-width: 639px)': return size.width <= 639
      case '(min-width: 48rem)': return size.width >= 768
      case '(max-height: 520px)': return size.height <= 520
      default: throw new Error('Unexpected viewport query: ' + query)
    }
  }

  vi.stubGlobal('matchMedia', (query: string) => {
    const listeners = subscriptions.get(query) ?? new Set<() => void>()
    subscriptions.set(query, listeners)
    const add = (listener: () => void) => { listeners.add(listener) }
    const remove = (listener: () => void) => { listeners.delete(listener) }
    return {
      get matches() { return matches(query, viewport) },
      ...(legacy ? { addListener: add, removeListener: remove } : {
        addEventListener: (_type: string, listener: () => void) => add(listener),
        removeEventListener: (_type: string, listener: () => void) => remove(listener),
      }),
    }
  })

  function resize(width: number, height: number) {
    const before = viewport
    viewport = { width, height }
    act(() => {
      for (const [query, listeners] of subscriptions) {
        if (matches(query, before) !== matches(query, viewport)) {
          for (const listener of listeners) listener()
        }
      }
    })
  }

  const activeListeners = () => [...subscriptions.values()].reduce((count, listeners) => count + listeners.size, 0)
  return { activeListeners, resize }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('responsive Dive decoration mounts', () => {
  it.each([false, true])('mounts only visible decoration and follows breakpoint changes (legacy media events: %s)', (legacy) => {
    const { activeListeners, resize } = setUpMedia({ width: 390, height: 844 }, legacy)
    const { container, unmount } = render(<DiveChrome />)

    const rulerMarks = () => container.querySelectorAll('.dive-depth-gauge__mark')
    const nearItems = () => container.querySelectorAll('.dive-board__section--near .dive-board__item')
    const farItems = () => container.querySelectorAll('.dive-board__section--far .dive-board__item')
    const stamps = () => container.querySelectorAll('.prompt-frame .stamp-preview')

    expect(rulerMarks()).toHaveLength(0)
    expect(nearItems()).toHaveLength(3)
    expect(farItems()).toHaveLength(0)
    expect(stamps()).toHaveLength(0)

    // The CSS hides the far group at max-width 639px, including fractional viewport widths.
    resize(639.5, 800)
    expect(farItems()).toHaveLength(3)
    resize(768, 1024)
    expect(rulerMarks()).toHaveLength(0)
    expect(farItems()).toHaveLength(3)
    expect(stamps()).toHaveLength(3)

    resize(844, 520)
    expect(farItems()).toHaveLength(3)
    expect(stamps()).toHaveLength(0)

    resize(1280, 832)
    expect(rulerMarks()).toHaveLength(51)
    expect(stamps()).toHaveLength(3)

    resize(390, 844)
    expect(rulerMarks()).toHaveLength(0)
    expect(nearItems()).toHaveLength(3)
    expect(farItems()).toHaveLength(0)
    expect(stamps()).toHaveLength(0)
    expect(activeListeners()).toBe(3)
    unmount()
    expect(activeListeners()).toBe(0)
  })

  it('retains the original CSS-controlled markup if matchMedia is unavailable', () => {
    vi.stubGlobal('matchMedia', undefined)
    const { container } = render(<DiveChrome />)
    expect(container.querySelectorAll('.dive-depth-gauge__mark')).toHaveLength(51)
    expect(container.querySelectorAll('.dive-board__section--far .dive-board__item')).toHaveLength(3)
    expect(container.querySelectorAll('.prompt-frame .stamp-preview')).toHaveLength(3)
  })
})
