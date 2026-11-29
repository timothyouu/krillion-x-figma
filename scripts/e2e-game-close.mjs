import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'

// Run against a disposable Supabase project named figillion_close_qa. Seed a separate
// "close-browser" game and point the loopback frontend at that game before running this test.
const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5973').origin
assert(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(origin).hostname))
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined })

const apiOrigin = 'http://127.0.0.1:59321'
const game = 'close-browser'
const name = { early: 'Early Full Dive', desktop: 'Close Desktop', phone: 'Close Phone' }
const answerKeyOnly = 'Periwinkle'
const browserErrors = []

function rpcResponse(page, rpc) {
  return page.waitForResponse((response) =>
    new URL(response.url()).pathname === '/rest/v1/rpc/' + rpc &&
    response.request().method() === 'POST' &&
    response.request().postDataJSON().p_game_slug === game,
  )
}

async function readRpc(responsePromise) {
  const response = await responsePromise
  assert(response.ok(), await response.text())
  return response.json()
}

async function openPlayer(profile, options) {
  const context = await browser.newContext(options)
  await context.route((url) => /^\/(auth|rest)\/v1\//.test(url.pathname), (route) => {
    const target = new URL(route.request().url())
    if (target.origin === apiOrigin) return route.continue()
    browserErrors.push('Expected local Supabase at ' + apiOrigin + ', received ' + target.origin)
    return route.abort()
  })
  const page = await context.newPage()
  page.on('pageerror', (error) => browserErrors.push(profile + ': ' + error.message))
  page.on('console', (message) => {
    if (message.type() !== 'error') return
    // A locked Catch is reported by PostgREST as a 400 until all scoring ends.
    if (message.location().url.endsWith('/rest/v1/rpc/get_catch')) return
    browserErrors.push(profile + ': ' + message.text())
  })
  await page.goto(origin)
  await page.getByRole('textbox', { name: 'Your name' }).fill(name[profile])
  const started = rpcResponse(page, 'start_prompt')
  await page.getByRole('button', { name: 'Start panning' }).click()
  const round = await readRpc(started)
  assert.equal(round.round, 1)
  await page.getByRole('textbox', { name: 'Your answer' }).waitFor()
  return { page, round }
}

function closeBoard() {
  const sql = "update public.games set closes_at = clock_timestamp() where slug = 'close-browser' and opens_at < now() and closes_at > now() returning slug"
  const closed = execFileSync('docker', [
    'exec', 'supabase_db_figillion_close_qa', 'psql', '-XqAt', '-U', 'postgres', '-d', 'postgres',
    '-v', 'ON_ERROR_STOP=1', '-c', sql,
  ], { encoding: 'utf8' }).trim()
  assert.equal(closed, game, 'Give this test a fresh open close-browser fixture.')
}

async function resumeRound(player, navigate) {
  const { page, round } = player
  // Use the final progress read on /dive when entering via /closed.
  await navigate()
  await page.waitForURL('**/dive')
  assert.equal(await page.getByText(round.text, { exact: true }).textContent(), round.text)
  assert(await page.getByRole('textbox', { name: 'Your answer' }).isEnabled())
}

async function assertLocked(page) {
  await page.getByText('The Catch opens once the board closes and all answer windows end.').waitFor()
  assert.equal(await page.getByText(answerKeyOnly, { exact: true }).count(), 0)
}

