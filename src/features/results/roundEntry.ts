import { displayedAnswer } from '../../lib/answerDisplay'
import { formatDepth, getTier, isTierKey, type TierInfo } from '../../lib/tiers'
import type { ResultsRound, TierKey } from '../../lib/types'

/** One prompt's landing, as the Zoom to fit board, the entry panel and the replay show it. */
export interface RoundEntry {
  round: number
  theme: string
  prompt: string
  tier: TierInfo | null
  stamp: TierKey | 'no_echo'
  answer: string | null
  shortcutAction: string | null
  points: number
  depth: number
  /** "+60 · 600 px" or "nothing landed". */
  scoreLine: string
  /** What the player typed, when the server matched it to a different spelling. */
  autocorrectedFrom: string | null
}

function normalize(text: string | null | undefined): string {
  return (text ?? '').trim().toLowerCase()
}

export function toRoundEntry(r: ResultsRound): RoundEntry {
  const tier = r.accepted && isTierKey(r.tier) ? getTier(r.tier) : null
  const points = tier ? (r.points ?? 0) : 0
  const depth = tier ? (r.depth_m ?? 0) : 0
  const canonical = tier ? (r.answer ?? null) : null
  const typed = r.your_input ?? null
  const answer = tier ? displayedAnswer({ answer: canonical, yourInput: typed, shortcut: r.shortcut }) : null
  return {
    round: r.round,
    theme: r.theme,
    prompt: r.prompt,
    tier,
    stamp: tier ? tier.key : 'no_echo',
    answer,
    shortcutAction: r.shortcut && answer !== canonical ? canonical : null,
    points,
    depth,
    scoreLine: tier ? `+${points} · ${formatDepth(depth)}` : 'nothing landed',
    autocorrectedFrom: tier && !r.shortcut && typed && normalize(typed) !== normalize(answer) ? typed : null,
  }
}

/** Plain sentence for screen readers and button names. */
export function describeEntry(entry: RoundEntry): string {
  if (!entry.tier) return `Prompt ${entry.round}, ${entry.theme}: nothing landed`
  return `Prompt ${entry.round}, ${entry.theme}: ${entry.answer ?? ''}, ${entry.tier.word}, ${entry.scoreLine}`
}
