begin;

create or replace function private.normalize_answer(p text)
returns text
language sql immutable
set search_path = ''
as $$
  with raw as (
    select btrim(lower(coalesce(p, ''))) as value
  ), modifiers as (
    select value as original,
      btrim(regexp_replace(
        regexp_replace(
          regexp_replace(
            regexp_replace(value, '⌘|\mcommand\M', ' cmd ', 'g'),
          '⌃|\mcontrol\M', ' ctrl ', 'g'),
        '⌥|\moption\M|\malt\M', ' opt ', 'g'),
      '⇧', ' shift ', 'g')) as chord
    from raw
  ), expanded as (
    select case
      -- The Mac glyph disambiguates this from the neutral Ctrl+C alias.
      when original ~ '^⌃[\s+]*(control[\s+]*)?c$' then 'ctrl c on mac'
      when chord = '+' then 'plus'
      when chord in ('-', '−') then 'minus key'
      when chord = '/' then 'slash key'
      -- A glyph in the final key position carries meaning. The usual punctuation
      -- handling below still applies to prose and the separators between keys.
      when chord ~ '^((cmd|ctrl|opt|shift)[\s+]+)+([+−-]|\[|\]|[<>/''’])$' then
        left(chord, -1) || ' ' || case right(chord, 1)
          when '+' then 'plus'
          when '-' then 'minus'
          when '−' then 'minus'
          when '[' then 'left bracket'
          when ']' then 'right bracket'
          when '<' then 'less than'
          when '>' then 'greater than'
          when '/' then 'slash'
          else 'apostrophe'
        end
      else chord
    end as value
    from modifiers
  )
  select case when value in ('plus key', 'pluskey') then 'plus' else value end
  from (select btrim(regexp_replace(value, '[^a-z0-9]+', ' ', 'g')) as value from expanded) as normalized
$$;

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

  -- A known clothing type identifies a different item, even when the name is long.
  if (p_input ~ ' shirt$' and p_key ~ ' shorts$') or (p_input ~ ' shorts$' and p_key ~ ' shirt$') then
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
    select a.id, min(
      2 * private.answer_correction_score(input.key, private.answer_match_key(spelling.value))
      + case when p_normalized ~ '^(a |an |the )?figma '
               and private.normalize_answer(spelling.value) !~ '^(a |an |the )?figma '
             then 1 else 0 end
    ) as score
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

commit;
