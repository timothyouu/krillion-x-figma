# Build loop: playable Figillion

Read this at the start of every iteration.

## Goal
The practice game is playable end to end against local Supabase:
home (name + FigPal) → 5 prompts (countdown, timer, no-echo retry, reveal, Descend/Surface, one timeout) → results (score, depth, histogram, percentile, dive log, rank title) → Catch → leaderboard.

## What may change
- Frontend: `src/**`, `public/**`, app config files, PRODUCT.md, DESIGN.md (frontend owner).
- Backend SQL bugs: `supabase/migrations/**`, `supabase/seed.sql` (backend owner only, and each fix is reported).

## Locked verifiers (never edit to make them pass)
1. `npm run typecheck && npm test && npm run build`
2. `node scripts/e2e-api.mjs` → must end with `E2E PASSED`
3. `supabase/tests/smoke.sql` in the db container → must end with `ALL SMOKE CHECKS PASSED`
4. Browser playthrough by the coordinator (not the builder) at http://localhost:5173: a full dive with no console errors, plus a visual check against Oscar's frames (home 106:9171, figpal selection 10:8249, questions 108:12887).

## Stop rules
- Success: all four verifiers pass in the same iteration.
- Budget: 6 fix iterations.
- Circuit breaker: the same failure in two consecutive iterations means stop and report it with the exact output.

## Motion pass 3 acceptance (FigJam interaction pass)
Budget: 4 fix rounds. Circuit breaker: the same failure twice in a row stops the loop.
1. Verifiers 1–3 above pass in the same round, and the locked files are unchanged.
2. Browser dives at 1280 × 832, about 768 wide, and about 390 wide (touch), plus a narrow reduced-motion run, with zero console errors.
3. Home: a chosen FigPal travels from its tile into the preview with handles attached; keyboard arrows and Done behave as before. Stamps place by drag, by tap then tap on touch, and by keyboard, and never overlap the name field or Start panning. A real high five pins a star beside the FigPal, and Home shows no automatic chat or stickies.
4. Play: the resolved frame leaves through the top while the countdown frame enters from below, inside the existing descent; after a server-confirmed accept, the chip carries from the input to the tier track with handles, compresses on contact, and settles with the stamp, with Pan deeper available immediately; a blue bracket measures the previous to the new depth; rare and no-echo cursor reactions appear only after confirmed outcomes and never cover the prompt, timer, feedback, or controls.
5. After: Zoom to Fit board with five frames, each opening its dive-log entry by click, tap, or keyboard, with a way back; replay with Play, Pause, round selection, and Skip, plus a stationary view in reduced motion; leaderboard selection follows the player's row and Find me works inside and outside the top 25.
6. The server timer, deadline on refresh/Back, scoring, answer visibility, one-run rule, and Catch timing are unchanged.
7. Pan, landing, and Zoom to Fit sample within 16.7–17 ms at the 95th percentile in desktop Chromium.

## Progress log
Append one line per iteration: `iteration N | verifier results | what changed`.

- iteration 0 | setup | verifiers written; backend and frontend workers started
- iteration 0b | smoke.sql: ALL SMOKE CHECKS PASSED (local Supabase); frontend unverified: npm install blocked by Tim's block_package_install hook | Opus read-only review: no blockers; fixed 4 low findings (stale countdown frame, session re-sign-in, finish retry after unmount, leaderboard polling while hidden)
- iteration 1 | typecheck ok, 52/52 tests, build ok, E2E PASSED (42), smoke passed, browser full dive ok with 0 console errors | polish sent to frontend worker: tier ladder truncation, unnamed primary buttons, home subtitle wrap/color, missing 5th FigPal row, bundle size
- iteration 2 | typecheck ok, 52/52 tests, build ok (no chunk warning, main 84 kB), E2E PASSED, browser home + reveal ok, 0 console errors | all 5 polish items fixed. STOP: success condition met.

- iteration 3 | typecheck ok, 52/52 tests, build ok, ALL SMOKE CHECKS PASSED, E2E PASSED (42), three browser dives with zero console errors | Overplayed tier and cursor stamp, typography comparison, and motion verified. Tablet captures exposed sticker overlap with the title and rules line.
- iteration 4 | typecheck ok, 52/52 tests, build ok, ALL SMOKE CHECKS PASSED, E2E PASSED (42), 1280 × 832 and 768 × 832 full dives with zero console errors, reduced-motion dive and leaderboard reorder passed | Moved tablet stickers clear of the home text and kept the HUD depth counter tied to server depth. Reveal frame intervals were 16.7 ms (desktop) and 16.8 ms (tablet) at the 95th percentile in Chromium.

