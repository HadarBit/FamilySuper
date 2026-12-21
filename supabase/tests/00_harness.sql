-- Test harness. Each test is a function tests.test_<id>() that raises on failure.
-- tests.run_all() runs every test in its own subtransaction and always rolls it
-- back, so tests never leave data behind and never see each other's data.

drop schema if exists tests cascade;
create schema tests;
grant usage on schema tests to authenticated, anon;

create or replace function tests.make_user(p_name text)
returns uuid language plpgsql as $$
declare uid uuid := gen_random_uuid();
begin
  insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated',
          p_name || '-' || left(uid::text, 8) || '@test.sal', jsonb_build_object('full_name', p_name), now(), now());
  return uid;
end $$;

create or replace function tests.login(uid uuid)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create or replace function tests.login_anon()
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
end $$;

create or replace function tests.logout()
returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

create or replace function tests.eq(actual anyelement, expected anyelement, msg text)
returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL %: expected %, got %', msg, expected, actual;
  end if;
end $$;

create or replace function tests.ok(cond boolean, msg text)
returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL %', msg; end if;
end $$;

-- Runs sql and requires it to fail with an error whose message contains expected.
create or replace function tests.throws(p_sql text, expected text, msg text)
returns void language plpgsql as $$
declare got text;
begin
  begin
    execute p_sql;
  exception when others then
    got := sqlerrm;
  end;
  if got is null then raise exception 'FAIL %: expected error "%", but it succeeded', msg, expected; end if;
  if expected is not null and position(expected in got) = 0 then
    raise exception 'FAIL %: expected error "%", got "%"', msg, expected, got;
  end if;
end $$;

-- Two families and a stranger:
--   A: a_admin (admin), a_kid, a_dad      B: b_admin (admin), b_kid      s: no family
-- Items: a_milk (by a_kid), a_bread (by a_admin), b_eggs (by b_kid)
create or replace function tests.fixture()
returns jsonb language plpgsql as $$
declare
  a_admin uuid := tests.make_user('a_admin'); a_kid uuid := tests.make_user('a_kid');
  a_dad uuid := tests.make_user('a_dad');     b_admin uuid := tests.make_user('b_admin');
  b_kid uuid := tests.make_user('b_kid');     s uuid := tests.make_user('stranger');
  ha uuid; hb uuid; a_milk uuid; a_bread uuid; b_eggs uuid;
begin
  perform tests.login(a_admin); ha := public.create_household('בית A'); perform tests.logout();
  perform tests.login(b_admin); hb := public.create_household('בית B'); perform tests.logout();
  insert into public.members (household_id, user_id) values (ha, a_kid), (ha, a_dad), (hb, b_kid);

  perform tests.login(a_kid);
  a_milk := ((public.add_item(ha, 'חלב', 2)) -> 'item' ->> 'id')::uuid;
  perform tests.logout();
  perform tests.login(a_admin);
  a_bread := ((public.add_item(ha, 'לחם')) -> 'item' ->> 'id')::uuid;
  perform tests.logout();
  perform tests.login(b_kid);
  b_eggs := ((public.add_item(hb, 'ביצים', 12)) -> 'item' ->> 'id')::uuid;
  perform tests.logout();

  return jsonb_build_object('a_admin', a_admin, 'a_kid', a_kid, 'a_dad', a_dad, 'b_admin', b_admin,
    'b_kid', b_kid, 's', s, 'ha', ha, 'hb', hb, 'a_milk', a_milk, 'a_bread', a_bread, 'b_eggs', b_eggs);
end $$;

create or replace function tests.id(f jsonb, k text) returns uuid language sql immutable as $$ select (f ->> k)::uuid $$;

create or replace function tests.run_all()
returns table (test text, ok boolean, detail text) language plpgsql as $$
declare fn text;
begin
  for fn in select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'tests' and p.proname like 'test\_%' order by p.proname loop
    begin
      execute format('select tests.%I()', fn);
      raise exception 'TEST_PASS';
    exception when others then
      test := fn;
      ok := (sqlerrm = 'TEST_PASS');
      detail := case when ok then null else sqlerrm end;
      return next;
    end;
    execute 'reset role';
  end loop;
end $$;
