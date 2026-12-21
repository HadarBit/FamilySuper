-- Fix found by the load test: two identical retries arriving at the same
-- moment both passed the "already added?" check and the second one failed on
-- the unique key. Now the second one returns the first one's item.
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
  on conflict (household_id, client_op_id) do nothing
  returning * into r;
  if r.id is null then
    -- The same op id arrived twice at the same moment (a network retry): return the first one.
    select * into r from public.items where household_id = p_household and client_op_id = p_client_op;
    return jsonb_build_object('status', 'created', 'item', to_jsonb(r));
  end if;
  perform public.log_item(r, 'added');
  return jsonb_build_object('status', 'created', 'item', to_jsonb(r));
end $$;