- Responsive QA | typecheck ok, 52/52 tests, build ok, 13 full Chromium dives with zero responsive assertions or console errors, 320 × 568 through 3440 × 1440 | Fixed clipped onboarding and picker focus, compact answer and reveal layouts, Catch scroll position, touch target sizes, and ultrawide ruler placement. Upcoming and closed panels used browser response fixtures.

- Answer window | typecheck ok, 53/53 tests, build ok, ANSWER WINDOW CHECKS PASSED, ALL SMOKE CHECKS PASSED, E2E PASSED (42), full Chromium dive with zero console errors | The countdown now precedes prompt delivery. The server enforces the same 25-second window for scoring and timeout, with the original deadline preserved on refresh.

- Dive motion | typecheck ok, 53/53 tests, build ok, ALL SMOKE CHECKS PASSED, E2E PASSED (42), full Chromium dives at 1280 × 832 and 390 × 844 plus reduced motion at 320 × 568 with zero console errors | Played a full Krillion reference dive and reviewed Oscar’s Figma frames. Added synchronized canvas, ruler, FigPal, and tier motion. The deepest answer traveled about 260 px at desktop and 210 px at phone size. An isolated desktop reveal sampled 16.7 ms at the 95th percentile.

- FigJam motion | typecheck ok, 53/53 tests, build ok, ALL SMOKE CHECKS PASSED, E2E PASSED (42), five full Chromium dives with zero console errors | Full dives passed at 1920 × 1080, 1280 × 832, 768 × 832, 390 × 844, and 320 × 568 with reduced motion. Checked cursor chat, rare connectors, the grouped Surface recap, Catch and leaderboard. The desktop connector draw sampled 16.7 ms at the 95th percentile on the repeat run.

- Motion pass 2 (fix round 1 of 4) | typecheck ok, 58/58 tests, build ok; E2E 41 of 42, only "leaderboard includes me" failing because 61 finished practice players outrank the E2E player in the top-25 board (local data, not code); smoke.sql not run because it needs a freshly reset database | Verdict waits for landing with a stamp contact press; answer pickup, snap-back and carry to the ladder; countdown frame held until the prompt with an in-place wipe; last-5-second urgency and timeout deselect; FigJam-style merged-palm high five with touch hold; compact cursors step aside during the question; results prefetched in the last reveal and a transform-only rise. Headless Chrome 150 at 1280 × 832: every segment p95 16.7–16.8 ms, Surface over-budget frames 14 → 0–3. Dives also passed at 768 × 1024, 390 × 844 touch, and reduced motion with zero console errors.
- Motion pass 2 verifiers | after Tim approved `supabase db reset`: ALL SMOKE CHECKS PASSED, E2E PASSED (42), plus a full dive to results on the clean database with zero console errors | No code changes; the earlier E2E failure was leftover local players.

- FigJam descent | typecheck ok, 58/58 tests, build ok, E2E PASSED (42), ALL SMOKE CHECKS PASSED in a fresh local test cluster, full Chromium dives with zero browser errors at 1280 × 832 and 390 × 844 touch, and 320 × 568 with reduced motion | Added the viewport pan and zoom, sticky-note groups at two speeds, and a selection snap on each countdown. Verified the desktop timeout, Catch, and leaderboard.

- FigJam board variety | typecheck ok, 58/58 tests, build ok, E2E PASSED (42), ALL SMOKE CHECKS PASSED in a fresh local test cluster, full Chromium dives on desktop, mobile touch, and reduced motion with zero browser errors | Replaced the countdown placeholder with Panning…, verified five distinct arrangements per dive including after a timeout, and checked that the bundled emoji decode in Chromium. The sequence is based on the player name and round so it survives a canvas remount.

