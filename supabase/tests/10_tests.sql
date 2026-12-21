-- Database tests. IDs match the test plan document (ISO, DATA, PERM, INV, LOG, SYNC, AUTH).

-- ===================================================================== ISO
create or replace function tests.test_iso_01_reads_only_own_family() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); n int; foreign_n int;
begin
  perform tests.login(tests.id(f,'a_kid'));
  select count(*) into n from public.items;
  select count(*) into foreign_n from public.items where household_id = tests.id(f,'hb');
  perform tests.eq(n, 2, 'a_kid sees 2 items of A');
  perform tests.eq(foreign_n, 0, 'a_kid sees 0 items of B');
  select count(*) into n from public.households; perform tests.eq(n, 1, 'one household visible');
  select count(*) into n from public.members;    perform tests.eq(n, 3, 'only A members visible');
  select count(*) into n from public.profiles;   perform tests.eq(n, 3, 'only A profiles visible');
  select count(*) into n from public.item_events where household_id = tests.id(f,'hb');
  perform tests.eq(n, 0, 'no B events visible');
end $$;

create or replace function tests.test_iso_02_foreign_item_by_id_invisible() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); n int;
begin
  perform tests.login(tests.id(f,'a_kid'));
  select count(*) into n from public.items where id = tests.id(f,'b_eggs');
  perform tests.eq(n, 0, 'B item not visible by id');
end $$;

create or replace function tests.test_iso_03_cannot_add_to_foreign_family() returns void language plpgsql as $$
declare f jsonb := tests.fixture();
begin
  perform tests.login(tests.id(f,'a_kid'));
  perform tests.throws(format('select public.add_item(%L, %L)', tests.id(f,'hb'), 'פריצה'), 'household_not_found', 'add to B');
  perform tests.throws(format('insert into public.items (household_id, name, added_by) values (%L, %L, %L)',
    tests.id(f,'hb'), 'x', tests.id(f,'a_kid')), 'permission denied', 'direct insert');
end $$;

create or replace function tests.test_iso_04_cannot_touch_foreign_item() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); e uuid := tests.id(f,'b_eggs'); before jsonb; after jsonb;
begin
  select to_jsonb(i) into before from public.items i where id = e;
  perform tests.login(tests.id(f,'a_admin'));
  perform tests.throws(format('select public.set_bought(%L, true)', e), 'item_not_found', 'buy B item');
  perform tests.throws(format('select public.set_missing(%L)', e), 'item_not_found', 'missing B item');
  perform tests.throws(format('select public.update_item(%L, %L)', e, 'x'), 'item_not_found', 'edit B item');
  perform tests.throws(format('select public.delete_item(%L)', e), 'item_not_found', 'delete B item');
  perform tests.throws(format('update public.items set name = %L where id = %L', 'x', e), 'permission denied', 'direct update');
  perform tests.throws(format('delete from public.items where id = %L', e), 'permission denied', 'direct delete');
  perform tests.logout();
  select to_jsonb(i) into after from public.items i where id = e;
  perform tests.eq(after, before, 'B item unchanged');
end $$;

create or replace function tests.test_iso_05_cannot_move_item_to_other_family() returns void language plpgsql as $$
declare f jsonb := tests.fixture();
begin
  perform tests.login(tests.id(f,'a_kid'));
  perform tests.throws(format('update public.items set household_id = %L where id = %L', tests.id(f,'hb'), tests.id(f,'a_milk')),
    'permission denied', 'move item');
end $$;

create or replace function tests.test_iso_06_stranger_sees_nothing() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); n int;
begin
  perform tests.login(tests.id(f,'s'));
  select (select count(*) from public.items) + (select count(*) from public.households) + (select count(*) from public.members)
       + (select count(*) from public.invites) + (select count(*) from public.item_events) + (select count(*) from public.shopping_trips)
    into n;
  perform tests.eq(n, 0, 'stranger rows');
  select count(*) into n from public.profiles; perform tests.eq(n, 1, 'stranger sees only own profile');
