-- Sal: family shopping list. Core schema.
-- Rules: every row belongs to one household; all item writes go through RPCs
-- that enforce permissions; nothing is hard-deleted; every change is logged.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 30),
  avatar text not null default 'fox'
    check (avatar in ('fox','cat','dog','bear','panda','frog','bunny','penguin')),
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(nullif(btrim(new.raw_user_meta_data->>'full_name'), ''),
                                nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
                                'חבר/ה'), 30))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_user();

-- -------------------------------------------------------------- households
create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('admin','member')),
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id)
);
create index members_user_idx on public.members (user_id);

create table public.invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  token_hash bytea not null unique,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  revoked_at timestamptz
);

create table public.invite_attempts (
  id bigserial primary key,
  user_id uuid not null,
  at timestamptz not null default now(),
  ok boolean not null
);
create index invite_attempts_user_idx on public.invite_attempts (user_id, at);

-- ------------------------------------------------------------------- items
create table public.items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  name_norm text generated always as (lower(regexp_replace(btrim(name), '\s+', ' ', 'g'))) stored,
  qty integer not null default 1 check (qty between 1 and 999),
  unit text check (unit is null or char_length(unit) <= 20),
  note text check (note is null or char_length(note) <= 200),
  category text not null default 'other'
    check (category in ('veg','bread','dairy','meat','pantry','frozen','clean','other')),
  urgent boolean not null default false,
  photo_path text check (photo_path is null or char_length(photo_path) <= 200),
  added_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  bought_at timestamptz,
  bought_by uuid references public.profiles(id) on delete set null,
  missing_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid references public.profiles(id) on delete set null,
  archived_at timestamptz,
  client_op_id uuid,
  unique (household_id, client_op_id)
);
create index items_open_idx on public.items (household_id) where deleted_at is null and archived_at is null;
create index items_norm_idx on public.items (household_id, name_norm) where deleted_at is null and archived_at is null and bought_at is null;

-- Append-only log. Each row holds a full snapshot of the item after the change.
create table public.item_events (
  id bigserial primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  item_id uuid references public.items(id) on delete cascade,
  actor uuid references public.profiles(id) on delete set null,
  kind text not null,
  at timestamptz not null default now(),
  snapshot jsonb
);
create index item_events_item_idx on public.item_events (item_id, id);

create table public.shopping_trips (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  shopper uuid references public.profiles(id) on delete set null,
  started_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  ended_at timestamptz
);
create unique index one_open_trip_per_shopper on public.shopping_trips (household_id, shopper) where ended_at is null;

-- ------------------------------------------------------------ guard helpers
create or replace function public.is_member(hid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where household_id = hid and user_id = auth.uid());
$$;

create or replace function public.is_admin(hid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where household_id = hid and user_id = auth.uid() and role = 'admin');
$$;

create or replace function public.shares_household(other uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.members a join public.members b using (household_id)
    where a.user_id = auth.uid() and b.user_id = other);
$$;

create or replace function public.try_uuid(t text)
returns uuid language plpgsql immutable as $$
begin return t::uuid; exception when others then return null; end $$;

create or replace function public.require_user()
returns uuid language plpgsql stable as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  return auth.uid();
end $$;

-- Lock an item and check the caller belongs to its household. Same error for
-- "does not exist" and "not yours", so ids of other families leak nothing.
create or replace function public.lock_item(p_item uuid)
returns public.items language plpgsql security definer set search_path = public as $$
declare r public.items;
begin
  select * into r from public.items where id = p_item for update;
  if not found or not public.is_member(r.household_id) then
    raise exception 'item_not_found' using errcode = 'P0002';
  end if;
  return r;
end $$;

create or replace function public.log_item(p_item public.items, p_kind text)
returns void language sql security definer set search_path = public as $$
  insert into public.item_events (household_id, item_id, actor, kind, snapshot)
  values (p_item.household_id, p_item.id, auth.uid(), p_kind, to_jsonb(p_item));
$$;

create or replace function public.touch_item() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.version := old.version + 1;
  return new;
end $$;
create trigger items_touch before update on public.items for each row execute function public.touch_item();

-- --------------------------------------------------------------------- RLS
alter table public.profiles enable row level security;
alter table public.households enable row level security;
alter table public.members enable row level security;
alter table public.invites enable row level security;
alter table public.invite_attempts enable row level security;
alter table public.items enable row level security;
alter table public.item_events enable row level security;
alter table public.shopping_trips enable row level security;

