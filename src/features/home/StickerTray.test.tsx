import { act, fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FigPalPicker } from '../../components/FigPalPicker'
import { FIGPALS } from '../../lib/figpals'
import { StickerLayer, StickerTray } from './StickerTray'
import { useStickerBoard } from './useStickerBoard'

function Board() {
  const mainRef = useRef<HTMLElement>(null)
  const board = useStickerBoard(mainRef)
  return (
    <main ref={mainRef} data-testid="main">
      <StickerLayer stickers={board.stickers} hidden={false} />
      <StickerTray board={board} />
    </main>
  )
}

const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect

describe('StickerTray keyboard', () => {
  beforeEach(() => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
      cb(0)
      return 0
    })
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.tagName === 'MAIN' ? rect(0, 0, 1280, 800) : rect(0, 0, 0, 0)
    })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('keeps board geometry and its resize observer idle until a stamp is placed', () => {
    const observe = vi.fn()
    const disconnect = vi.fn()
    let onResize: ResizeObserverCallback | undefined
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) {
        onResize = callback
      }
      observe = observe
      disconnect = disconnect
    })
    render(<Board />)
    const rectRead = vi.mocked(HTMLElement.prototype.getBoundingClientRect)
    expect(observe).not.toHaveBeenCalled()
    expect(rectRead).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'star stamp' }), { detail: 0 })
    expect(observe).toHaveBeenCalledExactlyOnceWith(screen.getByTestId('main'))
    rectRead.mockClear()
    const resize = onResize
    if (!resize) throw new Error('The board did not attach a resize observer')
    act(() => resize([], {} as ResizeObserver))
    expect(rectRead).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(disconnect).toHaveBeenCalledOnce()
  })

  it('places a stamp with Enter/Space activation and announces it', () => {
    const { container } = render(<Board />)
    const star = screen.getByRole('button', { name: 'star stamp' })
    // Keyboard activation of a button is a click with detail 0.
    fireEvent.click(star, { detail: 0 })
    expect(container.querySelectorAll('.home-sticker')).toHaveLength(1)
    expect(screen.getByText('Stamp placed')).toBeInTheDocument()
    expect(star).toHaveAttribute('aria-pressed', 'false')
  })

  it('keeps at most 8 stamps and clears them', () => {
    const { container } = render(<Board />)
    const heart = screen.getByRole('button', { name: 'heart stamp' })
    for (let i = 0; i < 10; i++) fireEvent.click(heart, { detail: 0 })
    expect(container.querySelectorAll('.home-sticker')).toHaveLength(8)
    const placed = container.querySelector('.home-sticker')?.parentElement
    expect(placed).toHaveAttribute('aria-hidden', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(container.querySelectorAll('.home-sticker')).toHaveLength(0)
    expect(screen.getByText('Stamps cleared')).toBeInTheDocument()
  })

  it('arms on a pointer click, places on the next board tap, and disarms with Escape', () => {
    const { container } = render(<Board />)
    const star = screen.getByRole('button', { name: 'star stamp' })
    fireEvent.click(star, { detail: 1 })
    expect(star).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Tap the board to place')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(star).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(star, { detail: 1 })
    act(() => {
      fireEvent.click(screen.getByTestId('main'), { detail: 1, clientX: 100, clientY: 300 })
    })
    expect(container.querySelectorAll('.home-sticker')).toHaveLength(1)
    expect(star).toHaveAttribute('aria-pressed', 'false')
  })
})

// jsdom has no PointerEvent; a MouseEvent with pointerId and pointerType is enough here.
class TestPointerEvent extends MouseEvent {
  pointerId: number
  pointerType: string
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init)
    this.pointerId = init.pointerId ?? 0
    this.pointerType = init.pointerType ?? 'mouse'
  }
}

describe('StickerTray mouse drag', () => {
  beforeEach(() => {
    vi.stubGlobal('PointerEvent', TestPointerEvent)
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.tagName === 'MAIN' ? rect(0, 0, 1280, 800) : rect(0, 0, 0, 0)
    })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('drags a stamp onto the board and swallows the trailing click', () => {
    const { container } = render(<Board />)
    const star = screen.getByRole('button', { name: 'star stamp' })
    fireEvent.pointerDown(star, { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 20, clientY: 700 })
    fireEvent.pointerMove(window, { pointerId: 1, pointerType: 'mouse', clientX: 60, clientY: 500 })
    expect(document.querySelector('.home-sticker-ghost')).not.toBeNull()
    fireEvent.pointerUp(window, { pointerId: 1, pointerType: 'mouse', clientX: 120, clientY: 300 })
    expect(container.querySelectorAll('.home-sticker')).toHaveLength(1)
    expect(document.querySelector('.home-sticker-ghost')).toBeNull()
    fireEvent.click(star, { detail: 1 })
    expect(star).toHaveAttribute('aria-pressed', 'false')
  })
})

describe('FigPalPicker keyboard (unchanged)', () => {
  beforeEach(() => {
    // jsdom has no layout, so no scrollIntoView.
    Element.prototype.scrollIntoView = vi.fn()
  })

  it('selects and focuses with arrows, keeps roving tabindex, and closes on Escape', () => {
    const first = FIGPALS[0]!
    const second = FIGPALS[1]!
    const onSelect = vi.fn()
    const onClose = vi.fn()
    const { rerender } = render(<FigPalPicker selected={first.slug} onSelect={onSelect} onClose={onClose} />)
    const radios = screen.getAllByRole('radio')
    expect(radios[0]).toHaveFocus()
    expect(radios[0]).toHaveAttribute('tabindex', '0')
    expect(radios[1]).toHaveAttribute('tabindex', '-1')
    fireEvent.keyDown(radios[0]!, { key: 'ArrowRight' })
    expect(onSelect).toHaveBeenCalledWith(second.slug)
    expect(radios[1]).toHaveFocus()
    rerender(<FigPalPicker selected={second.slug} onSelect={onSelect} onClose={onClose} />)
    expect(screen.getAllByRole('radio')[1]).toHaveAttribute('aria-checked', 'true')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument()
  })
})
