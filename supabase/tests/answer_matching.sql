-- Run on a disposable database after applying the migrations. All fixtures roll back.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id) values ('00000000-0000-4000-8000-000000000091');
insert into public.games (slug, title, opens_at, closes_at, round_count)
values ('answer-matching-test', 'Answer matching regression', now() - interval '1 day', 'infinity', 5);

insert into private.prompts (game_id, round, text)
select id, round, 'Test prompt ' || round
from public.games cross join generate_series(1, 5) as round
where slug = 'answer-matching-test';

insert into private.accepted_answers (prompt_id, answer, aliases, tier)
select p.id, fixture.answer, fixture.aliases, fixture.tier
from private.prompts p
join public.games g on g.id = p.game_id
join (values
  (1, 'Figma Maple Tee (Limited Edition)', array[]::text[], 'rare'),
  (1, 'T-shirt', array['shirt'], 'common'),
  (1, 'River Current shorts', array[]::text[], 'uncommon'),
  (1, 'Figma Wave Tee (Classic)', array[]::text[], 'rare'),
  (1, 'Wave Tee (Season 2)', array[]::text[], 'deep_cut'),
  (2, 'Duplicate', array['ctrl d', 'cmd d', 'dupl'], 'common'),
  (2, 'Fit view', array['shift 1'], 'rare'),
  (3, 'Étoile Institute', array['esti'], 'uncommon'),
  (4, 'Collaboration tools', array[]::text[], 'deep_cut'),
  (5, 'Poster workshop (North Campus)', array[]::text[], 'common'),
  (5, 'Poster workshop (South Campus)', array[]::text[], 'figillion')
) as fixture(round, answer, aliases, tier) on p.round = fixture.round
where g.slug = 'answer-matching-test';

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000091', true);
do $$ begin
  assert private.normalize_answer('⌘+') = 'cmd plus';
  assert private.normalize_answer('+') = 'plus';
  assert private.normalize_answer('?plus / key!') = 'plus';
  assert private.normalize_answer('pluskey') = 'plus';
  assert private.normalize_answer('Ctrl+−') = 'ctrl minus';
  assert private.normalize_answer('⌘+]') = 'cmd right bracket';
  assert private.normalize_answer('Ctrl+[') = 'ctrl left bracket';
  assert private.normalize_answer('Shift+⌘+<') = 'shift cmd less than';
  assert private.normalize_answer('Shift+''') = 'shift apostrophe';
  assert private.normalize_answer('Alt+/') = 'opt slash';
  assert private.normalize_answer('/') = 'slash key';
  assert private.normalize_answer('⌃C') = 'ctrl c on mac';
  assert private.normalize_answer('Ctrl+C') = 'ctrl c';
  assert private.normalize_answer('Ctrl+=') = 'ctrl';
end $$;

set local role authenticated;

do $$
declare
  game constant text := 'answer-matching-test';
  result jsonb;
begin
  perform public.join_game(game, 'Matching Test', 'figgy');

  perform public.start_prompt(game, 1);
  assert public.submit_answer(game, 1, 'maple') ->> 'reason' = 'no_echo', 'Partial name rejected';
  assert public.submit_answer(game, 1, 'River Current shirt') ->> 'reason' = 'no_echo', 'Long names cannot overwrite an explicit apparel type';
  assert public.submit_answer_with_preview(game, 1, 'Wave shirt', null) ->> 'reason' = 'no_echo', 'Equally close unbranded answers stay ambiguous';
  assert public.submit_answer_with_preview(game, 1, 'Figma Wave shirt', null) ->> 'suggestion' = 'Figma Wave Tee (Classic)', 'Explicit brand resolves a spelling tie';
  assert public.submit_answer(game, 1, 'maple shorts') ->> 'reason' = 'no_echo', 'Different product type rejected';
  result := public.submit_answer(game, 1, 'the maple shrit');
  assert result ->> 'answer' = 'Figma Maple Tee (Limited Edition)', 'Short name with a typo maps to the product';
  assert result ->> 'points' = '60', 'Product keeps its configured score';

  perform public.start_prompt(game, 2);
  assert public.submit_answer(game, 2, 'ctrl q') ->> 'reason' = 'no_echo', 'Wrong shortcut key rejected';
  assert public.submit_answer(game, 2, 'shift 9') ->> 'reason' = 'no_echo', 'Wrong shortcut number rejected';
  assert public.submit_answer(game, 2, 'D.U.P.L.') ->> 'answer' = 'Duplicate', 'Acronym punctuation is optional';

  perform public.start_prompt(game, 3);
  assert public.submit_answer(game, 3, 'estiq') ->> 'reason' = 'no_echo', 'Short acronym requires exact spelling';
  assert public.submit_answer(game, 3, 'etoile institute') ->> 'answer' = 'Étoile Institute', 'Accent optional';

  perform public.start_prompt(game, 4);
  assert public.submit_answer(game, 4, 'colaboraton tools') ->> 'answer' = 'Collaboration tools', 'Two edits in a long name';

  perform public.start_prompt(game, 5);
  assert public.submit_answer(game, 5, 'poster workshop') ->> 'reason' = 'no_echo', 'Ambiguous short name rejected';
  result := public.submit_answer(game, 5, 'Poster workshop (North Campus)');
  assert result ->> 'answer' = 'Poster workshop (North Campus)', 'Exact answer wins';
  assert result ->> 'points' = '10', 'Exact answer keeps the lower score';
end;
$$;

rollback;
select 'ANSWER MATCHING CHECKS PASSED' as result;