create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_household(id));
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy households_read on public.households for select to authenticated using (public.is_member(id));
create policy members_read on public.members for select to authenticated using (public.is_member(household_id));
create policy invites_read on public.invites for select to authenticated using (public.is_admin(household_id));
create policy items_read on public.items for select to authenticated using (public.is_member(household_id));
create policy events_read on public.item_events for select to authenticated using (public.is_member(household_id));
create policy trips_read on public.shopping_trips for select to authenticated using (public.is_member(household_id));
-- No insert/update/delete policies: writes only through the functions below.

revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate on public.households, public.members, public.invites,
  public.invite_attempts, public.items, public.item_events, public.shopping_trips from authenticated;
revoke all on public.invites, public.invite_attempts from authenticated;
grant select (id, household_id, created_by, created_at, expires_at, revoked_at) on public.invites to authenticated;
revoke insert, update, delete, truncate on public.profiles from authenticated;
grant update (display_name, avatar) on public.profiles to authenticated;

-- ------------------------------------------------------------ households RPC
create or replace function public.create_household(p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := public.require_user(); hid uuid;
begin
  insert into public.households (name, created_by) values (btrim(p_name), uid) returning id into hid;
  insert into public.members (household_id, user_id, role) values (hid, uid, 'admin');
  return hid;
end $$;

create or replace function public.create_invite(p_household uuid)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid := public.require_user(); raw bytea := gen_random_bytes(32); tok text;
begin
  if not public.is_admin(p_household) then raise exception 'not_admin' using errcode = '42501'; end if;
  tok := translate(rtrim(encode(raw, 'base64'), '='), '+/', '-_');
  insert into public.invites (household_id, token_hash, created_by)
  values (p_household, digest(tok, 'sha256'), uid);
  return tok;
end $$;

create or replace function public.revoke_invite(p_invite uuid)
returns void language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  perform public.require_user();
  select household_id into hid from public.invites where id = p_invite;
  if hid is null or not public.is_admin(hid) then raise exception 'not_admin' using errcode = '42501'; end if;
  update public.invites set revoked_at = now() where id = p_invite and revoked_at is null;
end $$;

-- Returns the household id, or null for expired, revoked, unknown or malformed tokens.
create or replace function public.accept_invite(p_token text)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid := public.require_user(); inv public.invites; recent int;
begin
  select count(*) into recent from public.invite_attempts
   where user_id = uid and not ok and at > now() - interval '1 hour';
  if recent >= 10 then raise exception 'rate_limited' using errcode = '54000'; end if;

  select * into inv from public.invites
   where token_hash = digest(coalesce(p_token, ''), 'sha256')
     and revoked_at is null and expires_at > now();
  if not found then
    -- Log and return null (no exception, so the failed attempt stays recorded).
    insert into public.invite_attempts (user_id, ok) values (uid, false);
    return null;
  end if;
  insert into public.invite_attempts (user_id, ok) values (uid, true);
  insert into public.members (household_id, user_id, role) values (inv.household_id, uid, 'member')
  on conflict do nothing;
  return inv.household_id;
end $$;

create or replace function public.admin_count(hid uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.members where household_id = hid and role = 'admin';
$$;

create or replace function public.set_member_role(p_household uuid, p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
declare cur text;
begin
  perform public.require_user();
  if not public.is_admin(p_household) then raise exception 'not_admin' using errcode = '42501'; end if;
  if p_role not in ('admin','member') then raise exception 'bad_role' using errcode = '22023'; end if;
  select role into cur from public.members where household_id = p_household and user_id = p_user for update;
  if cur is null then raise exception 'member_not_found' using errcode = 'P0002'; end if;
  if cur = 'admin' and p_role = 'member' and public.admin_count(p_household) <= 1 then
    raise exception 'last_admin' using errcode = '23514';
  end if;
  update public.members set role = p_role where household_id = p_household and user_id = p_user;
end $$;

create or replace function public.remove_member(p_household uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare cur text;
begin
  perform public.require_user();
  if p_user = auth.uid() then
    if not public.is_member(p_household) then raise exception 'member_not_found' using errcode = 'P0002'; end if;
  elsif not public.is_admin(p_household) then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  select role into cur from public.members where household_id = p_household and user_id = p_user for update;
  if cur is null then raise exception 'member_not_found' using errcode = 'P0002'; end if;
  if cur = 'admin' and public.admin_count(p_household) <= 1
     and exists (select 1 from public.members where household_id = p_household and user_id <> p_user) then
    raise exception 'last_admin' using errcode = '23514';
  end if;
  delete from public.members where household_id = p_household and user_id = p_user;
end $$;

-- ------------------------------------------------------------------ items RPC
-- p_mode: 'auto' returns {status:'exists'} when an open item with the same name
-- is on the list; 'merge' adds the quantity to it; 'separate' adds a new row.
create or replace function public.add_item(
  p_household uuid, p_name text, p_qty int default 1, p_unit text default null,
  p_note text default null, p_category text default 'other', p_urgent boolean default false,
  p_photo_path text default null, p_client_op uuid default null, p_mode text default 'auto')
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.require_user(); r public.items; dup public.items;
begin
  if not public.is_member(p_household) then raise exception 'household_not_found' using errcode = 'P0002'; end if;
  if p_mode not in ('auto','merge','separate') then raise exception 'bad_mode' using errcode = '22023'; end if;
  if p_photo_path is not null and split_part(p_photo_path, '/', 1) <> p_household::text then
    raise exception 'bad_photo_path' using errcode = '22023';
  end if;

  if p_client_op is not null then
    select * into r from public.items where household_id = p_household and client_op_id = p_client_op;
    if found then return jsonb_build_object('status', 'created', 'item', to_jsonb(r)); end if;
  end if;

  if p_mode <> 'separate' then
    select * into dup from public.items
     where household_id = p_household and deleted_at is null and archived_at is null and bought_at is null
       and name_norm = lower(regexp_replace(btrim(p_name), '\s+', ' ', 'g'))
     order by created_at limit 1 for update;
    if found then
      if p_mode = 'auto' then
        return jsonb_build_object('status', 'exists', 'item', to_jsonb(dup));
      end if;
      update public.items set qty = least(999, qty + greatest(coalesce(p_qty, 1), 1)),
             urgent = urgent or coalesce(p_urgent, false)
       where id = dup.id returning * into r;
      perform public.log_item(r, 'merged');
      return jsonb_build_object('status', 'merged', 'item', to_jsonb(r));
    end if;
  end if;

  insert into public.items (household_id, name, qty, unit, note, category, urgent, photo_path, added_by, client_op_id)
  values (p_household, btrim(p_name), coalesce(p_qty, 1), nullif(btrim(p_unit), ''), nullif(btrim(p_note), ''),
          coalesce(p_category, 'other'), coalesce(p_urgent, false), p_photo_path, uid, p_client_op)
  returning * into r;
  perform public.log_item(r, 'added');
  return jsonb_build_object('status', 'created', 'item', to_jsonb(r));
end $$;

-- Only the person who added it, or an admin. Null arguments leave a field as is.
create or replace function public.update_item(
  p_item uuid, p_name text default null, p_qty int default null, p_unit text default null,
  p_note text default null, p_category text default null, p_urgent boolean default null,
  p_photo_path text default null)
returns public.items language plpgsql security definer set search_path = public as $$
declare r public.items := public.lock_item(p_item);
begin
  if r.added_by is distinct from auth.uid() and not public.is_admin(r.household_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if p_photo_path is not null and split_part(p_photo_path, '/', 1) <> r.household_id::text then
    raise exception 'bad_photo_path' using errcode = '22023';
  end if;
  update public.items set
    name = coalesce(btrim(p_name), name), qty = coalesce(p_qty, qty), unit = coalesce(p_unit, unit),
    note = coalesce(p_note, note), category = coalesce(p_category, category),
    urgent = coalesce(p_urgent, urgent), photo_path = coalesce(p_photo_path, photo_path)
  where id = p_item returning * into r;
  perform public.log_item(r, 'edited');
  return r;
end $$;

-- Any member. Returns 'bought', 'already_bought' or 'unbought'.
create or replace function public.set_bought(p_item uuid, p_bought boolean)
returns text language plpgsql security definer set search_path = public as $$
declare r public.items := public.lock_item(p_item);
begin
  if r.deleted_at is not null then raise exception 'item_deleted' using errcode = '22023'; end if;
  if p_bought then
    if r.bought_at is not null then
      perform public.log_item(r, 'buy_ignored_already_bought');
      return 'already_bought';
    end if;
    update public.items set bought_at = now(), bought_by = auth.uid(), missing_at = null
     where id = p_item returning * into r;
    update public.shopping_trips set last_activity_at = now()
     where household_id = r.household_id and shopper = auth.uid() and ended_at is null;
    perform public.log_item(r, 'bought');
    return 'bought';
  else
    update public.items set bought_at = null, bought_by = null where id = p_item returning * into r;
    perform public.log_item(r, 'unbought');
    return 'unbought';
  end if;
end $$;

create or replace function public.set_missing(p_item uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.items := public.lock_item(p_item);
begin
  if r.bought_at is not null or r.deleted_at is not null then return; end if;
  update public.items set missing_at = now() where id = p_item returning * into r;
  perform public.log_item(r, 'missing');
end $$;

create or replace function public.delete_item(p_item uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.items := public.lock_item(p_item);
begin
  if r.added_by is distinct from auth.uid() and not public.is_admin(r.household_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if r.deleted_at is not null then return; end if;
  update public.items set deleted_at = now(), deleted_by = auth.uid() where id = p_item returning * into r;
  perform public.log_item(r, 'deleted');
end $$;

create or replace function public.restore_item(p_item uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.items := public.lock_item(p_item);
begin
  if r.added_by is distinct from auth.uid() and not public.is_admin(r.household_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  update public.items set deleted_at = null, deleted_by = null where id = p_item returning * into r;
  perform public.log_item(r, 'restored');
end $$;

-- Moves bought items to history. Open and "missing" items stay on the list.
create or replace function public.archive_bought(hid uuid)
returns int language plpgsql security definer set search_path = public as $$
declare r public.items; n int := 0;
begin
  for r in update public.items set archived_at = now()
           where household_id = hid and bought_at is not null and archived_at is null and deleted_at is null
           returning * loop
    perform public.log_item(r, 'archived');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.archive_bought(uuid) from public, anon, authenticated;

create or replace function public.clear_bought(p_household uuid)
returns int language plpgsql security definer set search_path = public as $$
begin
  perform public.require_user();
  if not public.is_admin(p_household) then raise exception 'not_admin' using errcode = '42501'; end if;
  return public.archive_bought(p_household);
end $$;

-- ----------------------------------------------------------------- trips RPC
create or replace function public.start_trip(p_household uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := public.require_user(); tid uuid;
begin
  if not public.is_member(p_household) then raise exception 'household_not_found' using errcode = 'P0002'; end if;
  update public.shopping_trips set ended_at = now()
   where household_id = p_household and shopper = uid and ended_at is null
     and last_activity_at < now() - interval '3 hours';
  select id into tid from public.shopping_trips where household_id = p_household and shopper = uid and ended_at is null;
  if tid is null then
    insert into public.shopping_trips (household_id, shopper) values (p_household, uid) returning id into tid;
  end if;
  return tid;
end $$;

create or replace function public.finish_trip(p_household uuid)
returns int language plpgsql security definer set search_path = public as $$
declare uid uuid := public.require_user();
begin
  if not public.is_member(p_household) then raise exception 'household_not_found' using errcode = 'P0002'; end if;
  update public.shopping_trips set ended_at = now()
   where household_id = p_household and shopper = uid and ended_at is null;
  return public.archive_bought(p_household);
end $$;

-- A trip with no activity for 3 hours counts as over.
create or replace view public.active_trips with (security_invoker = true) as
  select * from public.shopping_trips
   where ended_at is null and last_activity_at > now() - interval '3 hours';

-- -------------------------------------------------------------- permissions
revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.create_household(text), public.create_invite(uuid), public.revoke_invite(uuid),
  public.accept_invite(text), public.set_member_role(uuid, uuid, text), public.remove_member(uuid, uuid),
  public.add_item(uuid, text, int, text, text, text, boolean, text, uuid, text),
  public.update_item(uuid, text, int, text, text, text, boolean, text),
  public.set_bought(uuid, boolean), public.set_missing(uuid), public.delete_item(uuid),
  public.restore_item(uuid), public.clear_bought(uuid), public.start_trip(uuid), public.finish_trip(uuid),
  public.is_member(uuid), public.is_admin(uuid), public.shares_household(uuid), public.try_uuid(text)
to authenticated;
revoke all on public.active_trips from anon;
grant select on public.active_trips to authenticated;

-- ------------------------------------------------------------------ realtime
alter table public.items replica identity full;
alter publication supabase_realtime add table public.items, public.members, public.shopping_trips, public.profiles;

-- -------------------------------------------------------------- photo storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('item-photos', 'item-photos', false, 5242880, array['image/jpeg','image/png','image/webp','image/heic'])
on conflict (id) do nothing;

create policy item_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'item-photos' and public.is_member(public.try_uuid((storage.foldername(name))[1])));
create policy item_photos_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'item-photos' and public.is_member(public.try_uuid((storage.foldername(name))[1])));
