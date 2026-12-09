import { Profiler } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DivePrompt } from '../features/dive/diveMachine'
import { AnswerInput } from './AnswerInput'

const start = Date.parse('2026-12-08T18:00:00Z')
const prompt: DivePrompt = {
  round: 1, theme: 'Theme', text: 'Prompt', clockStartsAtMs: start, deadlineMs: start + 25_000,
}
const props = {
  resetKey: '1-0', disabled: false, checking: false, seconds: 20, prompt, onSubmit: vi.fn(),
}

function getBar(container: HTMLElement): HTMLDivElement {
  const bar = container.querySelector<HTMLDivElement>('.answer-box__time')
  if (!bar) throw new Error('The answer window must render a progress bar')
  return bar
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(start + 5000)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('answer correction', () => {
  it('keeps the input focused while checking so the keyboard can stay open', () => {
    const onSubmit = vi.fn()
    const { rerender } = render(<AnswerInput {...props} pending={false} onSubmit={onSubmit} />)
    const input = screen.getByRole('textbox', { name: 'Your answer' })
    fireEvent.change(input, { target: { value: 'maple shirt' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enter' }))
    expect(onSubmit).toHaveBeenCalledWith('maple shirt')

    rerender(<AnswerInput {...props} pending={false} disabled checking onSubmit={onSubmit} />)
    expect(input).toHaveFocus()
    expect(input).toHaveAttribute('aria-readonly', 'true')
    expect(screen.getByRole('button', { name: 'Wait' })).toBeDisabled()

    fireEvent.change(input, { target: { value: 'different answer' } })
    expect(input).toHaveValue('maple shirt')
  })


  it('keeps the editable original and shows the suggestion while the clock runs', () => {
    const onEdit = vi.fn()
    const { rerender } = render(<AnswerInput {...props} pending={false} onEdit={onEdit} />)
    const input = screen.getByRole('textbox', { name: 'Your answer' })
    fireEvent.change(input, { target: { value: 'maple shirt' } })

    const correction = { input: 'maple shirt', suggestion: 'Maple Tee' }
    rerender(<AnswerInput {...props} pending={false} onEdit={onEdit} correction={correction} />)
    expect(input).toHaveValue('maple shirt')
    expect(screen.getByRole('status')).toHaveTextContent('Did you mean Maple Tee?')
    expect(screen.getByRole('timer')).toHaveAccessibleName('20 seconds left')
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled()

    fireEvent.change(input, { target: { value: 'different answer' } })
    expect(onEdit).toHaveBeenCalledOnce()
    rerender(<AnswerInput {...props} pending={false} onEdit={onEdit} />)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(screen.getByRole('button', { name: 'Enter' })).toBeEnabled()
  })
})

describe('inline answer completion', () => {
  it.each(['Tab', 'ArrowRight'])('previews a suffix and fills it with %s without submitting', async (key) => {
    const onSubmit = vi.fn()
    const onComplete = vi.fn().mockResolvedValue('keycap keychain')
    render(<AnswerInput {...props} pending={false} onComplete={onComplete} onSubmit={onSubmit} />)
    const input = screen.getByRole('textbox', { name: 'Your answer' })

    fireEvent.change(input, { target: { value: 'keycap keyc' } })
    expect(onComplete).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(200))

    expect(onComplete).toHaveBeenCalledWith('keycap keyc', expect.any(AbortSignal))
    expect(input).toHaveValue('keycap keyc')
    expect(input).toHaveAccessibleDescription(/suggestion keycap keychain/i)
    fireEvent.keyDown(input, { key })
    expect(input).toHaveValue('keycap keychain')
    expect(input).toHaveFocus()
    expect(onSubmit).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Enter' }))
    expect(onSubmit).toHaveBeenCalledWith('keycap keychain')
  })

  it('ignores a late response after editing and lets a tap fill the current suggestion', async () => {
    let resolveOld: ((text: string) => void) | undefined
    const onComplete = vi.fn<(prefix: string, signal: AbortSignal) => Promise<string | null>>()
      .mockImplementationOnce(() => new Promise<string>((resolve) => { resolveOld = resolve }))
      .mockResolvedValueOnce('maple tee')
    const { rerender } = render(<AnswerInput {...props} pending={false} onComplete={onComplete} />)
    const input = screen.getByRole('textbox', { name: 'Your answer' })

    fireEvent.change(input, { target: { value: 'keycap keyc' } })
    await act(() => vi.advanceTimersByTimeAsync(200))
    fireEvent.change(input, { target: { value: 'maple te' } })
    expect(onComplete.mock.calls[0]?.[1].aborted).toBe(true)
    await act(() => vi.advanceTimersByTimeAsync(200))
    await act(async () => { resolveOld?.('keycap keychain') })

    expect(input).toHaveAccessibleDescription(/suggestion maple tee/i)
    fireEvent.click(screen.getByRole('button', { name: /use suggestion/i }))
    expect(input).toHaveValue('maple tee')
    expect(input).toHaveFocus()
    rerender(<AnswerInput {...props} resetKey="2-0" pending disabled onComplete={onComplete} />)
    expect(input).toHaveValue('')
    expect(screen.queryByRole('button', { name: /use suggestion/i })).not.toBeInTheDocument()
  })
})

describe('answer-window progress', () => {
  it('uses one transform animation from the server fraction and keeps it through digit changes', () => {
    const { container, rerender } = render(<AnswerInput {...props} pending />)
    const bar = getBar(container)
    const cancel = vi.fn()
    bar.animate = vi.fn(() => ({ cancel }) as unknown as Animation)

    rerender(<AnswerInput {...props} pending={false} />)
    expect(bar.animate).toHaveBeenCalledExactlyOnceWith(
      [{ transform: 'scaleX(0.8)' }, { transform: 'scaleX(0)' }],
      { duration: 20_000, easing: 'linear', fill: 'both' },
    )

    rerender(<AnswerInput {...props} seconds={5} pending={false} />)
    expect(screen.getByRole('timer')).toHaveAccessibleName('5 seconds left')
    expect(bar.animate).toHaveBeenCalledOnce()
    expect(cancel).not.toHaveBeenCalled()

    rerender(<AnswerInput {...props} disabled seconds={0} pending={false} expired />)
    expect(cancel).toHaveBeenCalledOnce()
    expect(bar).toHaveStyle({ transform: 'scaleX(0)' })
  })

  it('keeps the reduced-motion bar accurate without intermediate React commits', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    })))
    const onRender = vi.fn()
    const { container, rerender } = render(
      <Profiler id="answer" onRender={onRender}><AnswerInput {...props} pending /></Profiler>,
    )
    const bar = getBar(container)
    bar.animate = vi.fn()
    rerender(
      <Profiler id="answer" onRender={onRender}><AnswerInput {...props} pending={false} /></Profiler>,
    )
    expect(bar).toHaveStyle({ transform: 'scaleX(0.8)' })
    onRender.mockClear()

    act(() => vi.advanceTimersByTime(1_000))

    expect(onRender).not.toHaveBeenCalled()
    expect(bar.animate).not.toHaveBeenCalled()
    expect(bar).toHaveStyle({ transform: 'scaleX(0.76)' })
  })
})
