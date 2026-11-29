import { fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CanvasPlayerCursor } from './CanvasPlayerCursor'

afterEach(() => vi.restoreAllMocks())

describe('CanvasPlayerCursor pointer work', () => {
  it('draws once per input frame and exposes the cursor once during continuous movement', async () => {
    let draw: FrameRequestCallback | undefined
    const requestFrame = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      draw = callback
      return 1
    })
    const { container } = render(<><CanvasPlayerCursor nickname="Diver" /><section /></>)
    const pointer = container.querySelector<HTMLElement>('.canvas-player-cursor')!
    const canvas = container.querySelector('section')!
    const changed: Array<string | null> = []
    const mutations = new MutationObserver((records) => changed.push(...records.map((record) => record.attributeName)))
    mutations.observe(pointer, { attributes: true, attributeFilter: ['data-visible', 'style'] })

    const move = (x: number) => {
      const event = new MouseEvent('pointermove', { bubbles: true, clientX: x, clientY: 60 })
      Object.defineProperty(event, 'pointerType', { value: 'mouse' })
      fireEvent(canvas, event)
    }
    const drawFrame = () => {
      const next = draw
      draw = undefined
      if (!next) throw new Error('Expected a pending cursor draw')
      next(performance.now())
    }

    try {
      for (let frame = 0; frame < 10; frame++) {
        for (let sample = 0; sample < 4; sample++) move(120 + frame * 4 + sample)
        drawFrame()
      }
      expect(requestFrame).toHaveBeenCalledTimes(10)
      expect(pointer.style.transform).toBe('translate3d(159px, 60px, 0)')
      move(159)
      drawFrame()
      await Promise.resolve()
      expect(changed.filter((attribute) => attribute === 'data-visible')).toHaveLength(1)
      expect(changed.filter((attribute) => attribute === 'style')).toHaveLength(10)
    } finally {
      mutations.disconnect()
    }
  })
})