end $$;

create or replace function tests.test_iso_07_anon_denied() returns void language plpgsql as $$
declare f jsonb := tests.fixture();
begin
  perform tests.login_anon();
  perform tests.throws('select count(*) from public.items', 'permission denied', 'anon items');
  perform tests.throws('select count(*) from public.profiles', 'permission denied', 'anon profiles');
  perform tests.throws(format('select public.add_item(%L, %L)', tests.id(f,'ha'), 'x'), 'permission denied', 'anon rpc');
  perform tests.throws('select public.create_household(''x'')', 'permission denied', 'anon create household');
end $$;

create or replace function tests.test_iso_09_two_families_separate_lists() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); n int;
begin
  insert into public.members (household_id, user_id) values (tests.id(f,'hb'), tests.id(f,'a_dad'));
  perform tests.login(tests.id(f,'a_dad'));
  perform public.add_item(tests.id(f,'ha'), 'רק לבית A');
  select count(*) into n from public.items where household_id = tests.id(f,'hb') and name = 'רק לבית A';
  perform tests.eq(n, 0, 'item not in B');
  select count(*) into n from public.items; perform tests.eq(n, 4, 'sees both lists (3 A + 1 B)');
end $$;

create or replace function tests.test_iso_10_added_by_is_caller() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); r jsonb;
begin
  perform tests.login(tests.id(f,'a_kid'));
  r := public.add_item(tests.id(f,'ha'), 'גבינה');
  perform tests.eq((r->'item'->>'added_by')::uuid, tests.id(f,'a_kid'), 'added_by = caller');
end $$;

create or replace function tests.test_iso_11_removed_member_loses_access() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); n int;
begin
  perform tests.login(tests.id(f,'a_admin'));
  perform public.remove_member(tests.id(f,'ha'), tests.id(f,'a_kid'));
  perform tests.logout();
  perform tests.login(tests.id(f,'a_kid'));
  select count(*) into n from public.items; perform tests.eq(n, 0, 'removed member sees nothing');
  perform tests.throws(format('select public.add_item(%L, %L)', tests.id(f,'ha'), 'x'), 'household_not_found', 'cannot add');
end $$;

create or replace function tests.test_iso_12_photo_paths_scoped_to_family() returns void language plpgsql as $$
declare f jsonb := tests.fixture();
begin
  perform tests.login(tests.id(f,'a_kid'));
  perform tests.throws(format('select public.add_item(%L, %L, 1, null, null, %L, false, %L)', tests.id(f,'ha'), 'x', 'other',
    tests.id(f,'hb')::text || '/pic.jpg'), 'bad_photo_path', 'photo path of another family');
  perform public.add_item(tests.id(f,'ha'), 'עם תמונה', 1, null, null, 'other', false, tests.id(f,'ha')::text || '/pic.jpg');
  -- storage policy: B's folder is not readable or writable for A
  perform tests.eq(public.is_member(public.try_uuid(tests.id(f,'hb')::text)), false, 'not member of B folder');
  perform tests.eq(public.is_member(public.try_uuid('not-a-uuid')), false, 'garbage folder denied');
end $$;

create or replace function tests.test_iso_13_no_table_is_writable_directly() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); t text;
begin
  perform tests.login(tests.id(f,'a_admin'));
  foreach t in array array['households','members','invites','invite_attempts','items','item_events','shopping_trips'] loop
    perform tests.throws(format('delete from public.%I', t), 'permission denied', 'delete ' || t);
    perform tests.throws(format('update public.%I set household_id = household_id', t), null, 'update ' || t);
  end loop;
  perform tests.throws('select token_hash from public.invites', 'permission denied', 'token hash hidden');
end $$;