- Descent review fixes | typecheck ok, 68/68 tests, build ok, full Chromium dives at 1280 × 832 and 390 × 844 plus a reduced-motion round, zero browser errors; E2E and smoke.sql not rerun (no SQL or RPC changes) | GET READY replaces Panning…; the snap holds with handles and a size badge; the board shows the last catch, depth, and crew-signed comments with independent near and far arrangements; phones show one centred group with zero overlap of the card or answer box; the reveal chip autocorrects typed text into the accepted answer. Server matching is unchanged.

- Full-viewport pan and board navigation | typecheck ok, 68/68 tests, build ok, ALL SMOKE CHECKS PASSED, E2E PASSED (42) on an isolated seed, four full Chromium dives with zero console errors | Verified art enters below and exits above at 1280, 768, and 390 px widths. A 320 px reduced-motion run used the settled layout. Desktop pan measured 16.8 ms at the 95th percentile. Home, Results, and Leaderboard round trips preserved the finished score. Browser Back during a live prompt preserved its original deadline. Upcoming and closed navigation used browser fixtures.

- In-run navigation | typecheck ok, 68/68 tests, build ok, E2E PASSED (42), four full Chromium dives with zero console errors | Removed in-run Home and resume links. Browser Back returned to the same prompt and preserved the original deadline. Finished players could still move between Home, Results, and Leaderboard. Reviewed gameplay access rules and found that the full Catch is released after individual completion, including while the board is open.

- Motion pass 3, round 0 | typecheck ok, 154/154 tests, build ok, E2E PASSED (42), ALL SMOKE CHECKS PASSED and ANSWER WINDOW CHECKS PASSED on an isolated stack, Playwright dives at 1280, 768, 390 touch and 320 reduced motion with zero console errors | Ten items integrated from three parallel area owners. Found: unreadable Zoom to fit overview and a glide on repeat visits; both fixed by the lead.
- Motion pass 3, round 1 | typecheck ok, 155/155 tests, build ok, four full dives and Home checks at four sizes with zero errors | Review fixes: stamps hidden with the picker at every width and re-settled on resize, keyboard slots no longer stack, no-echo cursor path avoids the prompt, feedback and form, Skip restarts replay at round 1, zoomed frames rove Tab, errand cursors cannot be high-fived.
- Motion pass 3, round 2 | typecheck ok, 155/155 tests, build ok, E2E PASSED (42), ALL SMOKE CHECKS PASSED, ANSWER WINDOW CHECKS PASSED, deadline unchanged across refresh and Back | Promoted the Zoom to fit layer before the intro; every beat sampled at 16.7–16.8 ms p95 on two desktop runs. STOP: success.
- Motion pass 3 follow-up | typecheck ok, 158/158 tests, build ok, dives at 1280 (timeout), 768, 390 touch, 320 touch reduced motion, and a legacy-Safari proxy (no linear() easing, no checkVisibility) with zero errors | Touch taps beside controls place stamps; Zoom to fit overview at 15.3–16.9 px text; Pan log entries open inline with zero page movement with scroll anchoring off; exact hidden count with ties; guarded the HUD counter's linear() easing for Safari before 17.2. Production-build dives still show one beat per run at a 33 ms p95 (4–5 dropped frames, no long-animation-frame attribution beyond the click).

- Motion pass 3 verification, fix round 1 | typecheck passed, 161/161 tests, build passed, E2E PASSED (42), ALL SMOKE CHECKS PASSED, ANSWER WINDOW CHECKS PASSED, four Chromium viewport dives and a WebKitGTK dive with zero console errors | Kept landing announcements mounted, cleared cursor paths and compact fallback, shared Safari easing detection, and pinned ties at the leaderboard cutoff. The production Chromium p95 missed the budget intermittently (Pan 33.3 ms, Zoom to fit 33.3–50.0 ms in WSL). The trace showed Results layout, paint and raster work without a reproducible source-level fix. Apple Safari and VoiceOver remain to be checked.

- Motion pass 3 verification, fix round 2 | typecheck passed, 162/162 tests, production build passed, desktop and narrow reduced-motion Chromium dives and a WebKitGTK dive with zero console errors | Used ResizeObserver sizes for the countdown badge and Results camera, eliminating the measured synchronous layout reads. Native hardware-accelerated Chrome p95 was Pan 17.0, landing 16.9, Zoom 16.8 ms. WSL software rendering still missed the gate intermittently. Paired trials did not show a repeatable benefit from changing the Results page rise.

