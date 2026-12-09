interface AcceptedAnswer {
  answer: string | null
  yourInput: string | null
  shortcut?: boolean
}

/** A recognized key combination is the player's answer. Its action supplies context. */
export function displayedAnswer({ answer, yourInput, shortcut }: AcceptedAnswer): string | null {
  return shortcut ? (yourInput ?? answer) : answer
}
