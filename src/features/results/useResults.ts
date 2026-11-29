import { useCallback, useEffect, useState } from 'react'
import { ensureSession, getCatch, getResults } from '../../lib/api'
import { toApiError, type ApiErrorCode } from '../../lib/errors'
import { gameSlug } from '../../lib/supabase'
import type { CatchResponse, ResultsResponse } from '../../lib/types'

export type Loadable<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'error'; code: ApiErrorCode }

interface PendingRead<T> {
  promise: Promise<T>
  startedAsPreload: boolean
  keepForFirstMount: boolean
}

interface ResultsRead<T> {
  load: (slug: string) => Promise<T>
  pending: PendingRead<T> | null
  primed: T | null
}

const resultsRead: ResultsRead<ResultsResponse> = { load: getResults, pending: null, primed: null }
const catchRead: ResultsRead<CatchResponse> = { load: getCatch, pending: null, primed: null }

function read<T>(resource: ResultsRead<T>, preload = false): PendingRead<T> {
  if (resource.pending) return resource.pending
  const slug = gameSlug()
  const pending: PendingRead<T> = {
    promise: Promise.resolve().then(ensureSession).then(() => resource.load(slug)),
    startedAsPreload: preload,
    keepForFirstMount: preload,
  }
  resource.pending = pending
  void pending.promise.then(
    (data) => {
      resource.pending = null
      if (pending.keepForFirstMount) resource.primed = data
    },
    () => { resource.pending = null },
  )
  return pending
}

function useRpc<T>(resource: ResultsRead<T>): { state: Loadable<T>; reload: () => void } {
  const [state, setState] = useState<Loadable<T>>(() =>
    resource.primed !== null ? { status: 'ready', data: resource.primed } : { status: 'loading' },
  )
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    if (nonce === 0 && state.status === 'ready') {
      if (resource.primed === state.data) resource.primed = null
      return
    }

    let cancelled = false
    setState((previous) => previous.status === 'loading' ||
      (previous.status === 'error' && previous.code === 'catch_locked') ? previous : { status: 'loading' },
    )
    const pending = read(resource)
    pending.keepForFirstMount = false
    const request = pending.startedAsPreload
      ? pending.promise.catch((err: unknown) => {
        if (cancelled) throw err
        return read(resource).promise
      })
      : pending.promise
    void request.then(
      (data) => { if (!cancelled) setState({ status: 'ready', data }) },
      (err: unknown) => { if (!cancelled) setState({ status: 'error', code: toApiError(err).code }) },
    )

    return () => { cancelled = true }
    // The initial state selects the one-shot preload. Only an explicit reload changes the request.
  }, [nonce, resource])

  const reload = useCallback(() => setNonce((n) => n + 1), [])
  return { state, reload }
}

/**
 * Fetch results and the Catch while the last reveal is on screen. The server has already finished
 * the dive. Results joins pending reads if the player surfaces before they are ready.
 */
export function primeResults(): void {
  if (resultsRead.primed === null) read(resultsRead, true)
  if (catchRead.primed === null) read(catchRead, true)
}

export function useResults() {
  return useRpc(resultsRead)
}

export function useCatch() {
  const { state, reload } = useRpc(catchRead)

  useEffect(() => {
    if (state.status !== 'error' || state.code !== 'catch_locked') return
    const timer = window.setTimeout(reload, 10_000)
    return () => window.clearTimeout(timer)
  }, [state, reload])

  return { state, reload }
}