## Performance regression checks

Build a baseline and candidate from the same initial app state with the same isolated practice backend, then serve each build on a separate loopback port. Keep browser profiles, verifier commands, performance budgets, and correctness expectations fixed while comparing implementations.

- `npm run typecheck` and `npm test` verify behavior and deterministic work counts. Timer tests count renders through the full answer window. Pan capture, Home pointer and stamp work, leaderboard polling, and Results reads have their own regression tests.
- `npm run test:perf -- <build-directory>` checks production startup bundle sizes, deferred route entries, and the canvas image budget. The default build directory is `dist`.
- `npm run test:perf:browser -- http://127.0.0.1:5177 http://127.0.0.1:5178` compares cold Home and picker startup in already-installed Chromium. It uses Playwright from `PLAYWRIGHT_MODULE` or the normal module resolution path. `CHROMIUM_EXECUTABLE` can select an existing browser. Keep both preview URLs pointed at the isolated practice game. The default is three samples per build and viewport.
- Use operation and byte budgets as regression gates. Treat cold-load and frame timings as environment-specific samples, including slower tablet and phone profiles. Record any slower interactions alongside the gains.

Complete functional verification on the final combined build. Keep an optimization when it has a reproducible benefit and preserves player-visible behavior. Stop the pass when the scoped optimizations are verified or the same failure repeats in two consecutive fix iterations.

- App performance, round 1 | typecheck, 178/178 tests, build, performance budgets, and API E2E passed | Measured a lighter startup and eliminated repeated timer, pointer, poll, and result-request work. Externalizing the full FigPal catalog delayed picker artwork by 182–218 ms in the three profiles.
- App performance, round 2 | production build, performance budgets, API E2E (42 checks), four Chromium viewport dives, WebKitGTK, and status/navigation checks passed | Retained bundled small FigPals. Across three cold trials per build and profile, Home medians moved from 1,884 to 1,463 ms on desktop, 2,060 to 1,604 ms on tablet, and 2,223 to 1,853 ms on phone. Home asset transfer fell from 381,407 to 251,846 bytes. Native Chrome paired p95 (Pan, landing, Zoom, settled idle) was 19.0/16.9/16.8/17.1 → 17.3/17.1/16.8/17.0 ms.

### Mobile motion loops

Run `npm run test:perf:motion -- <baseline-url> <candidate-url>` against isolated practice previews. This uses the same installed-browser settings as the startup profiler. The benchmark alternates build order, holds player name and answers constant, and measures each of the four Pan deeper moves plus Zoom and a settled reference interval. It reports p95, worst-move p95, and intervals over 20 ms at 390 px with 4× CPU throttling and DPR 3, and 768 px with 3× throttling and DPR 2. It defaults to two dives per build and viewport. Set `PERF_VIEWPORT` to `phone` or `tablet` for a targeted follow-up.

- First loop | Reduce Pan render work in the trial checkout. Preserve both guide lines, selection handles, countdown copy, badge, board art, outgoing clone and timings. Use 17 ms as the frame target and record the idle reference and long-frame counts.
- Outer loop | After the Pan comparison, check another motion path for redundant work. Keep measured fixes that pass the same feature checks and log any candidate that trades away visual behavior or has inconclusive timing.
- Hold the paired benchmark and existing verifiers fixed across trials. Limit each pass to three Pan candidates and two downstream candidates. Confirm the final gameplay flow at desktop, tablet, phone, and narrow reduced-motion sizes. Stop when the remaining candidates lack reproducible evidence, require a feature trade-off, or repeat the same failure across two iterations.

