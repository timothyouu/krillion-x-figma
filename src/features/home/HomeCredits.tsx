import { useRef } from 'react'

const creditLink = 'font-medium text-select-deep underline'

export function HomeCredits() {
  const dialog = useRef<HTMLDialogElement>(null)

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
        className="inline-flex min-h-11 items-center justify-center rounded-tag border border-line bg-paper px-3 text-sm font-medium text-ink-soft hover:border-select hover:text-ink"
      >
        Credits
      </button>

      <dialog
        ref={dialog}
        aria-labelledby="home-credits-title"
        data-stamp-avoid=""
        onKeyDown={(event) => event.stopPropagation()}
        className="fixed inset-0 m-auto max-h-[calc(var(--app-safe-height)-2rem)] w-[calc(100%-2rem)] max-w-[32rem] overflow-y-auto overscroll-contain rounded-button border border-line bg-paper p-5 text-ink shadow-xl backdrop:bg-ink/30 sm:p-6"
      >
        <header className="mb-4 flex items-center justify-between gap-4">
          <h2 id="home-credits-title" className="font-mono text-2xl font-medium">Credits</h2>
          <form method="dialog">
            <button
              type="submit"
              className="min-h-11 rounded-tag border border-line px-3 text-sm font-medium hover:border-select"
            >
              Close
            </button>
          </form>
        </header>

        <div className="space-y-5 text-[15px] leading-relaxed text-ink-soft">
          <section>
            <h3 className="mb-1 font-semibold text-ink">Inspiration</h3>
            <p>
              <a className={creditLink} href="https://krillion.io/" target="_blank" rel="noreferrer">Krillion</a> by kp
              inspired the timed prompts and rarity-based scoring. For the Figma Campus Leader Midyear All Hands,
              we built Figma trivia with Figpal selection, FigJam-style stamping, and a live leaderboard.
            </p>
          </section>

          <section>
            <h3 className="mb-1 font-semibold text-ink">Team</h3>
            <ul className="space-y-1">
              <li>Frontend and integration: Timothy Ou</li>
              <li>Backend: Christian “Chris” Garcia</li>
              <li>Screens and graphics: Oscar Chun and Nathan Naoto Salas</li>
              <li>Trivia content: Ankita Narayan</li>
              <li>Thanks to TK Dang, Srishti Jha, and everyone who playtested.</li>
            </ul>
          </section>

          <section>
            <h3 className="mb-1 font-semibold text-ink">Artwork</h3>
            <p>
              Descent emoji use the original{' '}
              <a className={creditLink} href="https://github.com/jdecked/twemoji" target="_blank" rel="noreferrer">Twemoji</a>{' '}
              graphics by Twitter, Inc. and contributors, under{' '}
              <a className={creditLink} href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>.
            </p>
          </section>
        </div>
      </dialog>
    </>
  )
}
