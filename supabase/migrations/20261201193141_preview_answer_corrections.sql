begin;

create or replace function private.score_answer(p_game_slug text, p_round int, p_answer text, p_preview boolean, p_confirmed_answer text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  g           public.games;
  pl          private.players;
  pr          private.player_rounds;
  v_raw       text := left(btrim(coalesce(p_answer, '')), 100);
  v_norm      text;
  v_answer_id uuid;
  v_answer    text;
  v_attempt   private.attempts;
  v_tier      text;
  v_points    int;
  v_now       timestamptz;
begin
  g  := private.game_by_slug(p_game_slug);
  pl := private.require_player(g.id);

  -- Match finalize_player's lock order.
  perform 1 from private.players where id = pl.id for update;
  select * into pr from private.player_rounds
   where player_id = pl.id and round = p_round
   for update;
  if not found then
    raise exception 'round_not_started';
  end if;
  if pr.resolved_at is not null then
    raise exception 'round_already_resolved';
  end if;
  v_now := clock_timestamp();
  if v_now < pr.clock_starts_at then
    raise exception 'round_not_open';
  end if;
  if v_now >= pr.deadline then
    raise exception 'time_up';
  end if;
  if p_confirmed_answer is null and (select count(*) from private.attempts where player_round_id = pr.id) >= 30 then
    raise exception 'too_many_attempts';
  end if;

  v_norm := private.normalize_answer(v_raw);
  if v_norm = '' then
    return jsonb_build_object('accepted', false, 'reason', 'empty', 'input', v_raw,
                              'server_now', now(), 'deadline', pr.deadline);
  end if;

  -- The latest preview is the only confirmation that can score. It already used a guess.
  if p_confirmed_answer is not null then
    select * into v_attempt from private.attempts
    where player_round_id = pr.id order by id desc limit 1;
    if v_attempt.raw_answer = v_raw and not v_attempt.accepted then
      select id into v_answer_id from private.accepted_answers
      where id = v_attempt.matched_answer_id and prompt_id = pr.prompt_id and answer = p_confirmed_answer;
    end if;
  else
    v_answer_id := private.match_answer(pr.prompt_id, v_raw, v_norm);
  end if;

  select a.answer, a.tier, t.points
    into v_answer, v_tier, v_points
    from private.accepted_answers a
    join public.tiers t on t.key = a.tier
   where a.id = v_answer_id;

  -- Explicitly accepted aliases and shortcut forms can score on the first submit.
  if p_preview and p_confirmed_answer is null and v_answer_id is not null and not exists (
    select 1 from private.accepted_answers a
    cross join lateral unnest(array_prepend(a.answer, a.aliases)) as spelling(value)
    where a.id = v_answer_id and private.normalize_answer(spelling.value) = v_norm
  ) then
    insert into private.attempts (player_round_id, raw_answer, normalized, matched_answer_id, accepted)
    values (pr.id, v_raw, v_norm, v_answer_id, false);

    return jsonb_build_object('accepted', false, 'reason', 'correction', 'input', v_raw,
                              'suggestion', v_answer, 'server_now', clock_timestamp(), 'deadline', pr.deadline);
  end if;

  if p_confirmed_answer is null then
    insert into private.attempts (player_round_id, raw_answer, normalized, matched_answer_id, accepted)
    values (pr.id, v_raw, v_norm, v_answer_id, v_answer_id is not null);
  elsif v_answer_id is not null then
    update private.attempts set accepted = true where id = v_attempt.id;
  end if;

  if v_answer_id is null then
    return jsonb_build_object('accepted', false, 'reason', 'no_echo', 'input', v_raw,
                              'server_now', now(), 'deadline', pr.deadline);
  end if;

  update private.player_rounds
     set resolved_at = v_now, accepted_answer_id = v_answer_id,
         tier = v_tier, points = v_points, final_input = v_raw
   where id = pr.id;

  update private.players set score = score + v_points where id = pl.id;
  perform private.finish_if_done(pl.id);
  -- Closed game: this was the last round the player can reach.
  perform private.finalize_player(pl.id);

  return private.round_json(pr.id) || jsonb_build_object('player', private.player_json(pl.id));
end;
$$;

-- Keep the original three-argument API for existing clients.
create or replace function public.submit_answer(p_game_slug text, p_round int, p_answer text)
returns jsonb
language sql security definer
set search_path = ''
as $$
  select private.score_answer(p_game_slug, p_round, p_answer, false, null)
$$;

create or replace function public.submit_answer_with_preview(
  p_game_slug text, p_round int, p_answer text, p_confirmed_answer text
)
returns jsonb
language sql security definer
set search_path = ''
as $$
  select private.score_answer(p_game_slug, p_round, p_answer, true, p_confirmed_answer)
$$;

revoke all on function private.score_answer(text, int, text, boolean, text)
  from public, anon, authenticated;
revoke all on function public.submit_answer_with_preview(text, int, text, text)
  from public, anon, authenticated;
grant execute on function public.submit_answer_with_preview(text, int, text, text)
  to authenticated;

commit;
