begin;

create or replace function private.shortcut_key(p_normalized text, p_platform_neutral boolean)
returns text
language plpgsql immutable strict
set search_path = ''
as $$
declare
  chord text[];
  modifiers text;
  has_cmd boolean;
  has_ctrl boolean;
  platform_neutral boolean;
begin
  chord := regexp_match(
    p_normalized,
    '^((?:(?:command|control|option|shift|cmd|ctrl|opt|alt) *)+)([a-z0-9]|f(?:[1-9]|1[0-9]|2[0-4])|apostrophe|backspace|delete|enter|greater than|left bracket|less than|minus|plus|return|right bracket|slash|tab)( on (?:mac|windows))?$'
  );
  if chord is null then return null; end if;

  modifiers := replace(replace(replace(replace(chord[1],
    'command', 'cmd'), 'control', 'ctrl'), 'option', 'opt'), 'alt', 'opt');
  has_cmd := strpos(modifiers, 'cmd') > 0;
  has_ctrl := strpos(modifiers, 'ctrl') > 0;
  platform_neutral := p_platform_neutral and chord[3] is null and has_cmd <> has_ctrl;

  return concat_ws('+',
    case when platform_neutral then 'primary' when has_cmd then 'cmd' end,
    case when has_ctrl and not platform_neutral then 'ctrl' end,
    case when strpos(modifiers, 'opt') > 0 then 'opt' end,
    case when strpos(modifiers, 'shift') > 0 then 'shift' end
  ) || ':' || chord[2] || coalesce(chord[3], '');
end;
$$;

create or replace function private.shortcut_spelling_rank(p_input text, p_spelling text)
returns int
language plpgsql immutable strict
set search_path = ''
as $$
declare
  spelling_key text := private.shortcut_key(p_spelling, false);
  input_key text;
begin
  if spelling_key is null then return null; end if;

  input_key := private.shortcut_key(p_input, false);
  if input_key is null then return null; end if;
  if input_key = spelling_key then return 1; end if;
  if private.shortcut_key(p_input, true) = private.shortcut_key(p_spelling, true) then
    return 2;
  end if;
  return null;
end;
$$;

