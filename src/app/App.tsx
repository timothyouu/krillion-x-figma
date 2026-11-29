import { lazy, Suspense } from 'react'
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'
import { LoadingScreen, StatusPanel } from '../components/StatusPanel'
import { appConfig } from '../lib/config'
import { ConfigErrorScreen } from './ConfigErrorScreen'
import { ClosedRoute } from './routes/ClosedRoute'
import { HomeRoute } from './routes/HomeRoute'
import { loadDiveRoute, loadLeaderboardRoute, loadResultsRoute } from './routes/lazyRoutes'

// Load gameplay and secondary boards when the player needs them.
const DiveRoute = lazy(() => loadDiveRoute().then((m) => ({ default: m.DiveRoute })))
const ResultsRoute = lazy(() => loadResultsRoute().then((m) => ({ default: m.ResultsRoute })))
const LeaderboardRoute = lazy(() => loadLeaderboardRoute().then((m) => ({ default: m.LeaderboardRoute })))

function NotFound() {
  return (
    <StatusPanel
      tag="404"
      title="Lost at sea."
      body={<p>There is nothing on this part of the board.</p>}
      figpal="duck"
      stamp="question"
      actions={
        <Link
          to="/"
          className="inline-flex items-center rounded-button border border-line bg-paper p-3 font-mono text-[20px] uppercase leading-none hover:border-select"
        >
          Back to start
        </Link>
      }
    />
  )
}

export function App() {
  if (!appConfig.ok) return <ConfigErrorScreen missing={appConfig.missing} />
  return (
    <BrowserRouter>
      <Suspense fallback={<LoadingScreen />}>
        <Routes>
          <Route path="/" element={<HomeRoute />} />
          <Route path="/dive" element={<DiveRoute />} />
          <Route path="/results" element={<ResultsRoute />} />
          <Route path="/leaderboard" element={<LeaderboardRoute />} />
          <Route path="/closed" element={<ClosedRoute />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
