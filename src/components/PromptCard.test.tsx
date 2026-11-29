import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PromptCard } from './PromptCard'

const renders = vi.hoisted(() => ({
  selection: vi.fn(),
  stamp: vi.fn(),
}))

vi.mock('./SelectionFrame', () => ({
  SelectionFrame: () => {
    renders.selection()
    return null
  },
}))

vi.mock('./Stamp', () => ({
  Stamp: () => {
    renders.stamp()
    return null
  },
}))

const prompt = {
  round: 2,
  roundCount: 5,
  theme: '',
  descending: true,
  text: 'Panning…',
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('PromptCard countdown chrome', () => {
  it('updates the measured badge and countdown copy without rerendering static decorations', () => {
    const observers: Array<(width: number, height: number) => void> = []
    const disconnect = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: (entries: Array<{ borderBoxSize: ResizeObserverSize[] }>) => void) {
        observers.push((width, height) => callback([{ borderBoxSize: [{ inlineSize: width, blockSize: height }] }]))
      }

      observe() {}
      disconnect = disconnect
    })

    const { container, rerender, unmount, getByText } = render(
      <PromptCard {...prompt} subline="The clock starts in 3" />,
    )
    const guides = container.querySelector('.prompt-frame__guides')
    expect(guides?.parentElement).toHaveClass('prompt-frame__snap')
    expect(guides?.parentElement).toHaveAttribute('aria-hidden', 'true')
    expect(guides?.children).toHaveLength(2)
    expect(guides?.firstElementChild).toHaveClass('prompt-frame__guide--rows')
    expect(guides?.lastElementChild).toHaveClass('prompt-frame__guide--columns')
    expect(container.querySelector('.prompt-frame__size')).toBeEmptyDOMElement()
    expect(observers).toHaveLength(1)
    const resize = observers[0]
    if (!resize) throw new Error('Countdown size observation was not attached')

    act(() => resize(358.4, 145.6))
    expect(container.querySelector('.prompt-frame__size')).toHaveTextContent('358 × 146')

    rerender(<PromptCard {...prompt} subline="The clock starts in 2" />)
    rerender(<PromptCard {...prompt} subline="The clock starts in 1" />)
    expect(getByText('The clock starts in 1')).toBeInTheDocument()

    act(() => resize(736, 194))
    expect(container.querySelector('.prompt-frame__size')).toHaveTextContent('736 × 194')
    expect(renders.selection).toHaveBeenCalledTimes(1)
    expect(renders.stamp).toHaveBeenCalledTimes(3)

    unmount()
    expect(disconnect).toHaveBeenCalledOnce()
  })
})