create or replace function private.match_answer(p_prompt_id uuid, p_input text, p_normalized text, p_suggest_partial boolean)
returns uuid
language sql stable
set search_path = ''
as $$
  with answers as materialized (
    select id, answer, aliases, suggestion_aliases, correction_aliases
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
  ), editorial as materialized (
    select a.id
    from answers a
    where p_suggest_partial and p_normalized <> ''
      and not exists (select 1 from exact)
      and exists (
        select 1 from unnest(a.suggestion_aliases || a.correction_aliases) as spelling(value)
        where private.normalize_answer(spelling.value) = p_normalized
      )
  ), chord_input as materialized (
    select private.shortcut_key(p_normalized, false) is not null as valid
  ), shortcut_matches as materialized (
    -- Confirm the same key and all modifiers before trying the platform equivalent.
    select a.id, min(private.shortcut_spelling_rank(
      p_normalized, private.normalize_answer(spelling.value)
    )) as score
    from answers a
    cross join lateral unnest(array_prepend(a.answer, a.aliases)) as spelling(value)
    cross join chord_input
    where chord_input.valid
      and not exists (select 1 from exact)
      and not exists (select 1 from editorial)
    group by a.id
  ), input as materialized (
    select case when p_suggest_partial then private.answer_suggestion_key(p_input)
                else private.answer_match_key(p_input) end as key,
      lower(prompt.theme) = 'workspace controls' as workspace,
      lower(prompt.theme) = 'campus events' as campus_events,
      lower(prompt.theme) = 'campus leaders' as campus_leaders,
      lower(prompt.theme) = 'shortcuts' as shortcuts
    from private.prompts prompt
    where prompt.id = p_prompt_id
  ), input_terms as materialized (
    select terms.term, terms.position,
      term !~ '^(a|an|and|of|on|the|to|in|for|at|with|by|from|align|apparel|bag|cal|campus|college|config|control|design|event|figjam|figma|font|frame|headwear|institute|keychain|layer|layout|logo|merch|northeast|northwest|opacity|panel|picker|pixel|pointing|properties|school|select|selection|shape|state|stroke|swag|technology|tool|toolbar|university|wordmark|workshop|zoom)s?$'
        and (not input.campus_events or term !~ '^(bingo|cafe|case|competition|flyer|library|night|portfolio|speaker|tabling)s?$')
        and (not input.workspace or term !~ '^(cursor|design|dev|draw|drawing|menu|mode|motion|toggle|toolbar)s?$')
        as distinctive
    from input
    cross join lateral string_to_table(input.key, ' ') with ordinality as terms(term, position)
  ), evidence as materialized (
    select coalesce(bool_or(distinctive), false) as distinctive,
      count(*) as term_count,
      count(distinct term) filter (where distinctive and char_length(term) >= 2) as distinctive_terms
    from input_terms
  ), input_content as materialized (
    select private.answer_content_terms(input.key, input.workspace) as terms,
      char_length(replace(input.key, ' ', '')) as character_count
    from input
  ), partial_pattern as materialized (
    -- Only normalized letters, digits and spaces are used to build the pattern.
    -- Allow abbreviated words and omitted words between the supplied terms.
    select string_agg(
      '\m' || terms.term || case when char_length(terms.term) >= 3
        then format('[a-z0-9]{0,%s}', case when input.campus_leaders and evidence.term_count >= 2
          then greatest(9, least(char_length(terms.term) + 1, 60))
          else least(char_length(terms.term) + 1, 60) end) else '' end || '\M',
      '(?: [a-z0-9]+)* ' order by terms.position
    ) as pattern
    from input
    cross join evidence
    cross join input_terms terms
    where p_suggest_partial
      and evidence.distinctive_terms > 0
      and (not input.campus_events or evidence.distinctive_terms >= 2)
      and (input.key ~ '^[a-z][a-z0-9]{4,}$'
        or (evidence.term_count >= 2 and char_length(replace(input.key, ' ', '')) >= 7))
      and input.key !~ '(^|\s)(cmd|ctrl|opt|shift)(\s|$)'
  ), spellings as materialized (
    select a.id, a.answer, spelling.value, spelling.position > cardinality(a.aliases) + 1 as qualified,
      case when p_suggest_partial then private.answer_suggestion_key(spelling.value)
           else private.answer_match_key(spelling.value) end as key
    from answers a
    -- A trailing parenthetical can qualify an otherwise complete name.
    cross join lateral unnest(array_append(
      array_prepend(a.answer, a.aliases), nullif(regexp_replace(a.answer, '\s+\([^()]+\)$', ''), a.answer)
    )) with ordinality as spelling(value, position)
    where not exists (select 1 from exact)
      and not exists (select 1 from editorial)
      -- A complete but wrong chord must not fall through to a name correction.
      and not (select valid from chord_input)
      and spelling.value is not null
  ), candidates as materialized (
    select spellings.*, case when p_suggest_partial
      then private.answer_content_terms(spellings.key, input.workspace) end as terms,
      p_suggest_partial and (
        (input.shortcuts and input.key ~ '^[a-z]{4,} panel$' and spellings.key = 'open ' || input.key)
        or (input.workspace and (
          (input.key ~ '^[a-z]+ toggle$'
            and spellings.key = replace(input.key, ' toggle', ' mode toggle'))
          or (input.key = 'shapes menu' and spellings.key ~ '^shapes (the general )?shapes? menu$')
        ))
      ) as complete_label
    from spellings
    cross join input
  ), corrections as (
    -- A complete UI label outranks a close spelling of a different control's alias.
    -- Incomplete names rank below full corrections and tie at the same confidence.
    select candidate.id, min(least(
      case when not p_suggest_partial or evidence.distinctive then
        4 * coalesce(private.answer_correction_score(input.key, candidate.key),
          case when p_suggest_partial and private.answer_short_word_typo(input.key, candidate.key) then 2 end)
      + case when p_normalized ~ '^(a |an |the )?figma '
               and private.normalize_answer(candidate.value) !~ '^(a |an |the )?figma '
             then 2 else 0 end
      + case when p_suggest_partial and candidate.qualified then 1 else 0 end
      end,
      case when p_suggest_partial and evidence.distinctive
        and candidate.key !~ '(^|\s)(cmd|ctrl|opt|shift)(\s|$)'
        and input.key !~ '(^|\s)(cmd|ctrl|opt|shift)(\s|$)'
        and regexp_replace(input.key, '[^0-9]', '', 'g')
          = regexp_replace(candidate.key, '[^0-9]', '', 'g')
        then case
          when input.workspace and evidence.term_count > 1
            and cardinality(input_content.terms) > 0
            and cardinality(input_content.terms) = cardinality(candidate.terms)
            and input_content.terms <@ candidate.terms and candidate.terms <@ input_content.terms
            then 6
          when input_content.character_count >= 7
            and cardinality(input_content.terms) >= 2 and input_content.terms <@ candidate.terms
            and (evidence.distinctive_terms >= 2
              or (input.workspace and input_content.terms && array['dev', 'draw', 'figjam', 'motion']))
            then 16
          when candidate.key ~ partial.pattern then 16
          when input.workspace and evidence.term_count > 1
            and cardinality(input_content.terms) = 1 and cardinality(candidate.terms) = 1
            and (private.answer_correction_score(input_content.terms[1], candidate.terms[1]) = 2
              or private.answer_short_word_typo(input_content.terms[1], candidate.terms[1]))
            then 16
          when input.workspace and cardinality(input_content.terms) = cardinality(candidate.terms)
            and private.answer_phrase_typo(array_to_string(input_content.terms, ' '),
              array_to_string(candidate.terms, ' ')) then 17
          when partial.pattern is not null and private.answer_phrase_typo(input.key, candidate.key) then 17
        end
      end,
      case when candidate.complete_label then 9 end
    )) as score
    from candidates candidate
    cross join input
    cross join input_content
    cross join evidence
    cross join partial_pattern partial
    where not p_suggest_partial or candidate.complete_label or (
      evidence.distinctive
      and input.key !~ '^(north|south|east|west)$'
      and (not input.campus_events or evidence.term_count > 1 or char_length(input.key) > 6
        or p_normalized ~ '^(a |an |the )?figma ')
      -- Keep an explicitly supplied short campus code when the rest of the name matches.
      and not (
        (input.campus_leaders or input.campus_events)
        and input.key ~ '^[a-z]{2,4} [a-z0-9]+ ' and candidate.key ~ '^[a-z]{2,4} [a-z0-9]+ '
        and left(input.key, 2) = left(candidate.key, 2)
        and split_part(input.key, ' ', 1) <> split_part(candidate.key, ' ', 1)
        and regexp_replace(input.key, '^[a-z]+ ', '') = regexp_replace(candidate.key, '^[a-z]+ ', '')
      )
      and (
        not input.workspace or (
          (input.key !~ '\mpointing\M' or input.key ~ '\m(down|downward|up|upward|left|right|upside|inverted)\M')
          and not exists (
            select 1 from unnest(input_content.terms) as context(term)
            where term in ('dev', 'draw', 'figjam', 'motion')
              and lower(candidate.answer) !~ ('\m' || term || '\M')
              and candidate.key !~ ('\m' || term || '\M')
          )
        )
      )
    )
    group by candidate.id
  ), best as (
    select id from exact
    union all
    select id from editorial
    union all
    select id from shortcut_matches where score = (select min(score) from shortcut_matches)
    union all
    select id from corrections where score = (select min(score) from corrections)
  )
  -- Multiple aliases of one answer are harmless. A tie between answers is a miss.
  select (array_agg(id))[1] from best having count(*) = 1
