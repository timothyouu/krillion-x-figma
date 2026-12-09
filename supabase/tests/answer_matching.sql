-- Run on a disposable database after applying the migrations. All fixtures roll back.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id) values ('00000000-0000-4000-8000-000000000091');
insert into public.games (slug, title, opens_at, closes_at, round_count)
values ('answer-matching-test', 'Answer matching regression', now() - interval '1 day', 'infinity', 6);

insert into private.prompts (game_id, round, text, theme)
select id, round, 'Test prompt ' || round,
  case round when 4 then 'Workspace controls' when 5 then 'Campus events' else '' end
from public.games cross join generate_series(1, 6) as round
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
  (2, 'Zoom to selection', array['shift 2'], 'rare'),
  (3, 'Étoile Institute', array['esti'], 'uncommon'),
  (4, 'Collaboration tools', array[]::text[], 'deep_cut'),
  (4, 'Components', array[]::text[], 'common'),
  (4, 'Scale', array[]::text[], 'common'),
  (4, 'Shapes (the general shape menu)', array['shape tool'], 'common'),
  (4, 'Motion (mode toggle)', array[]::text[], 'common'),
  (4, 'Marker (FigJam)', array[]::text[], 'common'),
  (4, 'Stroke style (Draw secondary toolbar)', array[]::text[], 'common'),
  (4, 'Downward-pointing triangle', array[]::text[], 'common'),
  (5, 'Poster workshop (North Campus)', array[]::text[], 'common'),
  (5, 'Poster workshop (South Campus)', array[]::text[], 'figillion'),
  (5, 'Harbor Design Night (North Campus)', array[]::text[], 'common'),
  (5, 'Tech Club Speaker Night (North Campus)', array[]::text[], 'common'),
  (5, 'Slate Maple', array[]::text[], 'common'),
  (5, 'Slate Mapathon', array[]::text[], 'common'),
  (6, 'Keycap Keychain', array['FoF Keycap Keychain', 'Keycap', 'Keycaps'], 'rare')
) as fixture(round, answer, aliases, tier) on p.round = fixture.round
where g.slug = 'answer-matching-test';

update private.accepted_answers a
set suggestion_aliases = fixture.phrases
from private.prompts p
join public.games g on g.id = p.game_id
cross join (values
  ('Figma Maple Tee (Limited Edition)', array['limited maple drop', 'maple special']),
  ('River Current shorts', array['maple special']),
  ('Fit view', array['dupl']),
  ('Collaboration tools', array['work together controls'])
) as fixture(answer, phrases)
where a.prompt_id = p.id and a.answer = fixture.answer and g.slug = 'answer-matching-test';

