-- Keep the original product name playable while shortening the displayed answer.
update private.accepted_answers as answer
set answer = 'Keycap Keychain',
    aliases = case
      when 'FoF Keycap Keychain' = any(answer.aliases) then answer.aliases
      else array_append(answer.aliases, 'FoF Keycap Keychain')
    end
from private.prompts as prompt
join public.games as game on game.id = prompt.game_id
where answer.prompt_id = prompt.id
  and game.slug = 'midyear-2026'
  and prompt.round = 3
  and answer.answer = 'FoF Keycap Keychain';
