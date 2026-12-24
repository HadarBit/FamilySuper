'use client';
import { useEffect, useState } from 'react';
import { AVATARS, errorText, validateDisplayName } from '@/lib/logic';
import { api, getProfile, saveProfile, type InvitePreview } from '@/lib/api';
import { Avatar } from './Avatar';
import { Spinner } from './ui';

export function AvatarPicker({ value, onChange }: { value: string; onChange: (k: string) => void }) {
  return (
    <div className="avatar-grid" role="radiogroup" aria-label="בחירת דמות">
      {AVATARS.map((a) => (
        <button key={a.kind} type="button" role="radio" className="avatar-pick" aria-checked={value === a.kind}
          aria-label={a.label} onClick={() => onChange(a.kind)}>
          <Avatar kind={a.kind} size={58} />
        </button>
      ))}
    </div>
  );
}

export function ProfileSetup({ me, cta, onDone }: { me: string; cta: string; onDone: () => void }) {
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState('fox');
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    getProfile(me).then((p) => {
      if (p) { setName(p.display_name); setAvatar(p.avatar); }
      setLoaded(true);
    }).catch(() => setLoaded(true));
  }, [me]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const v = validateDisplayName(name);
    if (!v.ok) { setErr(v.error); return; }
    setBusy(true); setErr('');
    try { await saveProfile(me, v.name, avatar); onDone(); }
    catch (x) { setErr(errorText(x)); setBusy(false); }
  }

  if (!loaded) return <Spinner />;
  return (
    <form className="screen" onSubmit={submit}>
      <div className="stack" style={{ alignItems: 'center' }}>
        <Avatar kind={avatar} size={112} />
        <h2 style={{ fontSize: 26 }}>איך יכירו אותך ברשימה?</h2>
      </div>
      <div className="field">
        <label htmlFor="name">השם שיופיע למשפחה</label>
        <input id="name" className="input" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} placeholder="למשל: אמא, יואב, סבתא רחל" />
      </div>
      <div className="field">
        <span style={{ fontSize: 14, fontWeight: 500, color: "var(--ink-2)" }}>בחירת דמות</span>
        <AvatarPicker value={avatar} onChange={setAvatar} />
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <button className="btn btn-primary push" disabled={busy}>{busy ? 'שומרים...' : cta}</button>
    </form>
  );
}

export function CreateHousehold({ onCreated }: { onCreated: (hid: string) => void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const v = name.trim();
    if (!v) { setErr('תנו שם לבית, למשל ״בית ביטן״.'); return; }
    if (v.length > 40) { setErr('עד 40 תווים.'); return; }
    setBusy(true); setErr('');
    try { onCreated(await api.createHousehold(v)); }
    catch (x) { setErr(errorText(x)); setBusy(false); }
  }
  return (
    <form className="screen" onSubmit={submit}>
      <span className="eyebrow">עוד צעד אחד</span>
      <h1>איך קוראים לבית?</h1>
      <p className="lead">השם יופיע בראש הרשימה ובהזמנה שתשלחו לשאר המשפחה.</p>
      <div className="field">
        <label htmlFor="hname">שם הבית</label>
        <input id="hname" className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="בית ביטן" autoFocus />
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="stack push">
        <button className="btn btn-primary" disabled={busy}>{busy ? 'יוצרים...' : 'יצירת הרשימה'}</button>
        <p className="small" style={{ textAlign: 'center', margin: 0 }}>קיבלתם הזמנה ממישהו במשפחה? פתחו את הקישור שהוא שלח, והרשימה תופיע.</p>
      </div>
    </form>
  );
}

function expiryText(iso: string) {
  return 'ההזמנה בתוקף עד ' + new Date(iso).toLocaleDateString('he-IL', { day: 'numeric', month: 'long' });
}

export function InviteScreen({ token, onJoined, onSkip }: { token: string; onJoined: (hid: string) => void; onSkip: () => void }) {
  const [p, setP] = useState<InvitePreview | null | undefined>(undefined);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.invitePreview(token).then(setP).catch((x) => { setErr(errorText(x)); setP(null); });
  }, [token]);

  async function join() {
    setBusy(true); setErr('');
    try {
      const hid = await api.acceptInvite(token);
      if (!hid) { setP(null); setBusy(false); return; }
      onJoined(hid);
    } catch (x) { setErr(errorText(x)); setBusy(false); }
  }

  if (p === undefined) return <Spinner label="בודקים את ההזמנה..." />;
  if (p === null) {
    return (
      <div className="screen">
        <span className="eyebrow">ההזמנה לא עובדת</span>
        <h1>הקישור לא תקין או שפג תוקפו</h1>
        <p className="lead">{err || 'קישורי הזמנה תקפים 7 ימים. בקשו ממנהל המשפחה לשלוח קישור חדש.'}</p>
        <button type="button" className="btn btn-outline push" onClick={onSkip}>להמשיך בלי הזמנה</button>
      </div>
    );
  }
  if (p.already_member) {
    return (
      <div className="screen">
        <h1>כבר הצטרפת ל״{p.name}״</h1>
        <button type="button" className="btn btn-primary push" onClick={() => onJoined(p.household_id)}>לרשימה</button>
      </div>
    );
  }
  return (
    <div className="screen">
      <span className="eyebrow">קיבלת הזמנה</span>
      <h1>{p.inviter ? `${p.inviter} הזמין/ה אותך להצטרף ל״${p.name}״` : `הוזמנת להצטרף ל״${p.name}״`}</h1>
      <div className="card card-pad">
        <div className="avatar-row">{p.avatars.slice(0, 8).map((a, i) => <Avatar key={i} kind={a} size={48} />)}</div>
        <span className="small" style={{ fontSize: 15, lineHeight: 1.5 }}>
          {p.member_count === 1 ? 'בן משפחה אחד כבר ברשימה.' : `${p.member_count} בני משפחה כבר ברשימה.`} אחרי ההצטרפות תראו את הרשימה המשותפת ותוכלו להוסיף לה.
        </span>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="stack push">
        <button type="button" className="btn btn-primary" onClick={join} disabled={busy}>{busy ? 'מצטרפים...' : `הצטרפות ל${p.name}`}</button>
        <span className="small" style={{ textAlign: 'center' }}>{expiryText(p.expires_at)}</span>
      </div>
    </div>
  );
}
