-- M-043: reordering must swap with the NEAREST neighbour, not position+/-1, so a gap left by a removed section never blocks a move.
set lock_timeout = '10s';
set statement_timeout = '60s';

create or replace function public.move_arrangement_section(p_section uuid, p_delta integer) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.arrangement_sections; n public.arrangement_sections;
begin
  if p_delta not in (-1, 1) then raise exception 'invalid' using errcode = '22023'; end if;
  select * into s from public.arrangement_sections where id = p_section for update;
  if not found or not private.has_perm(s.organisation_id, 'music.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_delta = 1 then
    select * into n from public.arrangement_sections where arrangement_id = s.arrangement_id and position > s.position order by position asc  limit 1 for update;
  else
    select * into n from public.arrangement_sections where arrangement_id = s.arrangement_id and position < s.position order by position desc limit 1 for update;
  end if;
  if not found then return; end if;
  update public.arrangement_sections set position = case when id = s.id then n.position else s.position end where id in (s.id, n.id);
end $$;
