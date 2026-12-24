'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, enqueue, historyNames, isNetworkError, uploadPhoto } from '@/lib/api';
import { categoryName, clampQty, errorText, groupItems, guessCategory, itemStatus, normalizeName, qtyText, validateItemName, type Item } from '@/lib/logic';
import { Avatar } from './Avatar';
import type { Ctx } from './Home';
import { Icon, Sheet } from './ui';

const DEFAULT_STAPLES = ['חלב', 'לחם', 'ביצים', 'מלפפונים', 'עגבניות', 'קוטג׳'];

export function ListTab({ ctx, onPhoto }: { ctx: Ctx; onPhoto: (url: string) => void }) {
  const groups = useMemo(() => groupItems(ctx.items), [ctx.items]);
  const anyBought = ctx.items.some((i) => i.bought_at);
  return (
    <>
      {!ctx.shopping && <AddForm ctx={ctx} />}
      {groups.length === 0 && (
        <div className="empty">
          <b>{ctx.shopping ? 'אין מה לקנות כרגע' : 'הרשימה ריקה'}</b>
          <span>{ctx.shopping ? 'כל מה שיוסיפו בבית יופיע כאן מיד.' : 'מה חסר בבית? כתבו למעלה, וכל המשפחה תראה.'}</span>
        </div>
      )}
      {groups.map((g) => (
        <section key={g.id} className="group" aria-label={g.name}>
          <div className="group-head"><b>{g.name}</b><span>{g.open === 0 ? 'הכל נקנה' : `${g.open} לקנות`}</span></div>
          <div className="group-list">
            {g.items.map((i) => <Row key={i.id} ctx={ctx} item={i} onPhoto={onPhoto} first={g === groups[0] && i === g.items[0]} />)}
          </div>
        </section>
      ))}
      {ctx.isAdmin && anyBought && !ctx.shopping && (
        <button type="button" className="btn btn-link" onClick={async () => {
          try { const n = await api.clearBought(ctx.hid); ctx.toast({ text: n === 1 ? 'פריט אחד עבר להיסטוריה.' : `${n} פריטים עברו להיסטוריה.` }); }
          catch (e) { ctx.toast({ text: errorText(e) }); }
          ctx.reload();
        }}>ניקוי פריטים שנקנו</button>
      )}
    </>
  );
}

function Row({ ctx, item, onPhoto, first }: { ctx: Ctx; item: Item; onPhoto: (url: string) => void; first?: boolean }) {
  const st = itemStatus(item);
  const by = ctx.person(item.added_by);
  const buyer = ctx.person(item.bought_by);
  const photo = item.photo_path ? ctx.photos[item.photo_path] : undefined;
  let sub = item.note ?? '';
  if (st === 'bought') sub = buyer ? `נקנה על ידי ${buyer.name}` : 'נקנה';
  return (
    <div className={'item' + (st === 'bought' ? ' bought' : '')} data-tour={first ? 'item' : undefined}>
      <button type="button" className={'check' + (st === 'bought' ? ' on' : '')} aria-pressed={st === 'bought'}
        aria-label={(st === 'bought' ? 'ביטול סימון: ' : 'סימון שנקנה: ') + item.name}
        onClick={() => ctx.setBought(item, st !== 'bought')}>
        <span className="ring" aria-hidden="true">{st === 'bought' && <Icon.Check />}</span>
      </button>
      {item.photo_path && (
        photo
          // eslint-disable-next-line @next/next/no-img-element
          ? <button type="button" className="thumb" onClick={() => onPhoto(photo)} aria-label={'תמונה של ' + item.name}><img src={photo} alt="" className="thumb" /></button>
          : <span className="thumb" aria-hidden="true" />
      )}
      <button type="button" className="item-main" style={{ border: 0, background: 'none', padding: 0, textAlign: 'start' }} onClick={() => ctx.openItem(item)}>
        <span className="item-name">
          {item.name}
          {qtyText(item.qty) && <span className="qty">{qtyText(item.qty)}</span>}
          {item.urgent && st !== 'bought' && <span className="tag tag-red">דחוף</span>}
          {st === 'missing' && <span className="tag tag-amber">לא היה במדף</span>}
        </span>
        {sub && <span className="item-sub">{sub}</span>}
      </button>
      {ctx.shopping && st === 'open' && (
        <button type="button" className="missing-btn" onClick={() => ctx.setMissing(item)}>אין במדף</button>
      )}
      <div className="by" title={by ? 'ביקש/ה: ' + by.name : undefined}>
        <Avatar kind={by?.avatar ?? 'fox'} size={28} title={by?.name} />
        <span>{by?.name ?? ''}</span>
      </div>
    </div>
  );
}

