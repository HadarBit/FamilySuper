'use client';
import { supabase } from './supabase';
import type { Item } from './logic';

export interface Member { user_id: string; role: 'admin' | 'member'; joined_at: string; name: string; avatar: string }
export interface Trip { id: string; shopper: string; started_at: string }
export interface Household { id: string; name: string }
export interface InvitePreview {
  household_id: string; name: string; inviter: string | null; expires_at: string;
  member_count: number; avatars: string[]; already_member: boolean;
}
export type AddResult = { status: 'created' | 'merged' | 'exists'; item: Item };

function check<T>(r: { data: T; error: unknown }): T {
  if (r.error) throw r.error;
  return r.data;
}

export async function loadHousehold(hid: string) {
  const [h, m, i, t] = await Promise.all([
    supabase.from('households').select('id,name').eq('id', hid).maybeSingle(),
    supabase.from('members').select('user_id,role,joined_at,profiles(display_name,avatar)').eq('household_id', hid).order('joined_at'),
    supabase.from('items').select('*').eq('household_id', hid).is('deleted_at', null).is('archived_at', null).order('created_at'),
    supabase.from('active_trips').select('id,shopper,started_at').eq('household_id', hid),
  ]);
  const household = check(h) as Household | null;
  type Row = { user_id: string; role: 'admin' | 'member'; joined_at: string; profiles: { display_name: string; avatar: string } | null };
  const members: Member[] = (check(m) as unknown as Row[]).map((r) => ({
    user_id: r.user_id, role: r.role, joined_at: r.joined_at,
    name: r.profiles?.display_name ?? 'חבר/ה', avatar: r.profiles?.avatar ?? 'fox',
  }));
  return { household, members, items: check(i) as Item[], trips: check(t) as Trip[] };
}

export async function myHouseholds(me: string): Promise<string[]> {
  const r = await supabase.from('members').select('household_id,joined_at').eq('user_id', me).order('joined_at');
  return (check(r) as { household_id: string }[]).map((x) => x.household_id);
}

export async function historyNames(hid: string): Promise<string[]> {
  const r = await supabase.from('items').select('name').eq('household_id', hid)
    .not('archived_at', 'is', null).order('archived_at', { ascending: false }).limit(300);
  return (check(r) as { name: string }[]).map((x) => x.name);
}

export async function getProfile(me: string) {
  const r = await supabase.from('profiles').select('display_name,avatar').eq('id', me).maybeSingle();
  return check(r) as { display_name: string; avatar: string } | null;
}

export async function saveProfile(me: string, display_name: string, avatar: string) {
  check(await supabase.from('profiles').update({ display_name, avatar }).eq('id', me));
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await supabase.rpc(fn, args);
  if (r.error) throw r.error;
  return r.data as T;
}

export const api = {
  createHousehold: (name: string) => rpc<string>('create_household', { p_name: name }),
  createInvite: (hid: string) => rpc<string>('create_invite', { p_household: hid }),
  invitePreview: (token: string) => rpc<InvitePreview | null>('invite_preview', { p_token: token }),
  acceptInvite: (token: string) => rpc<string | null>('accept_invite', { p_token: token }),
  setRole: (hid: string, user: string, role: 'admin' | 'member') => rpc<void>('set_member_role', { p_household: hid, p_user: user, p_role: role }),
  removeMember: (hid: string, user: string) => rpc<void>('remove_member', { p_household: hid, p_user: user }),
  addItem: (a: { hid: string; name: string; qty: number; category: string; photo: string | null; op: string; mode: 'auto' | 'merge' | 'separate' }) =>
    rpc<AddResult>('add_item', {
      p_household: a.hid, p_name: a.name, p_qty: a.qty, p_category: a.category,
      p_photo_path: a.photo, p_client_op: a.op, p_mode: a.mode,
    }),
  setUrgent: (id: string, urgent: boolean) => rpc<Item>('update_item', { p_item: id, p_urgent: urgent }),
  setBought: (id: string, bought: boolean) => rpc<string>('set_bought', { p_item: id, p_bought: bought }),
  setMissing: (id: string) => rpc<void>('set_missing', { p_item: id }),
  deleteItem: (id: string) => rpc<void>('delete_item', { p_item: id }),
  restoreItem: (id: string) => rpc<void>('restore_item', { p_item: id }),
  clearBought: (hid: string) => rpc<number>('clear_bought', { p_household: hid }),
  startTrip: (hid: string) => rpc<string>('start_trip', { p_household: hid }),
  finishTrip: (hid: string) => rpc<number>('finish_trip', { p_household: hid }),
};

// ---------------------------------------------------------------- photos
export async function compressPhoto(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode'))), 'image/jpeg', 0.8));
  } catch {
    return file;
  }
}

export async function uploadPhoto(hid: string, file: File): Promise<string> {
  const blob = await compressPhoto(file);
  const type = blob.type || 'image/jpeg';
  const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : type === 'image/heic' ? 'heic' : 'jpg';
  const path = `${hid}/${crypto.randomUUID()}.${ext}`;
  check(await supabase.storage.from('item-photos').upload(path, blob, { contentType: type, upsert: false }));
  return path;
}

export async function signedPhotoUrls(paths: string[]): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const r = await supabase.storage.from('item-photos').createSignedUrls(paths, 60 * 60);
  const out: Record<string, string> = {};
  for (const x of check(r) ?? []) if (x.signedUrl && x.path) out[x.path] = x.signedUrl;
  return out;
}

// ---------------------------------------------------------- offline queue
// Writes that are safe to repeat (adding with a client op id, marking bought,
// marking missing) are kept on the phone when the network drops and sent later.
type QueuedOp =
  | { kind: 'add'; args: Parameters<typeof api.addItem>[0] }
  | { kind: 'bought'; id: string; bought: boolean }
  | { kind: 'missing'; id: string };

const QKEY = 'sal.queue.v1';

export function isNetworkError(e: unknown): boolean {
  const m = typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  return /Failed to fetch|NetworkError|Load failed|network/i.test(m) || (typeof navigator !== 'undefined' && !navigator.onLine);
}

export function queued(): QueuedOp[] {
  try { return JSON.parse(localStorage.getItem(QKEY) || '[]'); } catch { return []; }
}
function saveQueue(q: QueuedOp[]) { localStorage.setItem(QKEY, JSON.stringify(q)); }
export function enqueue(op: QueuedOp) { saveQueue([...queued(), op]); }

export async function flushQueue(): Promise<number> {
  const q = queued();
  let sent = 0;
  for (let k = 0; k < q.length; k++) {
    const op = q[k];
    try {
      if (op.kind === 'add') await api.addItem({ ...op.args, mode: op.args.mode === 'auto' ? 'separate' : op.args.mode });
      else if (op.kind === 'bought') await api.setBought(op.id, op.bought);
      else await api.setMissing(op.id);
      sent++;
    } catch (e) {
      if (isNetworkError(e)) { saveQueue(q.slice(k)); return sent; }
      // Server said no (for example the item was deleted). Drop it, keep going.
      sent++;
    }
  }
  saveQueue([]);
  return sent;
}