$$;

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
  if p_preview or p_confirmed_answer is not null then
    select * into v_attempt from private.attempts
    where player_round_id = pr.id order by id desc limit 1;
  end if;

  -- A repeated request for the latest preview reuses the guess, even at the limit.
  if p_preview and p_confirmed_answer is null and v_attempt.raw_answer = v_raw and not v_attempt.accepted then
    select answer into v_answer from private.accepted_answers
    where id = v_attempt.matched_answer_id and prompt_id = pr.prompt_id;

    if found then
      return jsonb_build_object('accepted', false, 'reason', 'correction', 'input', v_raw,
                                'suggestion', v_answer, 'server_now', clock_timestamp(), 'deadline', pr.deadline);
    end if;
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
    if v_attempt.raw_answer = v_raw and not v_attempt.accepted then
      select id into v_answer_id from private.accepted_answers
      where id = v_attempt.matched_answer_id and prompt_id = pr.prompt_id and answer = p_confirmed_answer;
    end if;
  else
    v_answer_id := private.match_answer(pr.prompt_id, v_raw, v_norm, p_preview);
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
    where a.id = v_answer_id and (
      private.normalize_answer(spelling.value) = v_norm
      or private.shortcut_spelling_rank(v_norm, private.normalize_answer(spelling.value)) is not null
    )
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

create or replace function private.round_json(p_player_round_id uuid)
returns jsonb
language sql stable
set search_path = ''
as $$
  select jsonb_build_object(
    'round', pr.round,
    'resolved', pr.resolved_at is not null,
    'accepted', pr.accepted_answer_id is not null,
    'timed_out', pr.resolved_at is not null and pr.accepted_answer_id is null,
    'answer', a.answer,
    'your_input', pr.final_input,
    'shortcut', private.shortcut_key(private.normalize_answer(pr.final_input), false) is not null and exists (
      select 1
      from unnest(array_prepend(a.answer, a.aliases)) as spelling(value)
      where private.shortcut_spelling_rank(
        private.normalize_answer(pr.final_input), private.normalize_answer(spelling.value)
      ) is not null
    ),
    'tier', pr.tier,
    'tier_label', t.label,
    'tier_description', t.description,
    'points', pr.points,
    'depth_m', pr.points * 10
  )
  from private.player_rounds pr
  left join private.accepted_answers a on a.id = pr.accepted_answer_id
  left join public.tiers t on t.key = pr.tier
  where pr.id = p_player_round_id
$$;

revoke all on function private.shortcut_key(text, boolean),
  private.shortcut_spelling_rank(text, text)
  from public, anon, authenticated;

commit;