update private.accepted_answers a
set correction_aliases = array['coauthor with peers']
from private.prompts p join public.games g on g.id = p.game_id
where a.prompt_id = p.id and a.answer = 'Collaboration tools' and g.slug = 'answer-matching-test';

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
  assert not has_function_privilege('anon', 'public.complete_answer(text,int,text)', 'execute');
  perform public.join_game(game, 'Matching Test', 'figgy');
  assert public.complete_answer(game, 6, 'keycap keyc') is null, 'Unstarted rounds reveal nothing';

  perform public.start_prompt(game, 1);
  assert public.submit_answer(game, 1, 'limited maple drop') ->> 'reason' = 'no_echo', 'Editorial phrases use the confirmation flow';
  result := public.submit_answer_with_preview(game, 1, 'limited maple drop', null);
  assert result ->> 'suggestion' = 'Figma Maple Tee (Limited Edition)' and not (result ?| array['tier', 'points']), 'An answer-specific phrase suggests without awarding points';
  assert public.submit_answer_with_preview(game, 1, 'limited maple dr', null) ->> 'reason' = 'no_echo', 'Editorial phrases do not expose their own fragments';
  assert public.submit_answer_with_preview(game, 1, 'maple special', null) ->> 'reason' = 'no_echo', 'Conflicting editorial phrases do not reveal either answer';
  assert public.submit_answer(game, 1, 'maple') ->> 'reason' = 'no_echo', 'Partial name rejected';
  result := public.submit_answer_with_preview(game, 1, 'maple', null);
  assert result ->> 'reason' = 'correction' and result ->> 'suggestion' = 'Figma Maple Tee (Limited Edition)', 'A distinctive word suggests the full answer after submission';
  assert not (result ?| array['points', 'tier']), 'A partial suggestion needs confirmation before scoring';
  assert public.submit_answer_with_preview(game, 1, 'river shor', null) ->> 'suggestion' = 'River Current shorts', 'Abbreviations can omit words in between';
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
  assert public.submit_answer_with_preview(game, 2, 'dulp', null) ->> 'suggestion' = 'Duplicate', 'A four-letter alias can recover a transposition';
  assert public.submit_answer_with_preview(game, 2, 'zoom selecton', null) ->> 'suggestion' = 'Zoom to selection', 'One typo in a named action can omit a connector word';
  assert public.submit_answer_with_preview(game, 2, 'D.U.P.L.', null) ->> 'suggestion' = 'Duplicate', 'Acronym punctuation is optional';
  assert public.submit_answer_with_preview(game, 2, 'dupl', null) ->> 'answer' = 'Duplicate', 'An official exact alias scores directly';

  perform public.start_prompt(game, 3);
  assert public.submit_answer(game, 3, 'estiq') ->> 'reason' = 'no_echo', 'Short acronym requires exact spelling';
  assert public.submit_answer(game, 3, 'etoile institute') ->> 'answer' = 'Étoile Institute', 'Accent optional';

  perform public.start_prompt(game, 4);
  assert public.complete_answer(game, 4, 'compo') = 'components', 'One-word answers require about half of the word';
  assert public.complete_answer(game, 4, 'comp') is null, 'A shorter one-word prefix gives no suggestion';
  assert public.complete_answer(game, 4, 'collaboration to') is null, 'An odd second-word length rounds up';
  assert public.complete_answer(game, 4, 'collaboration too') = 'collaboration tools', 'Half of the second word is enough';
  assert public.complete_answer(game, 4, 'work toge') = 'work together controls', 'Configured answer phrases are eligible';
  assert public.complete_answer(game, 4, 'coauthor wi') is null, 'Correction-only wording does not create autocomplete';
  result := public.submit_answer_with_preview(game, 4, 'coauthor with peers', null);
  assert result ->> 'suggestion' = 'Collaboration tools' and not (result ?| array['points', 'tier']),
    'Correction-only wording suggests the intended answer after submission';
  assert public.submit_answer_with_preview(game, 4, 'compnants', null) ->> 'suggestion' = 'Components', 'Two typos in a medium-length answer';
  assert public.submit_answer_with_preview(game, 4, 'compon', null) ->> 'suggestion' = 'Components', 'A substantial fragment can prompt a unique suggestion';
  assert public.submit_answer_with_preview(game, 4, 'comp', null) ->> 'reason' = 'no_echo', 'A blind four-letter fragment does not reveal a long answer';
  assert public.submit_answer_with_preview(game, 4, 'com', null) ->> 'reason' = 'no_echo', 'A three-letter fragment stays a miss';
  assert public.submit_answer_with_preview(game, 4, 'scale tool', null) ->> 'suggestion' = 'Scale', 'Tool wording keeps the intended control';
  assert public.submit_answer_with_preview(game, 4, 'shapes menu', null) ->> 'suggestion' = 'Shapes (the general shape menu)', 'A complete menu label is meaningful';
  assert public.submit_answer_with_preview(game, 4, 'motion toggle', null) ->> 'suggestion' = 'Motion (mode toggle)', 'A named mode toggle is meaningful';
  assert public.submit_answer_with_preview(game, 4, 'mode toggle', null) ->> 'reason' = 'no_echo', 'A toggle without its name needs more detail';
  assert public.submit_answer_with_preview(game, 4, 'figjam marker tool', null) ->> 'suggestion' = 'Marker (FigJam)', 'Explicit product applies even when the player reorders the label';
  assert public.submit_answer_with_preview(game, 4, 'draw toolbar', null) ->> 'reason' = 'no_echo', 'A surface and generic toolbar label do not reveal a control';
  assert public.submit_answer_with_preview(game, 4, 'pointing triangle', null) ->> 'reason' = 'no_echo', 'An unspecified direction does not reveal a direction-specific shape';
  result := public.submit_answer_with_preview(game, 4, 'collab too', null);
  assert result ->> 'suggestion' = 'Collaboration tools', 'Multiple abbreviated words can suggest the full answer';
  result := public.submit_answer_with_preview(game, 4, 'work together controls', null);
  assert result ->> 'suggestion' = 'Collaboration tools' and not (result ?| array['points', 'tier']);
  result := public.submit_answer_with_preview(game, 4, 'work together controls', 'Collaboration tools');
  assert result ->> 'answer' = 'Collaboration tools' and result ->> 'points' = '85', 'Confirming an editorial suggestion scores the full answer';

  perform public.start_prompt(game, 5);
  assert public.complete_answer(game, 5, 'slate map') is null, 'A second answer below its cutoff still makes the prefix ambiguous';
  assert public.complete_answer(game, 5, 'poster work') is null, 'Shared prefixes never reveal a candidate';
  assert public.submit_answer(game, 5, 'poster workshop') ->> 'reason' = 'no_echo', 'Ambiguous short name rejected';
  assert public.submit_answer_with_preview(game, 5, 'poster wor', null) ->> 'reason' = 'no_echo', 'A fragment shared by two answers stays ambiguous';
  assert public.submit_answer_with_preview(game, 5, 'north harbor design', null) ->> 'suggestion' = 'Harbor Design Night (North Campus)', 'A distinctive title with campus first can suggest the event';
  assert public.submit_answer_with_preview(game, 5, 'speaker night', null) ->> 'reason' = 'no_echo', 'A generic event type needs more identifying detail';
  result := public.submit_answer(game, 5, 'Poster workshop (North Campus)');
  assert result ->> 'answer' = 'Poster workshop (North Campus)', 'Exact answer wins';
  assert result ->> 'points' = '10', 'Exact answer keeps the lower score';

  perform public.start_prompt(game, 6);
  assert public.complete_answer(game, 6, 'keycap') is null, 'An alias cannot reveal the rest of a multiword answer from the first word';
  assert public.complete_answer(game, 6, 'keycap key') is null, 'Three letters of an eight-letter second word are too early';
  assert public.complete_answer(game, 6, 'KEYCAP keyc') = 'KEYCAP keychain', 'The suffix preserves the typed prefix';
  assert public.complete_answer(game, 6, 'keycap keychain') is null, 'A complete term already in the box needs no suffix';
  assert public.submit_answer_with_preview(game, 6, 'keychain', null) ->> 'reason' = 'no_echo', 'A generic merch category does not reveal the item';
  result := public.submit_answer_with_preview(game, 6, 'key cap', null);
  assert result ->> 'reason' = 'correction' and result ->> 'suggestion' = 'Keycap Keychain', 'Spaced keycap spelling gets a suggestion';
  result := public.submit_answer_with_preview(game, 6, 'keycpa', null);
  assert result ->> 'suggestion' = 'Keycap Keychain', 'Keycap typo gets a suggestion';
  result := public.submit_answer_with_preview(game, 6, 'keycaps', null);
  assert result ->> 'answer' = 'Keycap Keychain' and result ->> 'points' = '60', 'Plural alias scores directly and keeps Rare points';
  assert public.complete_answer(game, 6, 'keycap keyc') is null, 'Resolved rounds reveal nothing through completion';
end;
$$;

reset role;
do $$
begin
  assert not exists (select 1 from private.attempts where raw_answer in (
    'keycap keyc', 'KEYCAP keyc', 'collaboration to', 'work toge', 'slate map', 'compo'
  )), 'Asking for completion does not spend a guess';
end;
$$;

rollback;
select 'ANSWER MATCHING CHECKS PASSED' as result;
