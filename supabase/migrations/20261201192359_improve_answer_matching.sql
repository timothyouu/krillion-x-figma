begin;

-- Keep the stored normalization and exact aliases intact. This key is only used for
-- corrections after checking the original spelling.
create or replace function private.answer_match_key(p_text text)
returns text
language sql immutable
set search_path = ''
as $$
  select regexp_replace(
    regexp_replace(
      private.normalize_answer(regexp_replace(normalize(p_text, NFD), U&'[\0300-\036f]|[''’]', '', 'g')),
      '^(a |an |the )?(figma )?', ''),
    ' (tee shirts?|t ?shirts?|tees?)$', ' shirt')
$$;

-- Lower scores are stronger. A null score means the spelling is too far away.
create or replace function private.answer_correction_score(p_input text, p_key text)
returns int
language plpgsql immutable strict
set search_path = ''
as $$
declare
  guess text := replace(p_input, ' ', '');
  candidate text := replace(p_key, ' ', '');
  guess_length int := char_length(guess);
  candidate_length int := char_length(candidate);
  distance int;
begin
  if guess = candidate and guess_length >= 3 then
    return 1;
  end if;
  if least(guess_length, candidate_length) < 5 or greatest(guess_length, candidate_length) > 200 then
    return null;
  end if;

  -- A different shortcut key or number can identify a different answer.
  if p_input ~ '(^|\s)(cmd|ctrl|opt|shift)(\s|$)' or p_key ~ '(^|\s)(cmd|ctrl|opt|shift)(\s|$)'
     or regexp_replace(guess, '[^0-9]', '', 'g') <> regexp_replace(candidate, '[^0-9]', '', 'g') then
    return null;
  end if;

  distance := extensions.levenshtein_less_equal(guess, candidate, 2);
  if distance = 1 then
    return 2;
  end if;
  if distance = 2 then
    if guess_length = candidate_length and exists (
      select 1
      from generate_series(1, guess_length - 1) as swap(pos)
      where overlay(guess placing substr(guess, pos + 1, 1) || substr(guess, pos, 1) from pos for 2) = candidate
    ) then
      return 2;
    end if;
    if least(guess_length, candidate_length) >= 12 and left(guess, 1) = left(candidate, 1) then
      return 3;
    end if;
  end if;
  return null;
end;
$$;

create or replace function private.match_answer(p_prompt_id uuid, p_input text, p_normalized text)
returns uuid
language sql stable
set search_path = ''
as $$
  with answers as materialized (
    select id, answer, aliases
    from private.accepted_answers
    where prompt_id = p_prompt_id
  ), exact as (
    select a.id
    from answers a
    where p_normalized <> ''
      and exists (
        select 1 from unnest(array_prepend(a.answer, a.aliases)) as spelling(value)
        where private.normalize_answer(spelling.value) = p_normalized
      )
  ), input as materialized (
    select private.answer_match_key(p_input) as key
  ), corrections as (
    select a.id, min(private.answer_correction_score(
      input.key, private.answer_match_key(spelling.value)
    )) as score
    from answers a
    cross join input
    -- A trailing parenthetical can qualify an otherwise complete name.
    cross join lateral unnest(array_append(
      array_prepend(a.answer, a.aliases), nullif(regexp_replace(a.answer, '\s+\([^()]+\)$', ''), a.answer)
    )) as spelling(value)
    where not exists (select 1 from exact)
    group by a.id
  ), best as (
    select id from exact
    union all
    select id from corrections where score = (select min(score) from corrections)
  )
  -- Multiple aliases of one answer are harmless. A tie between answers is a miss.
  select (array_agg(id))[1] from best having count(*) = 1
$$;

revoke all on function private.answer_match_key(text),
  private.answer_correction_score(text, text), private.match_answer(uuid, text, text)
  from public, anon, authenticated;

create or replace function public.submit_answer(p_game_slug text, p_round int, p_answer text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  g           public.games;
  pl          private.players;
  pr          private.player_rounds;
  v_raw       text := left(btrim(coalesce(p_answer, '')), 100);
  v_norm      text;
  v_answer_id uuid;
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
  if (select count(*) from private.attempts where player_round_id = pr.id) >= 30 then
    raise exception 'too_many_attempts';
  end if;

  v_norm := private.normalize_answer(v_raw);
  if v_norm = '' then
    return jsonb_build_object('accepted', false, 'reason', 'empty', 'input', v_raw,
                              'server_now', now(), 'deadline', pr.deadline);
  end if;

  v_answer_id := private.match_answer(pr.prompt_id, v_raw, v_norm);
  select a.tier, t.points
    into v_tier, v_points
    from private.accepted_answers a
    join public.tiers t on t.key = a.tier
   where a.id = v_answer_id;

  insert into private.attempts (player_round_id, raw_answer, normalized, matched_answer_id, accepted)
  values (pr.id, v_raw, v_norm, v_answer_id, v_answer_id is not null);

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

commit;