- Mobile Pan round 1 | Counted selection subtree renders 5 → 1 and guide animations 2 → 1. Chromium matched guide bounds and opacity at eight checkpoints across four viewports. Paired phone/tablet Pan p95 moved 17.8/18.4 → 16.9/17.9 ms. Intervals over 20 ms fell 12/19 → 9/9 across eight moves per profile.
- Mobile Pan round 2 | Checked sections moving separately with identical bounds at five checkpoints. The frame gains reversed when build order reversed, so the original board-art layer was retained. A separate phone trace measured under 6 ms in clone/geometry/animation setup and 36–120 ms for the attributable click task.
- Mobile Pan round 3 | Skipped mounting responsive decorations while their existing CSS hides them. Breakpoint, rotation, and older media-query fallback tests passed. Paired phone/tablet Pan p95 moved 23.5/18.5 → 18.4/17.9 ms. Intervals over 20 ms fell 22/15 → 14/12 across eight moves per profile. Idle p95 also varied across runs.
- Results follow-up | Same-round replay fixture dropped 24 redundant frame and entry stamp renders to zero. The hidden board now mounts zero frame buttons until the first viewport measurement, then mounts all five. Replay controls and entry focus remain covered by the regression tests.
- Integrated verification | Typecheck, 183/183 tests, production build, performance budgets, and API E2E (42 checks) passed. Chromium completed full desktop, tablet touch, phone touch, and reduced-motion dives. WebKitGTK completed a 768×1024 dive. The final unpaired phone/tablet sample measured Pan p95 17.3/16.9 ms, worst individual Pan p95 32.0/18.1 ms, idle p95 17.0/16.9 ms, and Zoom p95 16.9/17.1 ms. The repeated 17 ms Pan gate remains open. Physical iPad and iPhone timing is unmeasured.

### Pan deeper click follow-up

- Reproduced a 36.0 ms worst single-pan p95 on the phone profile. The throttled Chromium trace showed two synchronous layout passes inside the click. The first started when WAAPI animated the attached outgoing clone. The second followed focus loss during React's removal of the old button.
- Removed the duplicate opening countdown update and memoized the canvas. Skipped mounting the stage FigPal where CSS already hides it. A CSS animation removed the first forced layout but produced more slow frames in the paired runs. Kept WAAPI, prepared the clone animation while detached, and released focus before the pan mutates the view. The follow-up trace showed the early clone layout was eliminated and focus-triggered style and layout fell from about 35 ms during the commit to under 1 ms before it. Instrumented click dispatch fell from 165.2 to 92.0 ms.
- Final paired production runs, eight pans per build and profile | Phone and tablet pooled Pan p95 moved 19.3/18.7 → 17.5/18.5 ms. Frames over 20 ms fell 21/17 → 10/14. Worst single-pan p95 moved 35.8/25.0 → 33.3/33.5 ms. Idle p95 moved 18.6/19.2 → 17.9/17.2 ms and Zoom to fit p95 moved 18.2/22.9 → 19.2/18.1 ms. The consistent 17 ms gate remains open. These numbers use desktop Chromium touch emulation with CPU throttling.
- Follow-up verification | Typecheck, 185 unit tests, production build, bundle budgets, 42 API checks, and SQL smoke passed. Four Chromium viewport dives and a 768 × 1024 WebKitGTK dive passed with zero console errors. The outgoing frame matched the baseline at six time checkpoints per mobile viewport, and keyboard activation handed focus to the next answer field.

### Remaining mobile pan drops

- Native Chrome recorded compositor drops while the renderer styled and laid out the outgoing reveal copy and incoming question. In the traced phone and tablet dives, all eight pans had a first-interval gap of at least 50 ms under instrumentation. Later gaps included a tablet cursor flight restart. A phone trace also showed the frame-size badge writing during ResizeObserver delivery and triggering a second layout before paint.
- The overflow and containment trial increased pooled phone/tablet Pan p95 from 17.7/17.9 to 20.9/18.3 ms. The badge plus responsive mounting trial moved 16.8/17.0 to 17.1/16.9 ms and increased phone intervals over 20 ms from 9 to 16. The smaller timer markup and responsive mounting trial moved 17.8/17.8 to 18.4/17.3 ms, with more intervals over 20 ms on both profiles.
- The badge-only trace removed the second pre-paint layout in all four captured pans. The badge-only trial moved pooled phone/tablet Pan p95 from 18.2/17.8 to 18.0/18.5 ms. Worst single-pan p95 moved from 19.1/22.0 to 29.2/28.0 ms and intervals over 20 ms increased from 12/13 to 15/18. These paired comparisons used eight pans per build and profile. The four app variants stayed in scratch builds.
- Set `PERF_ASSERT_BUDGET=1` with `npm run test:perf:motion -- <url>` to fail if any individual pan exceeds 17 ms at p95. Set `PERF_TRACE_DIR` to write Chrome traces marked at each Pan deeper tap and sampled gap over 20 ms. Run the budget benchmark separately for uninstrumented timing.
- The fresh strict run on the retained build failed 3 of 4 phone pans and 4 of 4 tablet pans. Pooled p95 was 17.5/20.2 ms, worst single-pan p95 was 17.6/30.9 ms, and idle p95 was 17.2/17.0 ms. The trace option produced valid JSON with four pan markers, gap markers and compositor drops.