function AddForm({ ctx }: { ctx: Ctx }) {
  const [draft, setDraft] = useState('');
  const [qty, setQty] = useState(1);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dup, setDup] = useState<{ existing: Item; name: string; op: string; photo: string | null } | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { historyNames(ctx.hid).then(setHistory).catch(() => {}); }, [ctx.hid]);
  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const u = URL.createObjectURL(file); setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const staples = useMemo(() => {
    const open = new Set(ctx.items.filter((i) => !i.bought_at).map((i) => normalizeName(i.name)));
    const count = new Map<string, { name: string; n: number }>();
    for (const n of history) {
      const k = normalizeName(n);
      const c = count.get(k); count.set(k, { name: c?.name ?? n, n: (c?.n ?? 0) + 1 });
    }
    const fromHistory = [...count.values()].sort((a, b) => b.n - a.n).map((x) => x.name);
    const names = [...fromHistory, ...DEFAULT_STAPLES];
    const seen = new Set<string>();
    return names.filter((n) => { const k = normalizeName(n); if (open.has(k) || seen.has(k)) return false; seen.add(k); return true; }).slice(0, 6);
  }, [history, ctx.items]);

  function reset() { setDraft(''); setQty(1); setFile(null); if (fileRef.current) fileRef.current.value = ''; }

  async function send(name: string, q: number, mode: 'auto' | 'merge' | 'separate', op: string, photo: string | null) {
    const args = { hid: ctx.hid, name, qty: q, category: guessCategory(name), photo, op, mode };
    try {
      const r = await api.addItem(args);
      if (r.status === 'exists') { setDup({ existing: r.item, name, op, photo }); return; }
      setDup(null); reset();
      ctx.toast({
        text: r.status === 'merged'
          ? `עודכן: ${r.item.name} ${qtyText(r.item.qty) || '×1'}.`
          : `נוסף ל${categoryName(r.item.category)}. כל המשפחה כבר רואה.`,
      });
      ctx.reload();
    } catch (e) {
      if (isNetworkError(e)) {
        enqueue({ kind: 'add', args: { ...args, mode: mode === 'auto' ? 'separate' : mode } });
        reset(); setDup(null);
        ctx.toast({ text: 'אין חיבור. שמרנו בטלפון ונשלח כשהחיבור יחזור.' });
        return;
      }
      ctx.toast({ text: errorText(e) });
    }
  }

  async function submit(nameRaw: string, q = qty) {
    const v = validateItemName(nameRaw);
    if (!v.ok) { ctx.toast({ text: v.error }); inputRef.current?.focus(); return; }
    setBusy(true);
    try {
      let photo: string | null = null;
      if (file) {
        try { photo = await uploadPhoto(ctx.hid, file); }
        catch { ctx.toast({ text: 'לא הצלחנו להעלות את התמונה. הפריט נוסף בלעדיה.' }); }
      }
      await send(v.name, clampQty(q), 'auto', crypto.randomUUID(), photo);
    } finally { setBusy(false); }
  }

  const who = dup ? ctx.person(dup.existing.added_by) : undefined;

  return (
    <>
      <form className="add" data-tour="add" onSubmit={(e) => { e.preventDefault(); submit(draft); }}>
        <label htmlFor="add" className="sr-only">מה צריך לקנות?</label>
        <input id="add" ref={inputRef} className="add-input" value={draft} maxLength={80} enterKeyHint="send"
          onChange={(e) => setDraft(e.target.value)} placeholder="מה חסר בבית?" autoComplete="off" />
        <div className="row">
          <div className="stepper" role="group" aria-label="כמות">
            <button type="button" onClick={() => setQty((q) => clampQty(q + 1))} aria-label="להגדיל כמות">+</button>
            <span aria-live="polite">{qty}</span>
            <button type="button" onClick={() => setQty((q) => clampQty(q - 1))} aria-label="להקטין כמות">−</button>
          </div>
          <button type="button" className={'chip-btn' + (file ? ' on' : '')} onClick={() => (file ? setFile(null) : fileRef.current?.click())} aria-pressed={!!file}>
            {preview
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={preview} alt="" style={{ width: 24, height: 24, borderRadius: 6, objectFit: 'cover' }} />
              : <Icon.Camera />}
            {file ? 'הסרת תמונה' : 'תמונה'}
          </button>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <button className="add-go" disabled={busy}>{busy ? 'מוסיפים...' : 'הוספה'}</button>
        </div>
      </form>
      {staples.length > 0 && (
        <div className="staples" data-tour="staples" aria-label="הוספה מהירה">
          {staples.map((n) => (
            <button key={n} type="button" className="staple" disabled={busy} onClick={() => submit(n, 1)}>+ {n}</button>
          ))}
        </div>
      )}
      {dup && (
        <Sheet title={`${dup.existing.name} כבר ברשימה`} onClose={() => setDup(null)}>
          <p className="small" style={{ margin: 0, fontSize: 15 }}>
            {who ? `${who.user_id === ctx.me ? 'הוספת' : who.name + ' הוסיף/ה'} את זה` : 'מישהו הוסיף את זה'}
            {dup.existing.qty > 1 ? ` בכמות ${dup.existing.qty}.` : '.'}
          </p>
          <button type="button" className="btn btn-primary" onClick={() => send(dup.name, clampQty(qty), 'merge', dup.op, dup.photo)}>
            להגדיל ל־{Math.min(999, dup.existing.qty + clampQty(qty))}
          </button>
          <button type="button" className="btn btn-outline" onClick={() => send(dup.name, clampQty(qty), 'separate', dup.op, dup.photo)}>להוסיף שורה נפרדת</button>
          <button type="button" className="btn btn-link" onClick={() => { setDup(null); reset(); }}>לא צריך, זה מספיק</button>
        </Sheet>
      )}
    </>
  );
}
