-- Resets the three browser-test users (…@e2e.sal.test) to "just signed up".
-- Touches nothing else: only households whose every member is an e2e user.
create or replace function tests.e2e_reset() returns int language plpgsql security definer set search_path = public as $$
declare ids uuid[]; n int;
begin
  select array_agg(id) into ids from auth.users where email like '%@e2e.sal.test';
  with h as (
    delete from public.households x
     where exists (select 1 from public.members m where m.household_id = x.id and m.user_id = any(ids))
       and not exists (select 1 from public.members m where m.household_id = x.id and not (m.user_id = any(ids)))
    returning 1)
  select count(*) into n from h;
  delete from public.invite_attempts where user_id = any(ids);
  update public.profiles p set avatar = 'fox', display_name = u.raw_user_meta_data->>'full_name'
    from auth.users u where u.id = p.id and p.id = any(ids);
  return n;
end $$;
revoke all on function tests.e2e_reset() from public, anon, authenticated;
