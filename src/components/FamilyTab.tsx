'use client';
import { useState } from 'react';
import { api, type Member } from '@/lib/api';
import { errorText, inviteUrl } from '@/lib/logic';
import { Avatar } from './Avatar';
import type { Ctx } from './Home';
import { Sheet } from './ui';

export function FamilyTab({ ctx }: { ctx: Ctx }) {
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pick, setPick] = useState<Member | null>(null);
  const [leaving, setLeaving] = useState(false);

  async function makeLink() {
    setBusy(true);
    try { setLink(inviteUrl(window.location.origin, await api.createInvite(ctx.hid))); }
    catch (e) { ctx.toast({ text: errorText(e) }); }
    setBusy(false);
  }

  async function copy() {
    if (!link) return;
    try { await navigator.clipboard.writeText(link); }
    catch {
      // Older browsers: select a hidden field and copy from it.
      const t = document.createElement('textarea');
      t.value = link; t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove();
    }
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  }

  async function share() {
    if (!link) return;
    const text = `הצטרפו לרשימת הקניות של ${ctx.household.name}`;
    try { await navigator.share({ title: 'סל', text, url: link }); } catch { /* closed */ }
  }

  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  async function act(fn: () => Promise<void>, ok: string) {
    setPick(null);
    try { await fn(); ctx.toast({ text: ok }); } catch (e) { ctx.toast({ text: errorText(e) }); }
    ctx.reload();
  }

  return (
    <>
      {ctx.isAdmin ? (
        <div className="card card-pad">
          <b style={{ fontSize: 16 }}>הזמנה ל{ctx.household.name}</b>
          <span className="small" style={{ fontSize: 14, lineHeight: 1.5 }}>שולחים את הקישור בוואטסאפ. מי שנכנס דרכו מצטרף אחרי שנכנס עם החשבון שלו.</span>
          {link ? (
            <>
              <div className="link-box">
                <span>{link.replace(/^https?:\/\//, '')}</span>
              </div>
              <div className="row">
                <button type="button" className="btn btn-outline btn-sm" style={{ flex: 1 }} onClick={copy} aria-live="polite">{copied ? 'הועתק ✓' : 'העתקת הקישור'}</button>
                <a className="btn btn-outline btn-sm" style={{ flex: 1, textDecoration: 'none' }} target="_blank" rel="noopener noreferrer"
                  href={'https://wa.me/?text=' + encodeURIComponent(`הצטרפו לרשימת הקניות של ${ctx.household.name}: ${link}`)}>וואטסאפ</a>
                {canShare && <button type="button" className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={share}>שיתוף</button>}
              </div>
              <span className="small" style={{ fontSize: 12 }}>בתוקף 7 ימים · אפשר ליצור קישור חדש בכל רגע</span>
            </>
          ) : (
            <button type="button" className="btn btn-primary btn-sm" onClick={makeLink} disabled={busy}>{busy ? 'יוצרים...' : 'יצירת קישור הזמנה'}</button>
          )}
        </div>
      ) : (
        <div className="card card-pad">
          <span className="small" style={{ fontSize: 14 }}>רוצים להוסיף מישהו? בקשו ממנהל המשפחה קישור הזמנה.</span>
        </div>
      )}

      <div className="group-list">
        {ctx.members.map((m) => (
          <div key={m.user_id} className="item">
            <Avatar kind={m.avatar} size={40} />
            <div className="item-main">
              <span className="item-name">{m.name}{m.user_id === ctx.me && <span className="qty">(זה את/ה)</span>}</span>
              <span className="item-sub">{m.role === 'admin' ? 'מנהל/ת' : 'בן/בת משפחה'}</span>
            </div>
            {ctx.isAdmin && m.user_id !== ctx.me && (
              <button type="button" className="more" aria-label={'אפשרויות עבור ' + m.name} onClick={() => setPick(m)}>⋯</button>
            )}
          </div>
        ))}
      </div>

      <button type="button" className="btn btn-link" onClick={() => setLeaving(true)}>יציאה מהמשפחה</button>

      {pick && (
        <Sheet title={pick.name} onClose={() => setPick(null)}>
          {pick.role === 'member'
            ? <button type="button" className="btn btn-outline" onClick={() => act(() => api.setRole(ctx.hid, pick.user_id, 'admin'), `${pick.name} מנהל/ת עכשיו.`)}>הפיכה למנהל/ת</button>
            : <button type="button" className="btn btn-outline" onClick={() => act(() => api.setRole(ctx.hid, pick.user_id, 'member'), `${pick.name} כבר לא מנהל/ת.`)}>ביטול הרשאת מנהל</button>}
          <span className="small">מנהלים יכולים למחוק כל פריט, לנקות את הרשימה ולהזמין אנשים.</span>
          <button type="button" className="btn btn-danger" onClick={() => act(() => api.removeMember(ctx.hid, pick.user_id), `${pick.name} הוסר/ה מהמשפחה.`)}>הסרה מהמשפחה</button>
        </Sheet>
      )}
      {leaving && (
        <Sheet title={`לצאת מ${ctx.household.name}?`} onClose={() => setLeaving(false)}>
          <span className="small" style={{ fontSize: 15 }}>לא תראו יותר את הרשימה. הפריטים שהוספתם יישארו בה. כדי לחזור תצטרכו קישור הזמנה חדש.</span>
          <button type="button" className="btn btn-danger" onClick={async () => {
            setLeaving(false);
            try { await api.removeMember(ctx.hid, ctx.me); ctx.onLeft(); } catch (e) { ctx.toast({ text: errorText(e) }); }
          }}>יציאה מהמשפחה</button>
          <button type="button" className="btn btn-link" onClick={() => setLeaving(false)}>להישאר</button>
        </Sheet>
      )}
    </>
  );
}