async function completeOpenDive() {
  const { page } = await openPlayer('early', { viewport: { width: 768, height: 1024 }, reducedMotion: 'reduce' })
  const field = page.getByRole('textbox', { name: 'Your answer' })
  const answers = ['Red', 'Apple', 'Neptune', 'Python', 'Friendster']
  let total = 0
  for (const [index, answer] of answers.entries()) {
    const scored = rpcResponse(page, 'submit_answer')
    await field.fill(answer)
    await field.press('Enter')
    const result = await readRpc(scored)
    assert.equal(result.round, index + 1)
    assert.equal(result.accepted, true)
    total += result.points
    assert.equal(result.player.score, total)
    assert.equal(result.player.finished, index === answers.length - 1)
    if (result.player.finished) break

    const started = rpcResponse(page, 'start_prompt')
    await page.getByRole('button', { name: 'Pan deeper' }).click()
    const next = await readRpc(started)
    assert.equal(next.round, index + 2)
  }
  await page.getByRole('button', { name: 'Zoom to fit' }).click()
  await page.waitForURL('**/results')
  await assertLocked(page)
  return page
}

try {
  const early = await completeOpenDive()
  const [desktop, phone] = await Promise.all([
    openPlayer('desktop', { viewport: { width: 1280, height: 832 } }),
    openPlayer('phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' }),
  ])
  closeBoard()

  const desktopProgress = rpcResponse(desktop.page, 'get_my_progress')
  const phoneProgress = rpcResponse(phone.page, 'get_my_progress')
  await Promise.all([
    resumeRound(desktop, () => desktop.page.reload()),
    resumeRound(phone, () => phone.page.goto(origin + '/closed')),
  ])
  for (const [player, progress] of [[desktop, desktopProgress], [phone, phoneProgress]]) {
    const resumed = await readRpc(progress)
    assert.equal(resumed.game.status, 'closed')
    assert.equal(resumed.player.finished, false)
    assert.equal(resumed.active_round.deadline, player.round.deadline, 'Reload must never reset the timer.')
  }

  const field = desktop.page.getByRole('textbox', { name: 'Your answer' })
  const missed = rpcResponse(desktop.page, 'submit_answer')
  await field.fill('definitely not a color')
  await field.press('Enter')
  const miss = await readRpc(missed)
  assert.equal(miss.accepted, false)
  assert.equal(miss.deadline, desktop.round.deadline)

  const recap = rpcResponse(desktop.page, 'get_results')
  const scored = rpcResponse(desktop.page, 'submit_answer')
  await field.fill('Red')
  await field.press('Enter')
  const score = await readRpc(scored)
  assert.equal(score.player.finished, true)
  assert.equal(score.player.score, 10)
  assert.equal(score.player.rounds_resolved, 5)
  assert.equal(await desktop.page.getByRole('button', { name: 'Pan deeper' }).count(), 0)

  const timedOut = rpcResponse(phone.page, 'finish_prompt')
  await desktop.page.getByRole('button', { name: 'Zoom to fit' }).click()
  await desktop.page.waitForURL('**/results')
  const results = await readRpc(recap)
  assert.equal(results.player.score, 10)
  assert.deepEqual(results.rounds.map((round) => round.points), [10, 0, 0, 0, 0])
  await assertLocked(desktop.page)
  await assertLocked(early)

  const timeout = await readRpc(timedOut)
  assert.equal(timeout.timed_out, true)
  assert.equal(timeout.player.finished, true)
  assert.equal(timeout.player.score, 0)
  await phone.page.getByRole('button', { name: 'Zoom to fit' }).tap()
  await phone.page.waitForURL('**/results')
  for (const page of [early, desktop.page, phone.page]) {
    await page.getByText(answerKeyOnly, { exact: true }).waitFor({ timeout: 15_000 })
  }

  const leaderboard = rpcResponse(desktop.page, 'get_leaderboard')
  await desktop.page.getByRole('link', { name: 'Leaderboard' }).click()
  const board = await readRpc(leaderboard)
  assert.equal(board.finished, 3)
  assert.equal(board.diving, 0)
  assert.deepEqual(board.rows.map((row) => row.display_name), [name.early, name.desktop, name.phone])
  assert.deepEqual(browserErrors, [])
  console.log('CLOSE GAME BROWSER CHECKS PASSED (full dive, desktop refresh, phone timeout)')
} finally {
  await browser.close()
}
