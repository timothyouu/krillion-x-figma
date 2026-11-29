const cache = new Map<string, boolean>()

/**
 * `linear()` easing needs Safari 17.2+ (and Chrome 113, Firefox 112). Element.animate throws a
 * TypeError on an easing the browser cannot parse, so WAAPI callers pass newer curves through this.
 */
export function supportedEasing(easing: string, fallback: string): string {
  let ok = cache.get(easing)
  if (ok === undefined) {
    ok = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('animation-timing-function', easing)
    cache.set(easing, ok)
  }
  return ok ? easing : fallback
}
