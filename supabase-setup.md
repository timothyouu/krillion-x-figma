# Figillion: Supabase setup (for Chris)

Use this guide to verify the hosted game, set up a fresh backend, and prepare the event. The full design is in [specs.md](specs.md) (sections 4, 5 and 9).

Vercel Production uses Chris's team Supabase project. Vercel Preview uses `figillion-test`. Both projects should use the merged gameplay migrations and the same repository `practice` seed.

### Which board the site shows

| Slug | Content and use |
|---|---|
| `practice` | Generic smoke-test board from the repository seed, with five prompts and 52 accepted answers. |
| `figma-sample-local` | Temporary Figma practice board copied from `figillion-test` to Chris's project, with five prompts and 64 accepted answers. Production was switched to this board for the Nov 30 rehearsal. |
| `midyear-2026` | All Hands board. Import the approved questions separately and verify the event window before switching Production. |

Figma branding appears on every board. To check which questions a deployment serves, check its `VITE_GAME_SLUG`. Each board has its own questions, scores, and leaderboard.

Start with [`supabase/migrations/20261124000000_figillion_init.sql`](supabase/migrations/20261124000000_figillion_init.sql) and apply the follow-up migrations in section 3. Then switch on anonymous sign-ins and send Timothy the two values in section 5. Review the SQL before running it. Tell Timothy about any changes so the spec stays in sync.

---

## 1. Create the project (5 min)

1. In the Supabase dashboard, create a new project in the team's org.
   - Name: `figillion`
   - Region: closest to most Campus Leaders (US West or US East).
   - Database password: generate one and keep it in your password manager. **Don't share it.**
2. Plan: Free works for testing. For Dec 8 (about 220 players), check the plan's limits on the project's Usage page. We don't use Realtime (the leaderboard polls), so the free tier's ~200 Realtime connection cap doesn't apply.

## 2. Switch on anonymous sign-ins (2 min)

Players join with just a name, so every device signs in anonymously.

1. **Authentication → Sign In / Providers → Allow anonymous sign-ins: on.** Save.
2. **Authentication → Rate Limits:** anonymous sign-ins are limited per IP per hour (30 by default). Raise it to **300** before Dec 8 in case people share a network.
3. Leave email confirmations and other providers alone; we don't use them.

## 3. Run the migration (5 min)

Pick one:

**Option A: SQL Editor (no tools needed)**
1. Open **SQL Editor → New query**.
2. On a fresh project, run the [initial migration](supabase/migrations/20261124000000_figillion_init.sql), then the [answer-window migration](supabase/migrations/20261125025004_enforce_prompt_answer_window.sql), then the [game-close migration](supabase/migrations/20261126041750_finish_dives_when_game_closes.sql), then the [Figillion tier rename](supabase/migrations/20261201060130_rename_figillion_tier.sql). On an existing project, apply the pending migrations only, in that order.
3. Seed an empty practice board only. [`supabase/seed.sql`](supabase/seed.sql) creates five generic prompts and 52 answers. It uses a forced import, which replaces practice prompts and resets existing practice progress. On a populated board, verify the existing content instead.

**Option B: Supabase CLI**
```bash
supabase link --project-ref <project-ref>
supabase db push                 # applies supabase/migrations
psql "<connection string>" -f supabase/seed.sql  # fresh practice database only
```

Use `db push` when the remote migration history matches the repository versions. For hosted projects updated through the SQL Editor or a different migration history, verify the deployed functions first and run only the pending SQL. The game-close migration installs `private.finalize_game` and makes `get_catch` raise `catch_locked` while anyone can still score.

What it creates:

| Schema | Objects | Exposed to the app? |
|---|---|---|
| `public` | `games`, `tiers` | Read-only |
| `public` | `import_prompts`, `import_answers` | No (locked CSV landing tables) |
| `private` | `prompts`, `accepted_answers`, `players`, `player_rounds`, `attempts` | No. The schema isn't exposed by the API at all |
| `public` | 8 RPCs: `get_my_progress`, `join_game`, `start_prompt`, `submit_answer`, `finish_prompt`, `get_results`, `get_catch`, `get_leaderboard` | Yes, the only way in |
| `private` | `publish_import()`, `finalize_game()` and helpers | No. You run them from the SQL Editor |

### Figillion tier rollout

Deploy the frontend that supports both tier keys before applying the tier rename to an existing project. Have players refresh older builds and apply the migration between games. It renames the 100-point tier and updates saved answers, resolved rounds, and staged imports in one transaction. Scores and progress carry forward. Use `figillion` in new imports.

### Answer-window fix for an existing project

Apply [migration 20261125025004](supabase/migrations/20261125025004_enforce_prompt_answer_window.sql) before deploying the matching frontend. If you already ran the initial migration, this SQL file is the only Supabase change needed for the timer fix. It replaces four RPC definitions and preserves existing prompts, answers, scores, and round deadlines.

On the updated frontend, the countdown runs before the browser requests the prompt. The server starts the game’s configured answer window when it sends the prompt. For the standard 25-second round, it accepts answers from `clock_starts_at` up to but excluding `deadline`. Timeout can resolve at that same deadline. Refreshing after the prompt appears keeps the existing deadline.

After deploying both parts, play a fresh `practice` dive. Confirm that the countdown shows no question, the question appears when the timer starts at 25, and a refresh during that prompt shows the remaining time. Let one round expire and confirm it scores zero.

## 4. Check it's locked down (5 min)

In the SQL Editor:

```sql
-- Practice parity: both projects should return the same settings, counts, and fingerprints.
select g.round_count, g.prompt_seconds, g.countdown_seconds,
       count(distinct p.id) as prompts, count(a.id) as answers,
       md5(jsonb_agg(distinct jsonb_build_array(p.round, p.theme, p.text)
                    order by jsonb_build_array(p.round, p.theme, p.text))::text) as prompt_hash,
       md5(jsonb_agg(jsonb_build_array(p.round, a.answer, a.aliases, a.tier, a.fun_fact)
                    order by p.round, a.answer, a.tier, a.aliases::text, a.fun_fact)::text) as answer_hash
from public.games g
join private.prompts p on p.game_id = g.id
join private.accepted_answers a on a.prompt_id = p.id
where g.slug = 'practice'
group by g.id;

-- Leaderboard works
select public.get_leaderboard('practice');
```

Then from a terminal, as the public would (replace the two values from step 5):

```bash
# Should FAIL: the answer key isn't reachable through the API
curl "$SUPABASE_URL/rest/v1/accepted_answers?select=*" -H "apikey: $ANON_KEY"
curl "$SUPABASE_URL/rest/v1/import_answers?select=*"  -H "apikey: $ANON_KEY"

# Should WORK: public tables and the leaderboard
curl "$SUPABASE_URL/rest/v1/tiers?select=*" -H "apikey: $ANON_KEY"
curl -X POST "$SUPABASE_URL/rest/v1/rpc/get_leaderboard" -H "apikey: $ANON_KEY" \
     -H "Content-Type: application/json" -d '{"p_game_slug":"practice"}'
```

Expect five rounds, 25 seconds per round, a three-second countdown, five prompts, and 52 answers. The public leaderboard should work without signing in. Test with both the `anon` and `authenticated` roles to confirm that the private schema and both import tables are inaccessible. The gameplay RPCs are available to signed-in players, including anonymous sign-ins. Personal results are available when the dive ends, and the Catch unlocks after the game closes and the final scoring window ends.

Review **Advisors → Security**. The gameplay RPCs intentionally use `SECURITY DEFINER`; verify their grants and player checks before changing them.

## 5. Send Timothy these two values