-- ==================================================================== DATA
create or replace function tests.test_data_01_delete_is_soft_and_logged() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); m uuid := tests.id(f,'a_milk'); n int;
begin
  perform tests.login(tests.id(f,'a_kid'));
  perform public.delete_item(m);
  perform tests.logout();
  select count(*) into n from public.items where id = m and deleted_at is not null;
  perform tests.eq(n, 1, 'row kept with deleted_at');
  select count(*) into n from public.item_events where item_id = m and kind = 'deleted';
  perform tests.eq(n, 1, 'delete logged');
end $$;

create or replace function tests.test_data_02_restore_brings_back_all_fields() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); m uuid := tests.id(f,'a_milk'); before public.items; after public.items;
begin
  select * into before from public.items where id = m;
  perform tests.login(tests.id(f,'a_kid'));
  perform public.delete_item(m);
  perform public.restore_item(m);
  perform tests.logout();
  select * into after from public.items where id = m;
  perform tests.ok(after.deleted_at is null, 'not deleted');
  perform tests.eq((after.name, after.qty, after.category, after.added_by)::text,
                   (before.name, before.qty, before.category, before.added_by)::text, 'fields kept');
end $$;

create or replace function tests.test_data_04_log_is_append_only() returns void language plpgsql as $$
declare f jsonb := tests.fixture();
begin
  perform tests.login(tests.id(f,'a_admin'));
  perform tests.throws('update public.item_events set kind = ''x''', 'permission denied', 'edit log');
  perform tests.throws('delete from public.item_events', 'permission denied', 'delete log');
  perform tests.throws(format('insert into public.item_events (household_id, kind) values (%L, %L)', tests.id(f,'ha'), 'fake'),
    'permission denied', 'forge log');
end $$;

create or replace function tests.test_data_05_finish_trip_archives_only_bought() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); ha uuid := tests.id(f,'ha'); cheese uuid; n int;
begin
  perform tests.login(tests.id(f,'a_dad'));
  cheese := (public.add_item(ha, 'קוטג׳') -> 'item' ->> 'id')::uuid;
  perform public.start_trip(ha);
  perform public.set_bought(tests.id(f,'a_milk'), true);
  perform public.set_missing(cheese);
  perform tests.eq(public.finish_trip(ha), 1, 'one item archived');
  select count(*) into n from public.items where household_id = ha and archived_at is null and deleted_at is null;
  perform tests.eq(n, 2, 'bread + cheese still open');
  select count(*) into n from public.items where id = cheese and missing_at is not null;
  perform tests.eq(n, 1, 'cheese still flagged missing');
  select count(*) into n from public.items where id = tests.id(f,'a_milk') and archived_at is not null;
  perform tests.eq(n, 1, 'milk is in history, not deleted');
end $$;

-- Every item's current row must equal the snapshot of its latest event.
create or replace function tests.test_data_06_state_equals_log_replay() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); ha uuid := tests.id(f,'ha'); ids uuid[] := '{}'; i int; pick uuid; op int; bad int;
begin
  perform setseed(0.42);
  perform tests.login(tests.id(f,'a_admin'));
  for i in 1..200 loop
    op := floor(random() * 6)::int;
    if op = 0 or cardinality(ids) = 0 then
      ids := ids || (public.add_item(ha, 'פריט ' || i, 1 + floor(random()*5)::int, null, null, 'other', false, null, null, 'separate') -> 'item' ->> 'id')::uuid;
    else
      pick := ids[1 + floor(random() * cardinality(ids))::int];
      begin
        case op
          when 1 then perform public.set_bought(pick, true);
          when 2 then perform public.set_bought(pick, false);
          when 3 then perform public.update_item(pick, p_qty => 1 + floor(random()*9)::int);
          when 4 then perform public.delete_item(pick);
          else perform public.restore_item(pick);
        end case;
      exception when others then null; -- e.g. buying a deleted item is rejected; that is fine
      end;
    end if;
  end loop;
  perform tests.logout();
  select count(*) into bad from public.items it
   where it.household_id = ha and to_jsonb(it) is distinct from
     (select e.snapshot from public.item_events e where e.item_id = it.id order by e.id desc limit 1);
  perform tests.eq(bad, 0, 'items whose state differs from the log');
