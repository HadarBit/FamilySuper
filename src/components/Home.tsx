'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import {
  api, enqueue, flushQueue, isNetworkError, loadHousehold, queued, saveProfile, signedPhotoUrls,
  type Household, type Member, type Trip,
} from '@/lib/api';
import { canManage, errorText, finishSummary, itemStatus, progress, qtyText, shopperLine, validateDisplayName, type Item } from '@/lib/logic';
import { Avatar } from './Avatar';
import { AvatarPicker } from './Onboarding';
import { Icon, Sheet, Spinner, Toast, type ToastData } from './ui';
import { ListTab } from './ListTab';
import { MineTab } from './MineTab';
import { FamilyTab } from './FamilyTab';
import { Tour, tourSteps } from './Tour';

export interface Ctx {
  me: string; hid: string; isAdmin: boolean;
  household: Household; members: Member[]; items: Item[]; trips: Trip[];
  person: (id: string | null) => Member | undefined;
  photos: Record<string, string>;
  shopping: boolean;
  toast: (t: ToastData) => void;
  reload: () => void;
  patchItem: (id: string, patch: Partial<Item>) => void;
  openItem: (item: Item) => void;
  setBought: (item: Item, bought: boolean) => void;
  setMissing: (item: Item) => void;
  remove: (item: Item) => void;
  onLeft: () => void;
}

type Tab = 'list' | 'mine' | 'family';
const shopKey = (hid: string) => 'sal.shopping.' + hid;

