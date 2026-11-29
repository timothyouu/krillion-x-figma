import { afterEach, describe, expect, it, vi } from 'vitest'
import { animatePanFrame, capturePanPose } from './framePan'

const rect = new DOMRect(20, 40, 800, 400)

afterEach(() => vi.restoreAllMocks())

describe('outgoing frame capture', () => {
  it('keeps the existing frame mounted and freezes the captured pose', async () => {
    const source = document.createElement('section')
    source.id = 'live-frame'
    source.getBoundingClientRect = () => rect
    let finish!: () => void
    const finished = new Promise<void>((resolve) => { finish = resolve })
    const finishAnimation = { finished, cancel: vi.fn() }
    const animate = vi.fn(function (this: HTMLElement) {
      expect(this).toBe(source)
      expect(this).toBeInTheDocument()
      return finishAnimation
    })
    const originalAnimate = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'animate')
    Object.defineProperty(HTMLElement.prototype, 'animate', {
      configurable: true, value: animate,
    })

    const readElementAnimations = vi.fn(function (this: Element): Animation[] {
      return this.classList.contains('pan-test-active') ? [{ effect: { target: this } } as unknown as Animation] : []
    })
    source.getAnimations = readElementAnimations
    for (let i = 0; i < 100; i++) {
      const child = document.createElement('span')
      child.id = `child-${i}`
      child.getAnimations = readElementAnimations
      source.appendChild(child)
    }
    const active = source.children.item(10)!
    active.classList.add('pan-test-active')
    const stylesheet = document.createElement('style')
    stylesheet.textContent = '.pan-test-active { opacity: 0.35; }'

    const originalDocumentMethod = Object.getOwnPropertyDescriptor(document, 'getAnimations')
    const readDocumentAnimations = vi.fn(() => [
      { effect: { target: active } }, { effect: { target: stylesheet } }, { effect: null },
    ])
    Object.defineProperty(document, 'getAnimations', {
      configurable: true, value: readDocumentAnimations,
    })
    document.head.appendChild(stylesheet)
    document.body.appendChild(source)
    let dispose: (() => void) | null = null
    try {
      const pose = capturePanPose(source, 844)
      if (!pose) throw new Error('Expected an animated pose')
      expect(source).toHaveAttribute('id', 'live-frame')
      expect(animate).not.toHaveBeenCalled()
      const onDone = vi.fn()
      dispose = animatePanFrame(source, pose, 980, onDone)
      const overlay = document.querySelector('.dive-pan-clone')
      expect(overlay).toBe(source)
      expect(overlay).toHaveStyle({ width: '800px', height: '400px' })
      expect(overlay).toHaveAttribute('inert')
      expect(overlay).toHaveAttribute('aria-hidden', 'true')
      expect(overlay?.querySelector('[id]')).toBeNull()
      expect(overlay?.querySelector('.pan-test-active')).toHaveStyle({ opacity: '0.35' })
      expect((overlay?.querySelector('.pan-test-active') as HTMLElement).style.opacity).toBe('0.35')
      expect(readElementAnimations.mock.calls).toHaveLength(0)
      expect(readDocumentAnimations).toHaveBeenCalledOnce()
      expect(animate).toHaveBeenCalledOnce()
      dispose()
      finish()
      await finished
      expect(onDone).not.toHaveBeenCalled()
    } finally {
      dispose?.()
      source.remove()
      stylesheet.remove()
      if (originalDocumentMethod) Object.defineProperty(document, 'getAnimations', originalDocumentMethod)
      else Reflect.deleteProperty(document, 'getAnimations')
      if (originalAnimate) Object.defineProperty(HTMLElement.prototype, 'animate', originalAnimate)
      else Reflect.deleteProperty(HTMLElement.prototype, 'animate')
    }
  })
})