end $$;

create or replace function tests.test_data_07_validation() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); ha uuid := tests.id(f,'ha'); n int;
begin
  perform tests.login(tests.id(f,'a_kid'));
  perform tests.throws(format('select public.add_item(%L, %L)', ha, '   '), 'check', 'empty name');
  perform tests.throws(format('select public.add_item(%L, %L)', ha, repeat('א', 81)), 'check', '81 chars');
  perform tests.throws(format('select public.add_item(%L, %L, -1)', ha, 'x'), 'check', 'negative qty');
  perform tests.throws(format('select public.add_item(%L, %L, 1000)', ha, 'x'), 'check', 'qty 1000');
  perform tests.throws(format('select public.add_item(%L, %L, 1, null, null, %L)', ha, 'x', 'weapons'), 'check', 'bad category');
  perform tests.logout();
  select count(*) into n from public.items where household_id = ha; perform tests.eq(n, 2, 'nothing saved');
end $$;

create or replace function tests.test_data_08_html_stored_as_text() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); r jsonb;
begin
  perform tests.login(tests.id(f,'a_kid'));
  r := public.add_item(tests.id(f,'ha'), '<script>alert(1)</script>');
  perform tests.eq(r->'item'->>'name', '<script>alert(1)</script>', 'stored verbatim');
end $$;

create or replace function tests.test_data_09_leaving_keeps_items() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); n int;
begin
  perform tests.login(tests.id(f,'a_kid'));
  perform public.remove_member(tests.id(f,'ha'), tests.id(f,'a_kid'));
  perform tests.logout();
  perform tests.login(tests.id(f,'a_admin'));
  select count(*) into n from public.items where id = tests.id(f,'a_milk') and added_by = tests.id(f,'a_kid');
  perform tests.eq(n, 1, 'item kept with its author');
end $$;

create or replace function tests.test_data_10_account_deletion_keeps_items() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); n int;
begin
  delete from auth.users where id = tests.id(f,'a_kid');
  select count(*) into n from public.items where id = tests.id(f,'a_milk') and added_by is null;
  perform tests.eq(n, 1, 'item kept, author shown as former member');
end $$;

-- ==================================================================== PERM
create or replace function tests.test_perm_01_owner_deletes_own() returns void language plpgsql as $$
declare f jsonb := tests.fixture();
begin
  perform tests.login(tests.id(f,'a_kid'));
  perform public.delete_item(tests.id(f,'a_milk'));
end $$;

create or replace function tests.test_perm_02_member_cannot_delete_others() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); n int;
begin
  perform tests.login(tests.id(f,'a_kid'));
  perform tests.throws(format('select public.delete_item(%L)', tests.id(f,'a_bread')), 'not_owner', 'delete bread of admin');
  perform tests.logout();
  select count(*) into n from public.items where id = tests.id(f,'a_bread') and deleted_at is null;
  perform tests.eq(n, 1, 'bread untouched');
end $$;

create or replace function tests.test_perm_03_member_can_buy_others() returns void language plpgsql as $$
declare f jsonb := tests.fixture();
begin
  perform tests.login(tests.id(f,'a_kid'));
  perform tests.eq(public.set_bought(tests.id(f,'a_bread'), true), 'bought', 'buy others item');
end $$;

create or replace function tests.test_perm_04_member_cannot_edit_others() returns void language plpgsql as $$
declare f jsonb := tests.fixture();
begin
  perform tests.login(tests.id(f,'a_dad'));
  perform tests.throws(format('select public.update_item(%L, p_qty => 5)', tests.id(f,'a_milk')), 'not_owner', 'edit qty');
  perform tests.throws(format('select public.restore_item(%L)', tests.id(f,'a_milk')), 'not_owner', 'restore');
end $$;

