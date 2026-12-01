import { useLayoutEffect, type RefObject } from 'react'

const KEYBOARD_MIN_INSET = 100
const KEYBOARD_GAP = 12

/** iOS can shrink and pan the visual viewport while leaving the page layout full-height. */
export function useAnswerViewport(areaRef: RefObject<HTMLDivElement | null>, active: boolean): void {
  useLayoutEffect(() => {
    const area = areaRef.current
    const viewport = window.visualViewport
    if (!active || !area || !viewport) return

    let frame = 0
    let space = 0

    const sync = () => {
      frame = 0
      const inset = document.documentElement.clientHeight - viewport.height
      const nextSpace = viewport.scale === 1 && inset >= KEYBOARD_MIN_INSET
        ? Math.ceil(inset) + KEYBOARD_GAP
        : 0

      if (nextSpace !== space) {
        space = nextSpace
        if (space) area.style.setProperty('--answer-keyboard-space', space + 'px')
        else area.style.removeProperty('--answer-keyboard-space')
      }
      if (!space) return

      // The extra scroll space is part of this element, so measure to the end of its content.
      const bottom = area.getBoundingClientRect().bottom - space
      const overflow = Math.ceil(bottom + KEYBOARD_GAP - viewport.offsetTop - viewport.height)
      if (overflow > 0) window.scrollBy({ top: overflow, behavior: 'instant' })
    }

    const queue = () => {
      if (!frame) frame = window.requestAnimationFrame(sync)
    }

    // A correction or rejection can change the height after the keyboard is already open.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(queue)
    observer?.observe(area)
    viewport.addEventListener('resize', queue)
    viewport.addEventListener('scroll', queue)
    queue()

    return () => {
      observer?.disconnect()
      viewport.removeEventListener('resize', queue)
      viewport.removeEventListener('scroll', queue)
      window.cancelAnimationFrame(frame)
      area.style.removeProperty('--answer-keyboard-space')
    }
  }, [active, areaRef])
}
