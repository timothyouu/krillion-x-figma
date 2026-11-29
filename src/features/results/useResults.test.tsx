import { StrictMode, type PropsWithChildren } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ensureSession, getCatch, getResults } from '../../lib/api'
import { ApiError } from '../../lib/errors'
import type { CatchResponse, ResultsResponse } from '../../lib/types'
import { primeResults, useCatch, useResults } from './useResults'

vi.mock('../../lib/api', () => ({ ensureSession: vi.fn(), getCatch: vi.fn(), getResults: vi.fn() }))
vi.mock('../../lib/supabase', () => ({ gameSlug: () => 'practice' }))

const results: ResultsResponse = {
  player: { display_name: 'Fin', figpal_slug: 'figgy', score: 50, depth_m: 500, finished: true, rounds_resolved: 5 },
  rank: 1,
  finished_count: 2,
  better_than_pct: 50,
  max_score: 500,
  histogram: [],
  rounds: [],
}
const catchData: CatchResponse = { rounds: [] }

function deferred<T>() {
  let resolve!: (data: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

function wrapper({ children }: PropsWithChildren) {
  return <StrictMode>{children}</StrictMode>
}

function useRecap() {
  return { results: useResults(), catch: useCatch() }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(ensureSession).mockResolvedValue(undefined)
  vi.mocked(getResults).mockResolvedValue(results)
  vi.mocked(getCatch).mockResolvedValue(catchData)
})

describe('Results request budget', () => {
  it('makes one request per resource when Surfacing joins an active preload under Strict Mode', async () => {
    const firstResults = deferred<ResultsResponse>()
    const firstCatch = deferred<CatchResponse>()
    vi.mocked(getResults).mockReturnValueOnce(firstResults.promise)
    vi.mocked(getCatch).mockReturnValueOnce(firstCatch.promise)
    primeResults()
    primeResults()

    const hook = renderHook(useRecap, { wrapper })
    await waitFor(() => {
      expect(getResults).toHaveBeenCalledTimes(1)
      expect(getCatch).toHaveBeenCalledTimes(1)
    })
    await act(async () => {
      firstResults.resolve(results)
      firstCatch.resolve(catchData)
    })
    expect(hook.result.current.results.state).toEqual({ status: 'ready', data: results })
    expect(hook.result.current.catch.state).toEqual({ status: 'ready', data: catchData })
    expect(getResults).toHaveBeenCalledTimes(1)
    expect(getCatch).toHaveBeenCalledTimes(1)
    hook.unmount()

    const repeat = renderHook(useRecap, { wrapper })
    await waitFor(() => expect(repeat.result.current.catch.state.status).toBe('ready'))
    expect(repeat.result.current.results.state.status).toBe('ready')
    expect(getResults).toHaveBeenCalledTimes(2)
    expect(getCatch).toHaveBeenCalledTimes(2)
  })

  it('opens a completed preload immediately and consumes it only once', async () => {
    await act(async () => { primeResults() })
    const hook = renderHook(useRecap, { wrapper })
    expect(hook.result.current.results.state.status).toBe('ready')
    expect(hook.result.current.catch.state.status).toBe('ready')
    expect(getResults).toHaveBeenCalledTimes(1)
    expect(getCatch).toHaveBeenCalledTimes(1)

    act(() => hook.result.current.results.reload())
    await waitFor(() => expect(hook.result.current.results.state.status).toBe('ready'))
    expect(getResults).toHaveBeenCalledTimes(2)
    expect(getCatch).toHaveBeenCalledTimes(1)
  })

  it('keeps results visible and checks again when the Catch is locked', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(getCatch).mockRejectedValueOnce(new ApiError('catch_locked'))
      const hook = renderHook(useRecap, { wrapper })

      await act(async () => {})
      expect(hook.result.current.results.state.status).toBe('ready')
      expect(hook.result.current.catch.state).toEqual({ status: 'error', code: 'catch_locked' })

      await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
      expect(hook.result.current.catch.state).toEqual({ status: 'ready', data: catchData })
      expect(getCatch).toHaveBeenCalledTimes(2)
      expect(getResults).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('falls back to one fresh request after a pending preload fails during navigation', async () => {
    const preload = deferred<ResultsResponse>()
    vi.mocked(getResults).mockReturnValueOnce(preload.promise)
    primeResults()
    const hook = renderHook(useRecap, { wrapper })
    await waitFor(() => expect(getResults).toHaveBeenCalledTimes(1))
    await act(async () => preload.reject(new ApiError('not_finished')))
    expect(hook.result.current.results.state.status).toBe('ready')
    expect(hook.result.current.catch.state.status).toBe('ready')
    expect(getResults).toHaveBeenCalledTimes(2)
    expect(getCatch).toHaveBeenCalledTimes(1)
  })
})