create or replace function tests.test_perm_05_admin_deletes_any() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); n int;
begin
  perform tests.login(tests.id(f,'a_admin'));
  perform public.delete_item(tests.id(f,'a_milk'));
  perform tests.logout();
  select count(*) into n from public.item_events where item_id = tests.id(f,'a_milk') and kind = 'deleted' and actor = tests.id(f,'a_admin');
  perform tests.eq(n, 1, 'logged with admin as actor');
end $$;

create or replace function tests.test_perm_06_admin_clears_bought_only() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); n int;
begin
  perform tests.login(tests.id(f,'a_kid'));
  perform public.set_bought(tests.id(f,'a_milk'), true);
  perform tests.throws(format('select public.clear_bought(%L)', tests.id(f,'ha')), 'not_admin', 'member cannot clear');
  perform tests.logout();
  perform tests.login(tests.id(f,'a_admin'));
  perform tests.eq(public.clear_bought(tests.id(f,'ha')), 1, 'one archived');
  select count(*) into n from public.items where archived_at is null and deleted_at is null;
  perform tests.eq(n, 1, 'bread still open');
end $$;

create or replace function tests.test_perm_07_granted_admin_can_delete() returns void language plpgsql as $$
declare f jsonb := tests.fixture();
begin
  perform tests.login(tests.id(f,'a_admin'));
  perform public.set_member_role(tests.id(f,'ha'), tests.id(f,'a_dad'), 'admin');
  perform tests.logout();
  perform tests.login(tests.id(f,'a_dad'));
  perform public.delete_item(tests.id(f,'a_milk'));
end $$;

create or replace function tests.test_perm_08_member_cannot_self_promote() returns void language plpgsql as $$
declare f jsonb := tests.fixture();
begin
  perform tests.login(tests.id(f,'a_kid'));
  perform tests.throws(format('select public.set_member_role(%L, %L, %L)', tests.id(f,'ha'), tests.id(f,'a_kid'), 'admin'), 'not_admin', 'self promote');
  perform tests.throws(format('update public.members set role = %L', 'admin'), 'permission denied', 'direct promote');
end $$;

create or replace function tests.test_perm_09_last_admin_kept() returns void language plpgsql as $$
declare f jsonb := tests.fixture();
begin
  perform tests.login(tests.id(f,'a_admin'));
  perform tests.throws(format('select public.set_member_role(%L, %L, %L)', tests.id(f,'ha'), tests.id(f,'a_admin'), 'member'), 'last_admin', 'demote last admin');
end $$;

-- ===================================================================== INV
create or replace function tests.test_inv_01_valid_invite_joins() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); tok text; n int;
begin
  perform tests.login(tests.id(f,'a_admin')); tok := public.create_invite(tests.id(f,'ha')); perform tests.logout();
  perform tests.login(tests.id(f,'s'));
  perform tests.eq(public.accept_invite(tok), tests.id(f,'ha'), 'joined A');
  select count(*) into n from public.items; perform tests.eq(n, 2, 'sees list right away');
  select count(*) into n from public.members where user_id = tests.id(f,'s') and role = 'member';
  perform tests.eq(n, 1, 'joined as member');
end $$;

create or replace function tests.test_inv_03_expired_invite_rejected() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); tok text;
begin
  perform tests.login(tests.id(f,'a_admin')); tok := public.create_invite(tests.id(f,'ha')); perform tests.logout();
  update public.invites set expires_at = now() - interval '1 second';
  perform tests.login(tests.id(f,'s'));
  perform tests.eq(public.accept_invite(tok), null::uuid, 'expired');
end $$;

create or replace function tests.test_inv_04_revoked_invite_rejected() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); tok text; iid uuid;
begin
  perform tests.login(tests.id(f,'a_admin'));
  tok := public.create_invite(tests.id(f,'ha'));
  select id into iid from public.invites limit 1;
  perform public.revoke_invite(iid);
  perform tests.logout();
  perform tests.login(tests.id(f,'s'));
  perform tests.eq(public.accept_invite(tok), null::uuid, 'revoked');