export function Home({ me, hid, onLeft }: { me: string; hid: string; onLeft: () => void }) {
  const [data, setData] = useState<{ household: Household | null; members: Member[]; items: Item[]; trips: Trip[] } | null>(null);
  const [tab, setTab] = useState<Tab>('list');
  const [toast, setToast] = useState<ToastData | null>(null);
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [shopping, setShopping] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  const [tour, setTour] = useState(false);
  const tourKey = 'sal.tour.' + me;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reloadNow = useCallback(async () => {
    try {
      const d = await loadHousehold(hid);
      setData(d);
    } catch (e) {
      if (!isNetworkError(e)) setToast({ text: errorText(e) });
    }
  }, [hid]);

  const reload = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(reloadNow, 150);
  }, [reloadNow]);

  // First load, live updates, and a safety refresh when the app comes back to the front.
  useEffect(() => {
    reloadNow();
    setShopping(localStorage.getItem(shopKey(hid)) !== null);
    const ch = supabase.channel('household:' + hid)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'items', filter: `household_id=eq.${hid}` }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'members', filter: `household_id=eq.${hid}` }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shopping_trips', filter: `household_id=eq.${hid}` }, reload)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles' }, reload)
      .subscribe();
    const onFront = () => { if (document.visibilityState === 'visible') { flush(); reload(); } };
    const flush = async () => { if (queued().length) { await flushQueue(); setPending(queued().length); reload(); } };
    const up = () => { setOnline(true); flush(); };
    const down = () => setOnline(false);
    setOnline(navigator.onLine); setPending(queued().length); flush();
    document.addEventListener('visibilitychange', onFront);
    window.addEventListener('online', up); window.addEventListener('offline', down);
    const poll = setInterval(() => { if (document.visibilityState === 'visible') reload(); }, 30000);
    return () => {
      supabase.removeChannel(ch);
      document.removeEventListener('visibilitychange', onFront);
      window.removeEventListener('online', up); window.removeEventListener('offline', down);
      clearInterval(poll);
    };
  }, [hid, reload, reloadNow]);

  // Signed links for photos on the list.
  useEffect(() => {
    const need = (data?.items ?? []).map((i) => i.photo_path).filter((p): p is string => !!p && !photos[p]);
    if (need.length) signedPhotoUrls(need).then((m) => setPhotos((old) => ({ ...old, ...m }))).catch(() => {});
  }, [data?.items, photos]);

  // Removed from the family by an admin, or the family is gone.
  useEffect(() => {
    if (data && (!data.household || !data.members.some((m) => m.user_id === me))) onLeft();
  }, [data, me, onLeft]);

  // My shopping trip ended on the server (3 hours idle): leave shopping mode here too.
  useEffect(() => {
    if (!data || !shopping) return;
    const since = Number(localStorage.getItem(shopKey(hid)) || 0);
    if (Date.now() - since > 60000 && !data.trips.some((t) => t.shopper === me)) {
      localStorage.removeItem(shopKey(hid)); setShopping(false);
    }
  }, [data, shopping, hid, me]);

  const patchItem = useCallback((id: string, patch: Partial<Item>) => {
    setData((d) => d && { ...d, items: d.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) });
  }, []);

  // Show the guide once, the first time someone reaches the list.
  useEffect(() => {
    if (data?.household && !localStorage.getItem(tourKey)) { setTab('list'); setTour(true); }
  }, [data?.household, tourKey]);
  const endTour = useCallback(() => { localStorage.setItem(tourKey, '1'); setTour(false); }, [tourKey]);

  const showToast = useCallback((t: ToastData) => setToast(t), []);
  const clearToast = useCallback(() => setToast(null), []);

  const ctx: Ctx | null = useMemo(() => {
    if (!data?.household) return null;
    const person = (id: string | null) => data.members.find((m) => m.user_id === id);
    const isAdmin = data.members.some((m) => m.user_id === me && m.role === 'admin');
    return {
      me, hid, isAdmin, household: data.household, members: data.members, items: data.items, trips: data.trips,
      person, photos, shopping, toast: showToast, reload, patchItem, onLeft,
      openItem: (i) => setOpenId(i.id),
      setBought: async (i, bought) => {
        patchItem(i.id, bought ? { bought_at: new Date().toISOString(), bought_by: me, missing_at: null } : { bought_at: null, bought_by: null });
        try {
          const r = await api.setBought(i.id, bought);
          if (r === 'already_bought') {
            const who = person(i.bought_by)?.name;
            showToast({ text: who && i.bought_by !== me ? `${who} כבר קנה/תה את ${i.name}.` : `${i.name} כבר מסומן כנקנה.` });
          }
        } catch (e) {
          if (isNetworkError(e)) { enqueue({ kind: 'bought', id: i.id, bought }); setPending(queued().length); return; }
          showToast({ text: errorText(e) });
        }
        reload();
      },
      setMissing: async (i) => {
        patchItem(i.id, { missing_at: new Date().toISOString() });
        const who = person(i.added_by);
        showToast({ text: who && who.user_id !== me ? `${who.name} יראה/תראה ש${i.name} לא היה במדף.` : `${i.name} נשאר ברשימה לפעם הבאה.` });
        try { await api.setMissing(i.id); }
        catch (e) {
          if (isNetworkError(e)) { enqueue({ kind: 'missing', id: i.id }); setPending(queued().length); return; }
          showToast({ text: errorText(e) });
        }
        reload();
      },
      remove: async (i) => {
        setOpenId(null);
        setData((d) => d && { ...d, items: d.items.filter((x) => x.id !== i.id) });
        try {
          await api.deleteItem(i.id);
          showToast({
            text: `${i.name} נמחק מהרשימה.`,
            action: { label: 'ביטול', run: async () => { try { await api.restoreItem(i.id); } catch (e) { showToast({ text: errorText(e) }); } reload(); } },
          });
        } catch (e) { showToast({ text: errorText(e) }); }
        reload();
      },
    };
  }, [data, me, hid, photos, shopping, showToast, reload, patchItem, onLeft]);

  if (!ctx) return <Spinner />;

  const meMember = ctx.person(me);
  const others = ctx.trips.filter((t) => t.shopper !== me).map((t) => ctx.person(t.shopper)).filter((m): m is Member => !!m);
  const p = progress(ctx.items);
  const openItem = openId ? ctx.items.find((i) => i.id === openId) : undefined;

  async function toggleShopping() {
    if (!shopping) {
      localStorage.setItem(shopKey(hid), String(Date.now()));
      setShopping(true); setTab('list');
      try { await api.startTrip(hid); } catch (e) { if (!isNetworkError(e)) showToast({ text: errorText(e) }); }
      reload();
    } else {
      const bought = ctx!.items.filter((i) => i.bought_at).length;
      const missing = ctx!.items.filter((i) => itemStatus(i) === 'missing').length;
      localStorage.removeItem(shopKey(hid));
      setShopping(false);
      try { await api.finishTrip(hid); showToast({ text: finishSummary(bought, missing), ms: 4000 }); }
      catch (e) { showToast({ text: errorText(e) }); }
      reload();
    }
  }

  const titles: Record<Tab, string> = { list: shopping ? 'בסופר' : 'הרשימה', mine: 'הבקשות שלי', family: 'המשפחה' };

  return (
    <div className={'shell' + (shopping && tab === 'list' ? ' shopping' : '')}>
      {(!online || pending > 0) && (
        <div className="offline" role="status">
          {!online ? 'אין חיבור. אפשר להמשיך לסמן, והכל יישלח כשהחיבור יחזור.' : `שולחים ${pending} שינויים שנשמרו בטלפון...`}
        </div>
      )}
      <header className={'header' + (shopping && tab === 'list' ? ' shopping' : '')}>
        <div className="stack" style={{ gap: 2 }}>
          <span className="sub">{ctx.household.name}</span>
          <span className="title">{titles[tab]}</span>
        </div>
        <div className="row" style={{ gap: 10 }}>
          {tab === 'list' && (
            <button type="button" className="shop-btn" data-tour="shop" onClick={toggleShopping} aria-pressed={shopping}>
              <Icon.Cart />{shopping ? 'סיימתי' : 'אני בסופר'}
            </button>
          )}
          <button type="button" className="avatar-btn" data-tour="me" onClick={() => setProfileOpen(true)} aria-label="הפרופיל שלי">
            <Avatar kind={meMember?.avatar ?? 'fox'} size={44} />
          </button>
        </div>
      </header>
      {shopping && tab === 'list' && (
        <div className="progress">
          <div className="row" style={{ justifyContent: 'space-between', fontSize: 14 }}>
            <span>{p.done === p.total && p.total > 0 ? 'הכל בעגלה!' : (p.total - p.done === 1 ? 'נשאר פריט אחד' : `נשארו ${p.total - p.done} פריטים`)}</span>
            <span style={{ opacity: .85 }}>{p.done} מתוך {p.total}</span>
          </div>
          <div className="progress-bar" role="progressbar" aria-valuenow={p.pct} aria-valuemin={0} aria-valuemax={100}>
            <div style={{ width: p.pct + '%' }} />
          </div>
        </div>
      )}

      <main className="content">
        {others.length > 0 && !shopping && (
          <div className="banner">
            <Avatar kind={others[0].avatar} size={32} />
            <span>{shopperLine(others)}. מה שתוסיפו עכשיו יופיע אצלו/ה מיד.</span>
            <span className="pulse" aria-hidden="true" />
          </div>
        )}
        {tab === 'list' && <ListTab ctx={ctx} onPhoto={setLightbox} />}
        {tab === 'mine' && <MineTab ctx={ctx} />}
        {tab === 'family' && <FamilyTab ctx={ctx} />}
        {tab === 'list' && shopping && (
          <button type="button" className="btn btn-dark" onClick={toggleShopping}>סיימתי לקנות</button>
        )}
      </main>

      <Toast toast={toast} onDone={clearToast} />

      <nav className="tabs" aria-label="ניווט">
        <div className="tabs-inner">
          {([['list', 'הרשימה', <Icon.List key="l" />], ['mine', 'שלי', <Icon.Person key="m" />], ['family', 'המשפחה', <Icon.Home key="f" />]] as const).map(([id, label, icon]) => (
            <button key={id} type="button" className="tab" data-tour={'tab-' + id} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
              {icon}<span>{label}</span>
            </button>
          ))}
        </div>
      </nav>

      {openItem && <ItemSheet ctx={ctx} item={openItem} onClose={() => setOpenId(null)} onPhoto={setLightbox} />}
      {profileOpen && meMember && (
        <ProfileSheet me={me} member={meMember} onClose={() => setProfileOpen(false)} onSaved={() => { setProfileOpen(false); reload(); }}
          onGuide={() => { setProfileOpen(false); setTab('list'); setTour(true); }} />
      )}
      {tour && !openItem && !profileOpen && <Tour steps={tourSteps(ctx.isAdmin)} onDone={endTour} />}
      {lightbox && (
        <button type="button" className="lightbox" onClick={() => setLightbox(null)} aria-label="סגירת תמונה">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lightbox} alt="" />
        </button>
      )}
    </div>
  );
}

