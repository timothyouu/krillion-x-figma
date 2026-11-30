import { act, createEvent, fireEvent, render, screen } from '@testing-library/react'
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

function openStamps() {
  const toggle = screen.getByRole('button', { name: 'Stamps' })
  fireEvent.click(toggle)
  return toggle
}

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

    openStamps()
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
    openStamps()
    const star = screen.getByRole('button', { name: 'star stamp' })
    // Keyboard activation of a button is a click with detail 0.
    fireEvent.click(star, { detail: 0 })
    expect(container.querySelectorAll('.home-sticker')).toHaveLength(1)
    expect(screen.getByText('Stamp placed')).toBeInTheDocument()
    expect(screen.getByTestId('main')).not.toHaveAttribute('data-home-stamping')
  })

  it('keeps at most 8 stamps and clears them', () => {
    const { container } = render(<Board />)
    openStamps()
    const heart = screen.getByRole('button', { name: 'heart stamp' })
    for (let i = 0; i < 10; i++) fireEvent.click(heart, { detail: 0 })
    expect(container.querySelectorAll('.home-sticker')).toHaveLength(8)
    const placed = container.querySelector('.home-sticker')?.parentElement
    expect(placed).toHaveAttribute('aria-hidden', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(container.querySelectorAll('.home-sticker')).toHaveLength(0)
    expect(screen.getByText('Stamps cleared')).toBeInTheDocument()
  })

  it('opens with E, exits with Escape, and leaves typing shortcuts alone', () => {
    render(<Board />)
    const toggle = screen.getByRole('button', { name: 'Stamps' })
    fireEvent.keyDown(window, { key: 'e' })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')

    const input = document.createElement('input')
    screen.getByTestId('main').append(input)
    fireEvent.keyDown(input, { key: 'e' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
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

  it('keeps the tool armed for repeated stamps and grows a held stamp', () => {
    const { container } = render(<Board />)
    const toggle = openStamps()
    fireEvent.click(screen.getByRole('button', { name: 'star stamp' }), { detail: 1 })
    const main = screen.getByTestId('main')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(main).toHaveAttribute('data-home-stamping')
    const pointer = { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 120, clientY: 300 }
    fireEvent.pointerDown(main, pointer)
    fireEvent.pointerUp(main, pointer)

    const down = createEvent.pointerDown(main, pointer)
    const up = createEvent.pointerUp(main, pointer)
    Object.defineProperty(up, 'timeStamp', { value: down.timeStamp + 600 })
    fireEvent(main, down)
    fireEvent(main, up)
    const stamps = container.querySelectorAll('.home-sticker img')
    expect(stamps).toHaveLength(2)
    expect(stamps[0]).toHaveAttribute('width', '44')
    expect(stamps[1]).toHaveAttribute('width', '76')

    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.pointerDown(main, pointer)
    fireEvent.pointerUp(main, pointer)
    expect(container.querySelectorAll('.home-sticker')).toHaveLength(2)
    expect(main).not.toHaveAttribute('data-home-stamping')
  })

  it('places a touch stamp when pointerout arrives before touchend', () => {
    const { container } = render(<Board />)
    const main = screen.getByTestId('main')
    openStamps()
    fireEvent.click(screen.getByRole('button', { name: 'heart stamp' }), { detail: 1 })
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => main })
    const touch = { identifier: 1, clientX: 100, clientY: 300 }

    try {
      fireEvent.touchStart(main, { touches: [touch] })
      fireEvent.pointerOut(main, { pointerId: 1, pointerType: 'touch' })
      fireEvent.touchEnd(main, { changedTouches: [touch] })
      expect(container.querySelectorAll('.home-sticker')).toHaveLength(1)
    } finally {
      Reflect.deleteProperty(document, 'elementFromPoint')
    }
  })

  it('drags a stamp onto the board and swallows the trailing click', () => {
    const { container } = render(<Board />)
    openStamps()
    const star = screen.getByRole('button', { name: 'star stamp' })
    fireEvent.pointerDown(star, { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 20, clientY: 700 })
    fireEvent.pointerMove(window, { pointerId: 1, pointerType: 'mouse', clientX: 60, clientY: 500 })
    expect(document.querySelector('.home-sticker-ghost')).not.toBeNull()
    fireEvent.pointerUp(window, { pointerId: 1, pointerType: 'mouse', clientX: 120, clientY: 300 })
    expect(container.querySelectorAll('.home-sticker')).toHaveLength(1)
    expect(document.querySelector('.home-sticker-ghost')).toBeNull()
    expect(screen.getByRole('button', { name: 'Stamps' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByTestId('main')).not.toHaveAttribute('data-home-stamping')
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
