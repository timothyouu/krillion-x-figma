import { describe, expect, it, vi } from 'vitest'
import { finishPrompt, getCatch, getResults, submitAnswer } from './api'

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('./supabase', () => ({ getSupabase: () => ({ rpc }) }))

describe('Figillion tier rollover', () => {
  it.each([
    ['figlion', 'Figlion'],
    ['figillion', 'Figillion'],
  ])('returns the canonical tier for %s replies', async (tier, label) => {
    const answer = { answer: 'FigJam', tier, tier_label: label, points: 100 }
    const response = { ...answer, accepted: true }
    rpc.mockReset()
    rpc
      .mockResolvedValueOnce({ data: { ...response }, error: null })
      .mockResolvedValueOnce({ data: { ...response }, error: null })
      .mockResolvedValueOnce({ data: { rounds: [{ ...response }, { round: 2 }] }, error: null })
      .mockResolvedValueOnce({ data: { rounds: [{ answers: [{ ...answer }] }, { answers: null }] }, error: null })

    const expectedTier = { tier: 'figillion', tier_label: 'Figillion', points: 100 }
    expect((await submitAnswer('practice', 1, 'FigJam')).data).toMatchObject(expectedTier)
    expect(await finishPrompt('practice', 1)).toMatchObject(expectedTier)
    expect((await getResults('practice')).rounds).toMatchObject([expectedTier, { round: 2 }])
    expect((await getCatch('practice')).rounds).toMatchObject([{ answers: [expectedTier] }, { answers: null }])
  })
})
