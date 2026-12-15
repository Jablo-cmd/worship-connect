-- M-071: what a person says about themselves when they create their account (what they do, voice parts, instruments) fills their profile
-- automatically in every group they join.
--
-- The sign-up form stores its answers in the account's own metadata (auth.users.raw_user_meta_data -> 'signup'): that works with and without
-- e-mail confirmation, because no database session is needed at sign-up. When a membership is created (accepting an invitation, creating or claiming
-- a group) this trigger copies the answers into the membership: `craft` (the line shown beside the name), voice parts and instruments.
-- It can never block someone from joining: every problem with the answers (wrong shape, too long, unknown voice part) is swallowed and the
-- profile is simply left empty for the person to complete once on their profile page.
create or replace function private.apply_signup_answers() returns trigger
language plpgsql security definer set search_path = '' as $$
declare a jsonb; v_craft text; v_voice text[]; v_inst text[]; v_pv text; v_pi text;
begin
  select u.raw_user_meta_data -> 'signup' into a from auth.users u where u.id = new.user_id;
  if a is null or jsonb_typeof(a) <> 'object' then return new; end if;
  begin
    v_craft := nullif(left(btrim(coalesce(a ->> 'craft', '')), 120), '');
    select coalesce(array_agg(x), '{}') into v_voice from (select distinct jsonb_array_elements_text(case when jsonb_typeof(a -> 'voice_parts') = 'array' then a -> 'voice_parts' else '[]'::jsonb end) x) q;
    select coalesce(array_agg(x), '{}') into v_inst from (select distinct btrim(jsonb_array_elements_text(case when jsonb_typeof(a -> 'instruments') = 'array' then a -> 'instruments' else '[]'::jsonb end)) x) q where x <> '';
    v_pv := nullif(btrim(coalesce(a ->> 'primary_voice', '')), '');
    v_pi := nullif(btrim(coalesce(a ->> 'primary_instrument', '')), '');
    if v_craft is not null then update public.memberships set craft = v_craft where id = new.id and craft is null; end if;
    if coalesce(array_length(v_voice, 1), 0) > 0 or coalesce(array_length(v_inst, 1), 0) > 0 then
      perform private.write_profile(new.organisation_id, new.id, v_voice, case when v_pv = any (v_voice) then v_pv end, v_inst,
                                    case when v_pi is not null and lower(v_pi) = any (select lower(i) from unnest(v_inst) i) then v_pi end);
    end if;
  exception when others then
    null;   -- never stop someone joining because of their answers
  end;
  return new;
end $$;

drop trigger if exists memberships_apply_signup on public.memberships;
create trigger memberships_apply_signup after insert on public.memberships for each row execute function private.apply_signup_answers();
revoke execute on function private.apply_signup_answers() from public, anon, authenticated;
