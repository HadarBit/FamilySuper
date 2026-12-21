-- Lets a signed-in person see who invited them before joining.
-- Unknown, expired or revoked tokens return null and count toward the same
-- 10-per-hour limit as accept_invite, so tokens cannot be guessed here either.
create or replace function public.invite_preview(p_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid := public.require_user(); inv public.invites; recent int; out jsonb;
begin
  select count(*) into recent from public.invite_attempts
   where user_id = uid and not ok and at > now() - interval '1 hour';
  if recent >= 10 then raise exception 'rate_limited' using errcode = '54000'; end if;

  select * into inv from public.invites
   where token_hash = digest(coalesce(p_token, ''), 'sha256')
     and revoked_at is null and expires_at > now();
  if not found then
    insert into public.invite_attempts (user_id, ok) values (uid, false);
    return null;
  end if;

  select jsonb_build_object(
    'household_id', h.id,
    'name', h.name,
    'inviter', (select display_name from public.profiles where id = inv.created_by),
    'expires_at', inv.expires_at,
    'member_count', (select count(*) from public.members where household_id = h.id),
    'avatars', coalesce((select jsonb_agg(p.avatar order by m.joined_at)
                           from public.members m join public.profiles p on p.id = m.user_id
                          where m.household_id = h.id), '[]'::jsonb),
    'already_member', exists (select 1 from public.members where household_id = h.id and user_id = uid))
  into out from public.households h where h.id = inv.household_id;
  return out;
end $$;
revoke execute on function public.invite_preview(text) from public, anon;
grant execute on function public.invite_preview(text) to authenticated;
