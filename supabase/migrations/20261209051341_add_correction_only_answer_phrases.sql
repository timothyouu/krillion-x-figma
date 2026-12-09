begin;

-- Player phrasing used after Enter. The inline completion RPC does not read it.
alter table private.accepted_answers
  add column if not exists correction_aliases text[] not null default '{}';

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
    select id from corrections where score = (select min(score) from corrections)
  )
  -- Multiple aliases of one answer are harmless. A tie between answers is a miss.
  select (array_agg(id))[1] from best having count(*) = 1
$$;

commit;