From **Project Settings → API Keys** (and the project URL on the project's home or **Data API** page):

| Value | Looks like | Where it goes |
|---|---|---|
| Project URL | `https://<ref>.supabase.co` | `VITE_SUPABASE_URL` in `.env.local` and Vercel |
| Publishable key (or legacy **anon** key) | `sb_publishable_…` or a long `eyJ…` JWT | `VITE_SUPABASE_ANON_KEY` in `.env.local` and Vercel |
| Game slug | `practice` for generic smoke tests, `figma-sample-local` for the Figma rehearsal, `midyear-2026` on event cutover | `VITE_GAME_SLUG` in Vercel |

After editing Vercel variables, redeploy. Check that the deployed page loads the intended game in both a fresh and a returning browser. The variables are baked into the frontend build, so already-open tabs pick up the change on reload. Live scores and game state continue to refresh from Supabase within the open page.

Send them in a **DM to Timothy**, not a shared channel. They end up in the public JS bundle anyway, but there's no reason to post them around.

**Never send or paste anywhere:** the **secret / service_role key**, the **database password**, or the **connection string with the password in it**. These bypass every access rule. They don't go in Vercel, `.env.local`, GitHub, or Slack.

Optional: invite Timothy to the project with a **Developer** role so he can read logs and run test queries. That way he doesn't need any keys beyond the two above.

## 6. Create the event game

```sql
insert into public.games (slug, title, opens_at, closes_at)
values ('midyear-2026', 'Figillion · Midyear All Hands',
        '2026-12-08 00:00:00-08', '2026-12-09 00:00:00-08')
on conflict (slug) do nothing;  -- The event window is provisional.
```

The dates above are provisional. Confirm the actual opening and closing time before making the event game public. Once the content and window are verified, switch Production to `VITE_GAME_SLUG=midyear-2026` and redeploy.

To change the window for an approved test or extend it on the day:

```sql
update public.games set opens_at = now(), closes_at = now() + interval '2 hours'
where slug = 'midyear-2026';
```

## 7. Import Ankita's questions

Use the approved questions and answers to prepare two tabs in a private Google Sheet. The header row must match these column names exactly:

**Tab `prompts`**

| game_slug | round | theme | prompt |
|---|---|---|---|
| midyear-2026 | 1 | Shortcuts | Name a Figma keyboard shortcut you use every day |

**Tab `answers`**

| game_slug | round | answer | aliases | tier | fun_fact |
|---|---|---|---|---|---|
| midyear-2026 | 1 | Auto layout (Shift A) | shift a\|auto layout | uncommon | |
| midyear-2026 | 1 | Pixel preview (Ctrl P) | pixel preview | figillion | Shows exactly how a design renders at 1x. |

- `aliases`: other spellings separated by `|`. Add common alternate names, abbreviations, and Mac/Windows shortcut forms. The matcher also handles formatting variants and close typos. Short abbreviations and shortcut keys require the right spelling, and equally close answers are rejected.
- `tier`: `common`, `overplayed`, `uncommon`, `rare`, `deep_cut`, `figillion` (labels like "Deep Cut" also work).
- `fun_fact`: only needed for figillion answers; it shows at the top of the Catch.

Steps:
1. In the Sheet: **File → Download → CSV** for each tab. Save to your Downloads folder, **not the repo** (the repo is public).
2. In the dashboard **Table Editor**, open `public.import_prompts` → **Insert → Import data from CSV** → pick `prompts.csv`. Do the same for `public.import_answers` with `answers.csv`.
3. In the SQL Editor:
   ```sql
   select private.publish_import('midyear-2026');
   ```
   - On success it moves the rows into the private tables, clears that game's staged rows, and returns a summary with answer counts per round and tier.
   - On failure it changes nothing and lists every problem: missing rounds, unknown tiers, a round with no figillion, or one alias that matches two answers. Fix the sheet, review the staged row counts, and clear only the approved game's staged rows before retrying.
4. Delete the CSV files from your Downloads folder.

Re-importing after people have played needs `select private.publish_import('midyear-2026', p_force => true);`, which **resets everyone's progress for that game**. Don't do that on Dec 8.

## 8. Game day (Dec 8)

### Before the window opens: clear test content

Run these cleanup steps only after the last dry run, after confirming the named rows are disposable. Before deleting `figma-sample-local`, verify Production serves `midyear-2026` (or `practice` if the event board is still being prepared). The `midyear-2026` prompts and answers stay in place.

```sql
-- 1. The temporary Figma sample game, if it was ever loaded here. Cascades its prompts, answers and players.
delete from public.games where slug = 'figma-sample-local';

-- 2. Dry-run players in the real game, so the Dec 8 leaderboard starts empty. Cascades their rounds and attempts.
delete from private.players p
using public.games g
where g.id = p.game_id and g.slug = 'midyear-2026';

-- 3. Leftover CSV staging rows for this event only.
delete from public.import_answers where game_slug = 'midyear-2026';
delete from public.import_prompts where game_slug = 'midyear-2026';

-- 4. Check: expect midyear-2026 with 5 prompts and 0 players, plus practice.
select g.slug,
       (select count(*) from private.prompts p where p.game_id = g.id) as prompts,
       (select count(*) from private.players pl where pl.game_id = g.id) as players
from public.games g
order by g.slug;
```

Keep `practice` for smoke tests. It has its own leaderboard. If you'd rather nobody wanders into it on the day, close it with `update public.games set closes_at = now() where slug = 'practice';`.

Nothing in GitHub needs cleaning. The repo only ever holds the generic practice seed; local test content lives in the git-ignored `supabase/seed/` folder and in local databases.

### On the day

- Set the window (section 6) a day ahead. Finish the rehearsal before switching Production to `midyear-2026`, then verify the deployed site serves the event board.
- Watch: **Database → Query Performance** and **Logs → Postgres** for errors. Useful live counts:
  ```sql
  select count(*) filter (where finished_at is null) as diving,
         count(*) filter (where finished_at is not null) as finished
  from private.players p join public.games g on g.id = p.game_id
  where g.slug = 'midyear-2026';
  ```
- To end the game:
  ```sql
  update public.games set closes_at = now() where slug = 'midyear-2026';
  ```
  No new round starts after this. A player who is mid-round can still answer until that round's 25-second deadline. After that their dive finishes: rounds they didn't reach score 0, and they go to results. The Catch unlocks once all scoring windows on the board have ended. Players still on the page are finished as soon as their app next checks in.
- About 30 seconds after closing, finish everyone whose tab is gone so the leaderboard shows 0 diving:
  ```sql
  select private.finalize_game('midyear-2026');
  ```
  It returns `finalized` (players it just finished) and `still_answering` (rounds still inside their window). If `still_answering` isn't 0, wait a few seconds and run it again. It's safe to run more than once, and it refuses to run on a game that hasn't closed (`game_not_closed`).
- Reopening a game after `finalize_game` doesn't bring finalized players back. Their dives stay finished.

## 9. Error messages the app handles

The RPCs raise these exact messages; Timothy's UI maps them to screens or toasts.

| Message | Meaning |
|---|---|
| `game_not_found` | Wrong slug |
| `game_not_open` | Before `opens_at` or after `closes_at`. After the close, `start_prompt` only resumes a round still in progress. The client should resync progress, which then reports the dive finished. |
| `not_signed_in` | No anonymous session yet |
| `not_joined` | Player hasn't called `join_game` |
| `invalid_display_name` / `invalid_figpal` | Name not 1–24 chars / bad FigPal slug |
| `invalid_round` / `round_out_of_order` / `round_in_progress` | Client asked for the wrong round |
| `round_not_started` / `round_already_resolved` | Submitting to a round that isn't active |
| `round_not_open` | Submitted before the stored answer window opened. The client resyncs progress. |
| `catch_locked` | The board is open or a player still has time to score. Results can be viewed while the Catch is locked. |
| `time_up` | Submitted at or after the deadline. The client can call `finish_prompt`. |
| `time_not_up` | `finish_prompt` was called before the answer deadline. |
| `too_many_attempts` | 30 tries on one prompt |
| `not_finished` | Results or Catch requested before the dive is done |

## 10. Testing the migration locally (optional)

[`supabase/tests/smoke.sql`](supabase/tests/smoke.sql) runs about 50 checks: access rules, matching, timers, scoring, results, and import validation. With the Supabase CLI (`supabase start`, then `supabase db reset`), run it against the local database:

```bash
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1 -f supabase/tests/smoke.sql
```

Run [the answer-window regression test](supabase/tests/answer_window.sql) on the local practice seed after applying all migrations. It rolls back its test data and prints `ANSWER WINDOW CHECKS PASSED`. It checks prompt redaction during a preserved countdown, a fixed 25-second window, deadline reuse, rejection outside the window, and normal scoring inside it.

```bash
docker exec -i supabase_db_figillion psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/tests/answer_window.sql
```

For the game-close fix, run [the close-game test](supabase/tests/close_game.sql) the same way. It rolls back its test data and prints `CLOSE GAME CHECKS PASSED`. It checks a player between rounds, one mid-round, one whose tab is gone and one who never started, plus `finalize_game`.

```bash
docker exec -i supabase_db_figillion psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/tests/close_game.sql
```

Run [the answer-matching regression](supabase/tests/answer_matching.sql) and [the correction preview regression](supabase/tests/correction_preview.sql) the same way. They roll back their fixtures and cover matching, the confirmation flow, and the answer deadline. Apply the preview migration before deploying a frontend that calls `submit_answer_with_preview`.

On plain Postgres, run [`supabase/tests/local_stubs.sql`](supabase/tests/local_stubs.sql) first. It creates stand-ins for Supabase's `auth` schema and roles. A clean run ends with `ALL SMOKE CHECKS PASSED`.

### Close-game browser test

Use a disposable local Supabase project named `figillion_close_qa` on API port `59321` with anonymous sign-ins enabled. Start it with the migrations above. Seed a separate game from the repo root:

```bash
sed 's/practice/close-browser/g' supabase/seed.sql | docker exec -i supabase_db_figillion_close_qa psql -X -U postgres -d postgres -v ON_ERROR_STOP=1
```

Build the frontend with `VITE_GAME_SLUG=close-browser`, `VITE_SUPABASE_URL=http://127.0.0.1:59321`, and the disposable project's local public key in `VITE_SUPABASE_ANON_KEY`. Serve it with `npm run preview -- --port 5973`, then run `node scripts/e2e-game-close.mjs`. The script uses an existing Playwright installation and supports the same `PLAYWRIGHT_MODULE` and `CHROMIUM_EXECUTABLE` overrides as the performance scripts.

The test completes a full dive, closes the fixture while two other players are answering, and checks refresh, scoring, timeout, Catch unlock, and leaderboard order. Start with a fresh fixture for each run.

Run `smoke.sql`, `e2e-api.mjs`, and the close-game browser test on disposable data. They create test users or scores, and the browser test closes its fixture. For a hosted regression check without leaving test scores, use a unique fixture in a transaction that rolls back.

## Checklist

- [ ] Project created; DB password in your password manager
- [ ] Anonymous sign-ins on; anonymous rate limit raised
- [ ] Current migrations verified on Production and Preview
- [ ] Practice settings and content fingerprints match
- [ ] Lock-down checks in section 4 pass
- [ ] Project URL + publishable/anon key DM'd to Timothy (nothing else)
- [ ] (Optional) Timothy invited as Developer
- [ ] `midyear-2026` game row created and final window confirmed
- [ ] Approved event content imported and verified with `publish_import`
- [ ] Production event slug changed and redeployed at cutover
- [ ] Test content cleared (section 8) after the last dry run
