import { describe, expect, it } from 'vitest'
import { describeEntry, toRoundEntry } from './roundEntry'

const base = { round: 2, theme: 'Plugins', prompt: 'Name a plugin' }

describe('toRoundEntry', () => {
  it('keeps a shortcut as typed and shows its action as context', () => {
    const entry = toRoundEntry({ ...base, accepted: true, tier: 'common', answer: 'Actions', your_input: 'Control K', shortcut: true })
    expect(entry.answer).toBe('Control K')
    expect(entry.shortcutAction).toBe('Actions')
    expect(entry.autocorrectedFrom).toBeNull()
  })

  it('summarises a landed answer', () => {
    const entry = toRoundEntry({ ...base, accepted: true, tier: 'rare', answer: 'Stark', your_input: 'stark ', points: 60, depth_m: 600 })
    expect(entry.tier?.key).toBe('rare')
    expect(entry.stamp).toBe('rare')
    expect(entry.scoreLine).toBe('+60 · 600 px')
    expect(entry.autocorrectedFrom).toBeNull()
    expect(describeEntry(entry)).toContain('Stark, rare')
  })

  it('keeps the typed spelling when the server autocorrected it', () => {
    const entry = toRoundEntry({ ...base, accepted: true, tier: 'common', answer: 'Unsplash', your_input: 'unsplsh', points: 10, depth_m: 100 })
    expect(entry.autocorrectedFrom).toBe('unsplsh')
  })

  it('treats timeouts and unstarted rounds as nothing landed', () => {
    for (const r of [{ ...base, accepted: false, timed_out: true, your_input: 'x', points: 0 }, base]) {
      const entry = toRoundEntry(r)
      expect(entry.tier).toBeNull()
      expect(entry.stamp).toBe('no_echo')
      expect(entry.scoreLine).toBe('nothing landed')
      expect(entry.autocorrectedFrom).toBeNull()
      expect(entry.points).toBe(0)
    }
  })
})
