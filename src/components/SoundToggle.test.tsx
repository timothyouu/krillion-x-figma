import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { STORAGE_KEY, resetSoundForTests } from '../lib/sound'
import { SoundToggle } from './SoundToggle'

beforeEach(() => {
  window.localStorage.clear()
  resetSoundForTests()
})

describe('SoundToggle', () => {
  it('mutes and unmutes, saving the choice', () => {
    render(<SoundToggle />)
    const button = screen.getByRole('button', { name: 'Sound effects' })
    expect(button).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-pressed', 'false')
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('1')

    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-pressed', 'true')
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('0')
  })

  it('starts muted when this device muted before', () => {
    window.localStorage.setItem(STORAGE_KEY, '1')
    resetSoundForTests()
    render(<SoundToggle />)
    expect(screen.getByRole('button', { name: 'Sound effects' })).toHaveAttribute('aria-pressed', 'false')
  })
})
