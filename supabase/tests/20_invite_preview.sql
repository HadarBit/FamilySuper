-- INV-11: preview shows the family to the invitee, and nothing without a valid token.
create or replace function tests.test_inv_11_preview_valid() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); tok text; r jsonb;
begin
  perform tests.login(tests.id(f,'a_admin')); tok := public.create_invite(tests.id(f,'ha')); perform tests.logout();
  perform tests.login(tests.id(f,'s'));
  r := public.invite_preview(tok);
  perform tests.eq(r->>'name', 'בית A', 'family name');
  perform tests.eq((r->>'member_count')::int, 3, 'member count');
  perform tests.eq(jsonb_array_length(r->'avatars'), 3, 'avatars');
  perform tests.eq((r->>'already_member')::boolean, false, 'not yet a member');
  perform tests.ok(not public.is_member(tests.id(f,'ha')), 'preview does not join');
  perform tests.logout();
end $$;

create or replace function tests.test_inv_12_preview_rejects_bad_tokens() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); tok text; inv uuid;
begin
  perform tests.login(tests.id(f,'a_admin')); tok := public.create_invite(tests.id(f,'ha'));
  select id into inv from public.invites where household_id = tests.id(f,'ha');
  perform public.revoke_invite(inv); perform tests.logout();
  perform tests.login(tests.id(f,'s'));
  perform tests.eq(public.invite_preview(tok), null::jsonb, 'revoked');
  perform tests.eq(public.invite_preview('forged-token-forged-token-forged'), null::jsonb, 'forged');
  perform tests.eq(public.invite_preview(null), null::jsonb, 'null');
  perform tests.logout();
end $$;

create or replace function tests.test_inv_13_preview_is_rate_limited() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); k int;
begin
  perform tests.login(tests.id(f,'s'));
  for k in 1..10 loop perform public.invite_preview('guess-' || k || '-xxxxxxxxxxxxxxxxxxxx'); end loop;
  perform tests.throws($q$select public.invite_preview('guess-11-xxxxxxxxxxxxxxxxxxxx')$q$, 'rate_limited', '11th guess blocked');
  perform tests.throws($q$select public.accept_invite('guess-12-xxxxxxxxxxxxxxxxxxxx')$q$, 'rate_limited', 'shared limit with accept');
  perform tests.logout();
end $$;

create or replace function tests.test_inv_14_preview_needs_login() returns void language plpgsql as $$
begin
  perform tests.login_anon();
  perform tests.throws($q$select public.invite_preview('x')$q$, 'permission denied', 'anon blocked');
  perform tests.logout();
end $$;