function ItemSheet({ ctx, item, onClose, onPhoto }: { ctx: Ctx; item: Item; onClose: () => void; onPhoto: (u: string) => void }) {
  const by = ctx.person(item.added_by);
  const buyer = ctx.person(item.bought_by);
  const mine = canManage(item, ctx.me, ctx.isAdmin);
  const st = itemStatus(item);
  const photo = item.photo_path ? ctx.photos[item.photo_path] : undefined;
  return (
    <Sheet title={item.name + (qtyText(item.qty) ? ' ' + qtyText(item.qty) : '')} onClose={onClose}>
      <div className="row">
        <Avatar kind={by?.avatar ?? 'fox'} size={32} />
        <span className="small" style={{ fontSize: 15 }}>
          {by ? `ביקש/ה: ${by.name}` : 'נוסף על ידי מי שכבר לא במשפחה'}
          {st === 'bought' && (buyer ? ` · נקנה על ידי ${buyer.name}` : ' · נקנה')}
          {st === 'missing' && ' · לא היה במדף'}
        </span>
      </div>
      {item.note && <p className="small" style={{ margin: 0 }}>{item.note}</p>}
      {photo && (
        <button type="button" style={{ border: 0, padding: 0, background: 'none' }} onClick={() => onPhoto(photo)} aria-label="הגדלת התמונה">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo} alt={'תמונה של ' + item.name} style={{ width: '100%', maxHeight: 220, objectFit: 'cover', borderRadius: 14 }} />
        </button>
      )}
      <div className="stack">
        {st !== 'bought' && <button type="button" className="btn btn-primary" onClick={() => { ctx.setBought(item, true); onClose(); }}>סימון שנקנה</button>}
        {st === 'bought' && <button type="button" className="btn btn-outline" onClick={() => { ctx.setBought(item, false); onClose(); }}>החזרה לרשימה</button>}
        {st === 'open' && <button type="button" className="btn btn-outline" onClick={() => { ctx.setMissing(item); onClose(); }}>לא היה במדף</button>}
        {mine && st !== 'bought' && (
          <button type="button" className="btn btn-outline" onClick={async () => {
            ctx.patchItem(item.id, { urgent: !item.urgent }); onClose();
            try { await api.setUrgent(item.id, !item.urgent); } catch (e) { ctx.toast({ text: errorText(e) }); }
            ctx.reload();
          }}>{item.urgent ? 'ביטול סימון דחוף' : 'סימון כדחוף'}</button>
        )}
        {mine
          ? <button type="button" className="btn btn-danger" onClick={() => ctx.remove(item)}>מחיקה מהרשימה</button>
          : <p className="small" style={{ margin: 0, textAlign: 'center' }}>רק {by?.name ?? 'מי שהוסיף'} או מנהלי המשפחה יכולים למחוק את הפריט.</p>}
      </div>
    </Sheet>
  );
}

function ProfileSheet({ me, member, onClose, onSaved, onGuide }: { me: string; member: Member; onClose: () => void; onSaved: () => void; onGuide: () => void }) {
  const [name, setName] = useState(member.name);
  const [avatar, setAvatar] = useState(member.avatar);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    const v = validateDisplayName(name);
    if (!v.ok) { setErr(v.error); return; }
    setBusy(true);
    try { await saveProfile(me, v.name, avatar); onSaved(); } catch (e) { setErr(errorText(e)); setBusy(false); }
  }
  return (
    <Sheet title="הפרופיל שלי" onClose={onClose}>
      <div className="field">
        <label htmlFor="pname">השם שיופיע למשפחה</label>
        <input id="pname" className="input" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
      </div>
      <AvatarPicker value={avatar} onChange={setAvatar} />
      {err && <p className="error" role="alert">{err}</p>}
      <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>{busy ? 'שומרים...' : 'שמירה'}</button>
      <button type="button" className="btn btn-outline" onClick={onGuide}>איך משתמשים? מדריך קצר</button>
      <button type="button" className="btn btn-link" onClick={() => supabase.auth.signOut()}>יציאה מהחשבון</button>
    </Sheet>
  );
}
