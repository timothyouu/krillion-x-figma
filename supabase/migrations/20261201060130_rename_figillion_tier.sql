begin;

-- Defer the original foreign keys while the canonical key and both references change together.
alter table private.accepted_answers
  alter constraint accepted_answers_tier_fkey deferrable initially immediate;
alter table private.player_rounds
  alter constraint player_rounds_tier_fkey deferrable initially immediate;
set constraints private.accepted_answers_tier_fkey, private.player_rounds_tier_fkey deferred;

update public.tiers set key = 'figillion', label = 'Figillion' where key = 'figlion';
update private.accepted_answers set tier = 'figillion' where tier = 'figlion';
update private.player_rounds set tier = 'figillion' where tier = 'figlion';
update public.import_answers
set tier = 'figillion'
where private.tier_key(tier) = 'figlion';

set constraints private.accepted_answers_tier_fkey, private.player_rounds_tier_fkey immediate;
alter table private.accepted_answers alter constraint accepted_answers_tier_fkey not deferrable;
alter table private.player_rounds alter constraint player_rounds_tier_fkey not deferrable;

-- Keep existing contributor CSVs importable during the rollover.
create or replace function private.tier_key(p text)
returns text
language sql immutable
set search_path = ''
as $$
  select case normalized when 'figlion' then 'figillion' else normalized end
  from (select regexp_replace(btrim(lower(coalesce(p, ''))), '[\s-]+', '_', 'g') as normalized) as tier
$$;

-- Keep the existing import logic and permissions. Only its top-tier check and message change.
do $$
declare
  definition text := pg_get_functiondef('private.publish_import(text,boolean)'::regprocedure);
begin
  if position('figlion' in definition) = 0 then
    raise exception 'Unexpected publish_import definition during Figillion tier migration';
  end if;
  execute replace(definition, 'figlion', 'figillion');
end;
$$;

commit;
