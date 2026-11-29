// Pure camera math for the "Zoom to fit" board on Results. The board is laid out at its natural
// size and moved with one transform (origin 0 0): translate(x, y) scale(scale).

export interface Size {
  width: number
  height: number
}

/** A rectangle in board coordinates (natural, unscaled px). */
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface ZoomTransform {
  x: number
  y: number
  scale: number
}

export const IDENTITY: ZoomTransform = { x: 0, y: 0, scale: 1 }

export interface FitOptions {
  padding?: number
  /** Never enlarge past this (1 = natural size). */
  maxScale?: number
  /** Space reserved on the right of the viewport, excluded from centring. */
  insetRight?: number
  /** Space reserved along the bottom (e.g. the Zoom to fit control). */
  insetBottom?: number
}

export interface FocusOptions {
  /** Desired scale; clamped down so the target still fits inside the padded viewport. */
  zoom: number
  padding?: number
  /** Space reserved on the right of the viewport (e.g. the replay track), excluded from centring. */
  insetRight?: number
}

const DEFAULT_PADDING = 16

function round(value: number): number {
  return Math.round(value * 1000) / 1000
}

/** An inset may take at most half the viewport, so something always stays visible. */
function clampInset(inset: number | undefined, width: number): number {
  return Math.min(Math.max(0, inset ?? 0), width / 2)
}

function isEmpty(size: Size): boolean {
  return !(size.width > 0 && size.height > 0)
}

/** Scale and centre the whole board inside the viewport ("Zoom to fit"). */
export function fitTransform(viewport: Size, content: Size, options: FitOptions = {}): ZoomTransform {
  if (isEmpty(viewport) || isEmpty(content)) return IDENTITY
  const padding = options.padding ?? DEFAULT_PADDING
  const usableWidth = viewport.width - clampInset(options.insetRight, viewport.width)
  const usableHeight = viewport.height - clampInset(options.insetBottom, viewport.height)
  const availableWidth = Math.max(1, usableWidth - padding * 2)
  const availableHeight = Math.max(1, usableHeight - padding * 2)
  const scale = round(Math.min(availableWidth / content.width, availableHeight / content.height, options.maxScale ?? 1))
  return {
    x: round((usableWidth - content.width * scale) / 2),
    y: round((usableHeight - content.height * scale) / 2),
    scale: round(scale),
  }
}

/** Centre one board rectangle in the (optionally inset) viewport at up to `zoom`. */
export function focusTransform(viewport: Size, target: Rect, options: FocusOptions): ZoomTransform {
  if (isEmpty(viewport) || isEmpty(target)) return IDENTITY
  const padding = options.padding ?? DEFAULT_PADDING
  const usableWidth = viewport.width - clampInset(options.insetRight, viewport.width)
  const availableWidth = Math.max(1, usableWidth - padding * 2)
  const availableHeight = Math.max(1, viewport.height - padding * 2)
  const scale = round(Math.max(0.05, Math.min(options.zoom, availableWidth / target.width, availableHeight / target.height)))
  return {
    x: round(usableWidth / 2 - (target.x + target.width / 2) * scale),
    y: round(viewport.height / 2 - (target.y + target.height / 2) * scale),
    scale: round(scale),
  }
}

export interface BoardLayout {
  size: Size
  frames: Rect[]
}

// Compact frames (one prompt line; the full prompt is in the entry panel). Frames take the
// viewport's width, so the fitted overview of all five sits near 1:1 and stays legible at
// projector distance: roughly 0.9x at 1280 × 832 and on phones.
export const FRAME_WIDTH = 340
export const MIN_FRAME_WIDTH = 200
export const FRAME_HEIGHT = 96
const FRAME_GAP = 12
const FRAME_STAGGER = 32
/** Narrow phones keep a smaller stagger so the frames can stay wide enough to read. */
const NARROW_STAGGER = 12
const NARROW_WIDTH = 360
const BOARD_PADDING = 16
/** Matches fitTransform's default padding: frames are sized for the space it leaves. */
const FIT_PADDING = 16

function staggerFor(viewportWidth: number): number {
  return viewportWidth < NARROW_WIDTH ? NARROW_STAGGER : FRAME_STAGGER
}

/** Frame width for a viewport: as wide as fits beside the stagger, between the min and max. */
export function frameWidthFor(viewportWidth: number): number {
  const room = viewportWidth - FIT_PADDING * 2 - BOARD_PADDING * 2 - staggerFor(viewportWidth)
  return Math.round(Math.min(FRAME_WIDTH, Math.max(MIN_FRAME_WIDTH, room)))
}

/** Natural positions of the prompt frames: a vertical column, every other frame nudged right. */
export function boardLayout(count: number, viewportWidth = Infinity): BoardLayout {
  const width = frameWidthFor(viewportWidth)
  const stagger = staggerFor(viewportWidth)
  const frames = Array.from({ length: Math.max(0, count) }, (_, index) => ({
    x: BOARD_PADDING + (index % 2 === 1 ? stagger : 0),
    y: BOARD_PADDING + index * (FRAME_HEIGHT + FRAME_GAP),
    width,
    height: FRAME_HEIGHT,
  }))
  const rows = Math.max(1, count)
  return {
    size: {
      width: BOARD_PADDING * 2 + width + (count > 1 ? stagger : 0),
      height: BOARD_PADDING * 2 + rows * FRAME_HEIGHT + (rows - 1) * FRAME_GAP,
    },
    frames,
  }
}

export function transformCss(t: ZoomTransform): string {
  return `translate(${t.x}px, ${t.y}px) scale(${t.scale})`
}

export function sameTransform(a: ZoomTransform, b: ZoomTransform): boolean {
  return a.x === b.x && a.y === b.y && a.scale === b.scale
}
