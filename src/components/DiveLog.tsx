import type { CSSProperties } from 'react'
import { toRoundEntry } from '../features/results/roundEntry'
import type { ResultsRound } from '../lib/types'
import { SelectionFrame } from './SelectionFrame'
import { Stamp } from './Stamp'

interface DiveLogProps {
  rounds: readonly ResultsRound[]
  /** The open entry, shared with the Zoom to fit board. */
  selectedRound?: number | null
  /** Makes each column a button that opens its entry. */
  onSelect?: (round: number) => void
  /** id of the entry panel the columns open. */
  controlsId?: string
}

const MAX_DROP_M = 1000
const DROP_PX = 180

/** Per-prompt pan log: each prompt is a line dropped from the top of the board to the depth it reached. */
export function DiveLog({ rounds, selectedRound = null, onSelect, controlsId }: DiveLogProps) {
  return (
    <div className="relative">
      <div className="absolute inset-x-0 top-0 h-[2px] bg-mute" aria-hidden />
      <ol className="grid grid-cols-5 gap-1 sm:gap-3">
        {rounds.map((r) => {
          const entry = toRoundEntry(r)
          const { tier } = entry
          const drop = tier ? Math.max(18, (Math.min(entry.depth, MAX_DROP_M) / MAX_DROP_M) * DROP_PX) : 10
          const selected = selectedRound === r.round
          const column = (
            <>
              <span className="relative flex w-full flex-col items-center" style={{ height: DROP_PX + 44, '--chart-delay': (r.round - 1) * 42 + 'ms' } as CSSProperties} aria-hidden>
                <span
                  className={`dive-log-line block w-[3px] rounded-b-[2px] ${tier ? '' : 'border-l-2 border-dashed border-mute bg-transparent'}`}
                  style={{ height: drop, backgroundColor: tier ? tier.color : undefined }}
                />
                <Stamp
                  tier={entry.stamp}
                  size={40}
                  rotate={r.round % 2 === 0 ? 8 : -8}
                  className={`dive-log-stamp absolute -translate-y-1/2 ${tier ? '' : 'opacity-70'}`}
                  style={{ top: drop + 4, '--drop-start': -drop * 0.88 + 'px' } as CSSProperties}
                />
              </span>
              <span className="block font-mono text-[12px] text-mute">P{r.round}</span>
              <span className="block w-full truncate text-center font-mono text-[14px] sm:text-[15px]" title={entry.answer ?? undefined}>
                {tier ? entry.answer : '—'}
              </span>
              <span className="block text-center text-[13px] text-ink-soft tabular">{entry.scoreLine}</span>
            </>
          )
          return (
            <li key={r.round} className="flex min-w-0 flex-col items-center">
              {onSelect ? (
                <SelectionFrame visible={selected} className="w-full">
                  <button
                    type="button"
                    aria-expanded={selected}
                    aria-controls={controlsId}
                    aria-label={`Open P${r.round} entry: ${tier ? `${entry.answer ?? ''}, ${tier.word}, ${entry.scoreLine}` : 'nothing landed'}`}
                    onClick={() => onSelect(r.round)}
                    className="flex min-h-11 w-full min-w-0 flex-col items-center px-0.5 pb-1 hover:bg-select-ice/60"
                  >
                    {column}
                  </button>
                </SelectionFrame>
              ) : (
                column
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