end $$;

create or replace function tests.test_inv_05_forged_token_rejected() returns void language plpgsql as $$
declare f jsonb := tests.fixture();
begin
  perform tests.login(tests.id(f,'s'));
  perform tests.eq(public.accept_invite('abc'), null::uuid, 'forged');
  perform tests.eq(public.accept_invite(null), null::uuid, 'null');
  perform tests.eq(public.accept_invite(''), null::uuid, 'empty');
  perform tests.eq((select count(*)::int from public.members where user_id = tests.id(f,'s')), 0, 'not joined');
end $$;

create or replace function tests.test_inv_06_guessing_is_rate_limited() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); i int; tok text;
begin
  perform tests.login(tests.id(f,'a_admin')); tok := public.create_invite(tests.id(f,'ha')); perform tests.logout();
  perform tests.ok(length(tok) >= 43, 'token has >= 256 bits');
  perform tests.login(tests.id(f,'s'));
  for i in 1..10 loop
    perform tests.eq(public.accept_invite('guess' || i), null::uuid, 'guess ' || i);
  end loop;
  perform tests.throws(format('select public.accept_invite(%L)', tok), 'rate_limited', 'blocked after 10, even with a real token');
end $$;

create or replace function tests.test_inv_07_rejoin_no_duplicate() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); tok text; n int;
begin
  perform tests.login(tests.id(f,'a_admin')); tok := public.create_invite(tests.id(f,'ha')); perform tests.logout();
  perform tests.login(tests.id(f,'a_kid'));
  perform public.accept_invite(tok); perform public.accept_invite(tok);
  perform tests.logout();
  select count(*) into n from public.members where user_id = tests.id(f,'a_kid') and household_id = tests.id(f,'ha');
  perform tests.eq(n, 1, 'one membership');
end $$;

create or replace function tests.test_inv_08_only_admin_manages() returns void language plpgsql as $$
declare f jsonb := tests.fixture();
begin
  perform tests.login(tests.id(f,'a_kid'));
  perform tests.throws(format('select public.create_invite(%L)', tests.id(f,'ha')), 'not_admin', 'member creates invite');
  perform tests.throws(format('select public.remove_member(%L, %L)', tests.id(f,'ha'), tests.id(f,'a_dad')), 'not_admin', 'member removes');
  perform tests.logout();
  perform tests.login(tests.id(f,'b_admin'));
  perform tests.throws(format('select public.create_invite(%L)', tests.id(f,'ha')), 'not_admin', 'other admin creates invite');
end $$;

create or replace function tests.test_inv_09_last_admin_cannot_leave() returns void language plpgsql as $$
declare f jsonb := tests.fixture();
begin
  perform tests.login(tests.id(f,'a_admin'));
  perform tests.throws(format('select public.remove_member(%L, %L)', tests.id(f,'ha'), tests.id(f,'a_admin')), 'last_admin', 'leave');
end $$;

create or replace function tests.test_inv_10_token_not_stored() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); tok text; n int;
begin
  perform tests.login(tests.id(f,'a_admin')); tok := public.create_invite(tests.id(f,'ha')); perform tests.logout();
  select count(*) into n from public.invites where encode(token_hash, 'escape') like '%' || tok || '%';
  perform tests.eq(n, 0, 'raw token absent');
  select count(*) into n from public.invites where token_hash = extensions.digest(tok, 'sha256');
  perform tests.eq(n, 1, 'hash stored');
end $$;