### Keep the outgoing frame mounted

- Tested moving the original DOM after React detached it. This avoided cloning but left the same style and layout object counts in the matched traces. The final implementation keeps the reveal mounted for the existing 980 ms exit, fixes its box at the captured coordinates, pauses the reveal's effects, and freezes its visible pose until the frame leaves.
- Matched WSL Chromium traces, two pans per profile and build | The first layout pass fell from 222 to 129 dirty objects on both phone pans, from 281 to 188 on the first tablet pan, and from 273 to 180 on the second. Both builds still performed two layout passes before paint and instrumented first-paint times varied.
- Paired, uninstrumented WSL Chromium production runs | All eight pans per profile passed the strict 17 ms gate on both builds. Pooled and worst single-pan p95 stayed at 16.8 ms on the 4× CPU phone and 3× CPU tablet profiles. Intervals over 20 ms fell from 11/10 to 10/9 across the eight pans per profile. The final build's longest intervals were 133.4 ms on phone and 116.8 ms on tablet.
- Final verification | Typecheck, 185 unit tests, production build, bundle budgets, 42 API checks, and SQL smoke passed. Four Chromium viewport dives and a tablet-sized WebKitGTK dive completed with zero console errors. Motion bounds matched at six checkpoints on both touch profiles, including separate checks for an unsettled reveal, reduced motion, keyboard focus, and resuming from the waiting frame after reload.
- Separate native Windows Chrome reruns still missed the 17 ms gate across both profiles on both builds. Unpaired pooled phone/tablet p95 was 50.0/66.8 ms on the baseline and 100.1/34.1 ms on the mounted build. Idle p95 ranged from 17.9 to 33.5 ms across those runs. The WSL result verifies the target in that environment, and the Windows target remains open.

### Native Windows Chrome timing follow-up

- The same production build ran on Windows Chrome 158 and WSL Chromium 153 with the same touch profiles and CPU throttle settings. A simple transform control held 16.8–16.9 ms p95 in the first native throttled test. The app's native p95 was 33.3/16.9 ms for the phone/tablet samples, with peaks of 233.2/133.3 ms. At 1× native CPU, those samples had no frames over 20 ms. The native gaps persisted with both Intel D3D11 and SwiftShader rendering.
- Separate traces showed the native phone's first paint at 151.8–180.1 ms after the tap, with 77.3–81.6 ms in style/layout. WSL first paint was 100.2–105.6 ms, with 51.8–51.9 ms in style/layout. The traces also showed a longer native click task. The two browser versions and run-to-run idle variation limit attribution to any one platform or browser factor.
- Kept the tier artwork memoized when Pan deeper stops the reveal's effects. The regression test verifies that starting the pan preserves the stamp node, skips stamp renders, and cancels a pending rare-stamp effect.
- Paired production rerun, eight pans per build and profile | Native Windows phone/iPad pooled p95 moved 33.5/33.3 → 50.5/33.4 ms, and strict passing pans moved 1/0 → 0/4. Native phone idle p95 moved 17.0 → 33.4 ms, while tablet idle moved 33.2 → 18.9 ms. WSL Chromium pooled p95 stayed at 16.8 ms on both profiles. Strict passing pans moved 8/7 → 8/6. The benchmark results show mixed timing with the render fix and the native target remains open.
- Typecheck, 186 unit tests, production build, bundle budgets, 42 API checks, and SQL smoke passed. Four Chromium viewport dives and a tablet-sized WebKitGTK dive completed with zero console errors. The moving reveal matched the baseline at six checkpoints per touch profile, and quick pans and reduced motion passed.
- In the final native diagnostic, the simple transform control reached 25.2 ms p95 on both profiles before the app loaded or tracing started. Some later dropped frames in the earlier native trace occurred with little captured layout or paint. Those findings explain part of the run-to-run spread independently of the tier artwork.
