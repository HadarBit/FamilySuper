// LOAD-lite: three signed-in family members hammer the same list at once.
// Checks that nothing is lost or doubled and reports response times.
// Run after the browser tests (it uses the e2e family). Usage: node e2e/load.mjs [rounds]
import { createClient } from '@supabase/supabase-js';

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'https://yoogcckqixacaogenbin.supabase.co';
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_RTFk_fPZ6P8D9PrOEDFFyg_7gfSE059';
const PASSWORD = process.env.E2E_PASSWORD ?? '';
const ROUNDS = Number(process.argv[2] ?? 5);
const PER_USER = 20;

async function client(who) {
  const c = createClient(URL, KEY, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email: `${who}@e2e.sal.test`, password: PASSWORD });
  if (error) throw error;
  return c;
}
const times = [];
async function timed(p) {
  const t = performance.now();
  const r = await p;
  times.push(performance.now() - t);
  if (r.error) throw r.error;
  return r.data;
}

const admin = await client('e2e_admin');
const kid = await client('e2e_kid');
const [{ household_id: hid }] = (await admin.from('members').select('household_id')).data;
const tag = 'load-' + Date.now();
let failures = 0;

for (let r = 0; r < ROUNDS; r++) {
  // 1. Both add 20 items at the same moment, and retry each add once with the same op id (network retry).
  const ops = [];
  for (const [c, who] of [[admin, 'a'], [kid, 'k']]) {
    for (let i = 0; i < PER_USER; i++) {
      const op = crypto.randomUUID();
      const args = { p_household: hid, p_name: `${tag}-${r}-${who}${i}`, p_client_op: op, p_mode: 'separate' };
      ops.push(timed(c.rpc('add_item', args)), timed(c.rpc('add_item', args)));
    }
  }
  await Promise.all(ops);
  const { data: rows } = await admin.from('items').select('id,name').eq('household_id', hid).like('name', `${tag}-${r}-%`).is('deleted_at', null);
  if (rows.length !== PER_USER * 2) { failures++; console.log(`round ${r}: expected ${PER_USER * 2} items, got ${rows.length}`); }

  // 2. Both tick every item as bought at the same moment: each must end bought exactly once.
  await Promise.all(rows.flatMap((x) => [timed(admin.rpc('set_bought', { p_item: x.id, p_bought: true })), timed(kid.rpc('set_bought', { p_item: x.id, p_bought: true }))]));
  const ids = rows.map((x) => x.id);
  const { data: ev } = await admin.from('item_events').select('item_id').in('item_id', ids).eq('kind', 'bought');
  if (ev.length !== ids.length) { failures++; console.log(`round ${r}: expected ${ids.length} bought events, got ${ev.length}`); }

  // 3. Clean up: the owner deletes (soft delete, stays in the log).
  await Promise.all(rows.map((x) => timed((x.name.includes('-a') ? admin : kid).rpc('delete_item', { p_item: x.id }))));
}

times.sort((a, b) => a - b);
const pct = (p) => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * p))]);
console.log(JSON.stringify({ rounds: ROUNDS, requests: times.length, failures, p50_ms: pct(0.5), p95_ms: pct(0.95), max_ms: Math.round(times.at(-1)) }));
process.exit(failures ? 1 : 0);
