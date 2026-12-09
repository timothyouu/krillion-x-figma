-- The preview RPC runs under the same player and deadline checks as the original submission API.
\set ON_ERROR_STOP on
begin;

insert into auth.users(id) values ('00000000-0000-4000-8000-000000000093');
insert into public.games (slug, title, opens_at, closes_at, round_count)
values ('correction-preview-test', 'Correction preview regression', now() - interval '1 day', 'infinity', 3);

insert into private.prompts (game_id, round, text)
select id, round, 'Test prompt ' || round
from public.games cross join generate_series(1, 3) as round
where slug = 'correction-preview-test';

insert into private.accepted_answers (prompt_id, answer, aliases, tier)
select p.id, f.answer, f.aliases, f.tier
from private.prompts p
join public.games g on g.id = p.game_id
join (values
  (1, 'Figma Maple Tee (Limited Edition)', array[]::text[], 'rare'),
  (1, 'T-shirt', array['shirt'], 'common'),
  (2, 'Duplicate', array['ctrl d'], 'common'),
  (3, 'Collaboration tools', array[]::text[], 'deep_cut')
) as f(round, answer, aliases, tier) on p.round = f.round
where g.slug = 'correction-preview-test';

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000093', true);

set local role authenticated;
do $$
declare
  game constant text := 'correction-preview-test';
  canonical constant text := 'Figma Maple Tee (Limited Edition)';
  outcome jsonb;
  preview jsonb;
begin
  assert not has_function_privilege('anon', 'public.submit_answer_with_preview(text,int,text,text)', 'execute');
  perform public.join_game(game, 'Preview test', 'figgy');
  perform public.start_prompt(game, 1);

  outcome := public.submit_answer_with_preview(game, 1, 'the maple shirt', canonical);
  assert outcome ->> 'reason' = 'no_echo', 'Confirmation requires a previously suggested match';

  preview := public.submit_answer_with_preview(game, 1, 'the maple shirt', null);
  assert preview ->> 'reason' = 'correction' and preview ->> 'suggestion' = canonical;
  assert preview ->> 'input' = 'the maple shirt';
  assert not (preview ?| array['points', 'tier', 'player']), 'No score or tier in preview';
  assert public.get_my_progress(game) -> 'player' ->> 'score' = '0', 'No score before confirmation';
  assert public.get_my_progress(game) -> 'active_round' ->> 'deadline' = preview ->> 'deadline';
  outcome := public.submit_answer_with_preview(game, 1, 'the maple shirt', null);
  assert (outcome - 'server_now') = (preview - 'server_now'),
    'Retrying the current preview returns the same suggestion without spending another guess';

  outcome := public.submit_answer_with_preview(game, 1, 'shirt', canonical);
  assert outcome ->> 'reason' = 'no_echo', 'Confirmation must match the original input';

  outcome := public.submit_answer_with_preview(game, 1, 'unknown item', null);
  assert outcome ->> 'reason' = 'no_echo';
  outcome := public.submit_answer_with_preview(game, 1, 'the maple shirt', canonical);
  assert outcome ->> 'reason' = 'no_echo', 'An intervening submission invalidates a suggestion';

  for n in 1..27 loop
    perform public.submit_answer_with_preview(game, 1, 'unknown item', null);
  end loop;
  preview := public.submit_answer_with_preview(game, 1, 'the maple shirt', null);
  assert preview ->> 'reason' = 'correction', 'The last guess may produce a correction';
  outcome := public.submit_answer_with_preview(game, 1, 'the maple shirt', null);
  assert (outcome - 'server_now') = (preview - 'server_now'), 'The last preview can still be replayed';

  begin
    perform public.submit_answer_with_preview(game, 1, 'The maple shirt', null);
    raise exception 'Expected too_many_attempts for a distinct raw answer';
  exception when others then
    if sqlerrm <> 'too_many_attempts' then raise; end if;
  end;
  outcome := public.submit_answer_with_preview(game, 1, 'the maple shirt', canonical);
  assert outcome ->> 'answer' = canonical and outcome ->> 'points' = '60';
  assert outcome ->> 'your_input' = 'the maple shirt', 'The reveal keeps the original text';

  perform public.start_prompt(game, 2);
  outcome := public.submit_answer_with_preview(game, 2, 'Ctrl+D', null);
  assert outcome ->> 'answer' = 'Duplicate' and outcome ->> 'points' = '10', 'Exact shortcut aliases score directly';

  perform public.start_prompt(game, 3);
  preview := public.submit_answer_with_preview(game, 3, 'colaboraton tools', null);
  assert preview ->> 'suggestion' = 'Collaboration tools';
end;
$$;

reset role;
update private.player_rounds set deadline = clock_timestamp() - interval '1 second'
where player_id = (select id from private.players where display_name = 'Preview test') and round = 3;

set local role authenticated;
do $$
declare
  confirmation text;
begin
  assert public.complete_answer('correction-preview-test', 3, 'collaboration too') is null,
    'An expired round does not offer completion';
  foreach confirmation in array array[null, 'Collaboration tools'] loop
    begin
      perform public.submit_answer_with_preview('correction-preview-test', 3, 'colaboraton tools', confirmation);
      raise exception 'Expected time_up when replaying or confirming a preview';
    exception when others then
      if sqlerrm <> 'time_up' then raise; end if;
    end;
  end loop;
end;
$$;

rollback;
select 'CORRECTION PREVIEW CHECKS PASSED' as result;
