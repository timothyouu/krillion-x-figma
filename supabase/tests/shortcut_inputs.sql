-- Run after applying all migrations. All fixtures roll back.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id) values ('00000000-0000-4000-8000-000000000094');
insert into public.games (slug, title, opens_at, closes_at, round_count)
values ('shortcut-input-test', 'Shortcut input regression', now() - interval '1 day', 'infinity', 4);

insert into private.prompts (game_id, round, text)
select id, round, 'Test shortcut prompt ' || round
from public.games cross join generate_series(1, 4) as round
where slug = 'shortcut-input-test';

insert into private.accepted_answers (prompt_id, answer, aliases, tier)
select p.id, fixture.answer, fixture.aliases, fixture.tier
from private.prompts p
join public.games g on g.id = p.game_id
join (values
  (1, 'Open search', array['cmd k', 'ctrl k'], 'uncommon'),
  (2, 'Format text', array['opt cmd b'], 'rare'),
  (3, 'Copy', array['cmd c', 'ctrl c'], 'common'),
  (3, 'Sample color', array['ctrl c on mac'], 'uncommon'),
  (4, 'Action A', array['cmd shift z'], 'rare'),
  (4, 'Action B', array['shift cmd z'], 'common')
) as fixture(round, answer, aliases, tier) on p.round = fixture.round
where g.slug = 'shortcut-input-test';

update private.accepted_answers a
set correction_aliases = array['text formatting shortcut']
from private.prompts p join public.games g on g.id = p.game_id
where a.prompt_id=p.id and a.answer='Format text' and g.slug='shortcut-input-test';

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000094', true);
set local role authenticated;

do $$
declare
  game constant text := 'shortcut-input-test';
  outcome jsonb;
begin
  perform public.join_game(game, 'Shortcut test', 'figgy');

  perform public.start_prompt(game, 1);
  assert public.complete_answer(game, 1, 'open se') is null, 'Autocomplete still waits for half the second word';
  assert public.complete_answer(game, 1, 'open sea') = 'open search', 'Autocomplete still works for a shortcut action name';
  assert public.submit_answer_with_preview(game, 1, 'cmd q', null) ->> 'reason' = 'no_echo';
  outcome := public.submit_answer_with_preview(game, 1, 'cmd k', null);
  assert outcome ->> 'accepted' = 'true' and outcome ->> 'shortcut' = 'true';
  assert outcome ->> 'answer' = 'Open search' and outcome ->> 'your_input' = 'cmd k';
  assert outcome ->> 'points' = '30';

  perform public.start_prompt(game, 2);
  assert public.complete_answer(game, 2, 'text forma') is null, 'Correction-only phrases remain hidden as you type';
  outcome := public.submit_answer_with_preview(game, 2, 'text formatting shortcut', null);
  assert outcome ->> 'reason' = 'correction' and outcome ->> 'suggestion' = 'Format text',
    'Configured wording still requires confirmation';
  assert public.submit_answer_with_preview(game, 2, 'control b', null) ->> 'reason' = 'no_echo',
    'A missing modifier cannot score';
  outcome := public.submit_answer_with_preview(game, 2, 'ControlAltB', null);
  assert outcome ->> 'shortcut' = 'true' and outcome ->> 'answer' = 'Format text',
    'An alternate platform modifier with the same chord scores immediately';

  perform public.start_prompt(game, 3);
  outcome := public.submit_answer_with_preview(game, 3, '⌃C', null);
  assert outcome ->> 'shortcut' = 'true' and outcome ->> 'answer' = 'Sample color',
    'An explicit Mac Control chord keeps its separate binding';

  perform public.start_prompt(game, 4);
  assert public.submit_answer_with_preview(game, 4, 'ctrlshiftz', null) ->> 'reason' = 'no_echo',
    'Ambiguous substitutions stay unresolved';
  outcome := public.submit_answer_with_preview(game, 4, 'Shift command z', null);
  assert outcome ->> 'shortcut' = 'true' and outcome ->> 'answer' = 'Action B',
    'The exact normalized chord takes precedence';
  assert public.get_results(game) -> 'rounds' -> 0 ->> 'shortcut' = 'true',
    'The pan log keeps shortcut metadata';
end;
$$;

rollback;
select 'SHORTCUT INPUT CHECKS PASSED' as result;