-- ===================================================================== LOG
create or replace function tests.test_log_03_duplicate_name_asks() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); ha uuid := tests.id(f,'ha'); r jsonb; n int;
begin
  perform tests.login(tests.id(f,'a_dad'));
  r := public.add_item(ha, '  חלב ');
  perform tests.eq(r->>'status', 'exists', '"חלב" already there');
  perform tests.eq((r->'item'->>'added_by')::uuid, tests.id(f,'a_kid'), 'reports who asked');
  r := public.add_item(ha, 'חלב', 3, p_mode => 'merge');
  perform tests.eq(r->>'status', 'merged', 'merged');
  perform tests.eq((r->'item'->>'qty')::int, 5, '2 + 3');
  r := public.add_item(ha, 'חלב', p_mode => 'separate');
  perform tests.eq(r->>'status', 'created', 'separate row');
  perform tests.logout();
  select count(*) into n from public.items where household_id = ha and name_norm = 'חלב';
  perform tests.eq(n, 2, 'two rows');
end $$;

create or replace function tests.test_log_03b_bought_item_does_not_block() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); r jsonb;
begin
  perform tests.login(tests.id(f,'a_kid'));
  perform public.set_bought(tests.id(f,'a_milk'), true);
  r := public.add_item(tests.id(f,'ha'), 'חלב');
  perform tests.eq(r->>'status', 'created', 'new milk after buying the old one');
end $$;

create or replace function tests.test_log_04_buy_records_who_and_server_time() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); r public.items;
begin
  perform tests.login(tests.id(f,'a_dad'));
  perform public.set_bought(tests.id(f,'a_milk'), true);
  perform tests.logout();
  select * into r from public.items where id = tests.id(f,'a_milk');
  perform tests.eq(r.bought_by, tests.id(f,'a_dad'), 'bought_by');
  perform tests.ok(abs(extract(epoch from r.bought_at - now())) < 5, 'server time');
end $$;

create or replace function tests.test_log_05_unbuy_clears() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); r public.items; n int;
begin
  perform tests.login(tests.id(f,'a_dad'));
  perform public.set_bought(tests.id(f,'a_milk'), true);
  perform tests.eq(public.set_bought(tests.id(f,'a_milk'), false), 'unbought', 'unbuy');
  perform tests.logout();
  select * into r from public.items where id = tests.id(f,'a_milk');
  perform tests.ok(r.bought_at is null and r.bought_by is null, 'cleared');
  select count(*) into n from public.item_events where item_id = r.id and kind = 'unbought';
  perform tests.eq(n, 1, 'logged');
end $$;

create or replace function tests.test_log_06_missing_cleared_by_buying() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); r public.items;
begin
  perform tests.login(tests.id(f,'a_dad'));
  perform public.set_missing(tests.id(f,'a_milk'));
  select * into r from public.items where id = tests.id(f,'a_milk');
  perform tests.ok(r.missing_at is not null and r.bought_at is null, 'missing and still open');
  perform public.set_bought(tests.id(f,'a_milk'), true);
  select * into r from public.items where id = tests.id(f,'a_milk');
  perform tests.ok(r.missing_at is null, 'flag cleared on buy');
end $$;

create or replace function tests.test_log_09_two_shoppers() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); n int;
begin
  perform tests.login(tests.id(f,'a_dad')); perform public.start_trip(tests.id(f,'ha')); perform tests.logout();
  perform tests.login(tests.id(f,'a_kid')); perform public.start_trip(tests.id(f,'ha'));
  select count(*) into n from public.active_trips; perform tests.eq(n, 2, 'both shown');
  perform public.start_trip(tests.id(f,'ha'));
  select count(*) into n from public.active_trips; perform tests.eq(n, 2, 'no duplicate trip');
end $$;

create or replace function tests.test_log_10_trip_expires_after_3h() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); n int;
begin
  perform tests.login(tests.id(f,'a_dad')); perform public.start_trip(tests.id(f,'ha')); perform tests.logout();
  update public.shopping_trips set last_activity_at = now() - interval '3 hours 1 minute';
  perform tests.login(tests.id(f,'a_dad'));
  select count(*) into n from public.active_trips; perform tests.eq(n, 0, 'expired trip not active');
  perform public.start_trip(tests.id(f,'ha'));
  select count(*) into n from public.active_trips; perform tests.eq(n, 1, 'new trip starts');
end $$;

