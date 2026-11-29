// These loaders share requests between route rendering and navigation intent.

function importDive() {
  return import('./DiveRoute')
}

let diveChunk: ReturnType<typeof importDive> | null = null

export function loadDiveRoute() {
  diveChunk ??= importDive().catch((error: unknown) => {
    diveChunk = null
    throw error
  })
  return diveChunk
}

export function preloadDiveRoute(): void {
  void loadDiveRoute().catch(() => {
    // The route can retry if the preload fails.
  })
}

let resultsChunk: ReturnType<typeof importResults> | null = null

function importResults() {
  return import('./ResultsRoute')
}

export function loadResultsRoute() {
  resultsChunk ??= importResults()
  return resultsChunk
}

export function loadLeaderboardRoute() {
  return import('./LeaderboardRoute')
}
