import { playSound, primeAudio, setMuted, useSoundMuted, whenSoundReady } from '../lib/sound'

/** Sound on/off. Sits with the board navigation on every screen; the choice is saved on this device. */
export function SoundToggle({ className = '' }: { className?: string }) {
  const muted = useSoundMuted()
  return (
    <button
      type="button"
      aria-label="Sound effects"
      aria-pressed={!muted}
      title={muted ? 'Turn sound on' : 'Mute sound'}
      data-stamp-avoid=""
      // Clicking mute mid-round must not pull focus out of the answer box.
      onPointerDown={(event) => event.preventDefault()}
      onClick={() => {
        setMuted(!muted)
        if (!muted) return
        // Turning sound on is itself the gesture that may unlock audio.
        primeAudio()
        void whenSoundReady().then(() => playSound('select'))
      }}
      className={'inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-tag border border-line bg-paper text-ink-soft hover:border-select hover:text-ink focus-visible:outline-2 focus-visible:outline-select ' + className}
    >
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path d="M3.5 7.5h3l4-3.5v12l-4-3.5h-3z" fill="currentColor" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
        {muted ? (
          <path d="m13.5 8 4 4m0-4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        ) : (
          <>
            <path d="M13.5 7.5a3.5 3.5 0 0 1 0 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            <path d="M15.5 5.5a6.4 6.4 0 0 1 0 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </>
        )}
      </svg>
    </button>
  )
}