create or replace function tests.test_log_11_unicode_names() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); r jsonb;
begin
  perform tests.login(tests.id(f,'a_kid'));
  r := public.add_item(tests.id(f,'ha'), 'Coca-Cola זירו 🥤 1.5L');
  perform tests.eq(r->'item'->>'name', 'Coca-Cola זירו 🥤 1.5L', 'unicode kept');
end $$;

-- ==================================================================== SYNC
create or replace function tests.test_sync_02_double_buy_once() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); n int;
begin
  perform tests.login(tests.id(f,'a_dad'));
  perform tests.eq(public.set_bought(tests.id(f,'a_milk'), true), 'bought', 'first');
  perform tests.logout();
  perform tests.login(tests.id(f,'a_kid'));
  perform tests.eq(public.set_bought(tests.id(f,'a_milk'), true), 'already_bought', 'second');
  perform tests.logout();
  select count(*) into n from public.items where id = tests.id(f,'a_milk') and bought_by = tests.id(f,'a_dad');
  perform tests.eq(n, 1, 'first buyer kept');
  select count(*) into n from public.item_events where item_id = tests.id(f,'a_milk') and kind in ('bought','buy_ignored_already_bought');
  perform tests.eq(n, 2, 'both attempts logged');
end $$;

create or replace function tests.test_sync_03_buy_deleted_rejected() returns void language plpgsql as $$
declare f jsonb := tests.fixture();
begin
  perform tests.login(tests.id(f,'a_kid')); perform public.delete_item(tests.id(f,'a_milk')); perform tests.logout();
  perform tests.login(tests.id(f,'a_dad'));
  perform tests.throws(format('select public.set_bought(%L, true)', tests.id(f,'a_milk')), 'item_deleted', 'buy deleted');
end $$;

create or replace function tests.test_sync_04_field_updates_do_not_clobber() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); r public.items;
begin
  perform tests.login(tests.id(f,'a_kid'));
  perform public.update_item(tests.id(f,'a_milk'), p_qty => 4);
  perform public.update_item(tests.id(f,'a_milk'), p_note => 'רק 3%');
  select * into r from public.items where id = tests.id(f,'a_milk');
  perform tests.eq(r.qty, 4, 'qty kept');
  perform tests.eq(r.note, 'רק 3%', 'note saved');
  perform tests.eq(r.version, 3, 'version bumped twice');
end $$;

create or replace function tests.test_sync_07_same_client_op_once() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); op uuid := gen_random_uuid(); r1 jsonb; r2 jsonb; n int;
begin
  perform tests.login(tests.id(f,'a_kid'));
  r1 := public.add_item(tests.id(f,'ha'), 'במבה', p_client_op => op);
  r2 := public.add_item(tests.id(f,'ha'), 'במבה', p_client_op => op);
  perform tests.eq(r1->'item'->>'id', r2->'item'->>'id', 'same item returned');
  select count(*) into n from public.items where name = 'במבה'; perform tests.eq(n, 1, 'one row');
end $$;

-- ==================================================================== AUTH
create or replace function tests.test_auth_03_profile_only_self() returns void language plpgsql as $$
declare f jsonb := tests.fixture(); n int;
begin
  perform tests.login(tests.id(f,'a_kid'));
  update public.profiles set avatar = 'frog', display_name = 'נוי' where id = tests.id(f,'a_kid');
  update public.profiles set avatar = 'frog' where id = tests.id(f,'a_admin');
  perform tests.logout();
  select count(*) into n from public.profiles where avatar = 'frog'
    and id in (tests.id(f,'a_kid'), tests.id(f,'a_admin')); perform tests.eq(n, 1, 'only own profile changed');
  perform tests.login(tests.id(f,'a_kid'));
  perform tests.throws('update public.profiles set avatar = ''dragon''', 'check', 'unknown avatar');
  perform tests.throws(format('update public.profiles set id = %L', gen_random_uuid()), 'permission denied', 'change id');
end $$;
