'use client';
import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Avatar } from './Avatar';
import { Icon, Logo } from './ui';

// Turn on after enabling the Google provider in Supabase (Authentication > Providers).
const GOOGLE_ON = process.env.NEXT_PUBLIC_GOOGLE_LOGIN === '1';

export function Welcome({ invited }: { invited: boolean }) {
  const [mode, setMode] = useState<'start' | 'email' | 'code'>('start');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const back = typeof window !== 'undefined' ? window.location.href.split('#')[0] : undefined;

  async function google() {
    setErr('');
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: back } });
    if (error) setErr('הכניסה עם Google עוד לא זמינה. אפשר להיכנס עם אימייל.');
  }

  async function sendEmail(e: React.FormEvent) {
    e.preventDefault();
    const v = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { setErr('נראה שחסר משהו בכתובת. בדקו ונסו שוב.'); return; }
    setBusy(true); setErr('');
    const { error } = await supabase.auth.signInWithOtp({ email: v, options: { emailRedirectTo: back } });
    setBusy(false);
    if (error) {
      setErr(/rate|seconds/i.test(error.message) ? 'שלחנו כבר מייל לפני רגע. חכו דקה ונסו שוב.' : 'לא הצלחנו לשלוח מייל. נסו שוב בעוד רגע.');
      return;
    }
    setMode('code');
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr('');
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' });
    setBusy(false);
    if (error) setErr('הקוד לא נכון או שפג תוקפו. בדקו את המייל האחרון ששלחנו.');
  }

  if (mode === 'email') {
    return (
      <form className="screen" onSubmit={sendEmail}>
        <Logo />
        <h1 style={{ marginTop: 24 }}>כניסה עם אימייל</h1>
        <p className="lead">נשלח לך קוד וקישור. אין צורך בסיסמה.</p>
        <div className="field">
          <label htmlFor="email">האימייל שלך</label>
          <input id="email" className="input" type="email" inputMode="email" autoComplete="email" dir="ltr"
            value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        </div>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="stack push">
          <button className="btn btn-primary" disabled={busy}>{busy ? 'שולחים...' : 'שליחת קוד'}</button>
          <button type="button" className="btn btn-link" onClick={() => { setMode('start'); setErr(''); }}>חזרה</button>
        </div>
      </form>
    );
  }

  if (mode === 'code') {
    return (
      <form className="screen" onSubmit={verify}>
        <Logo />
        <h1 style={{ marginTop: 24 }}>בדקו את המייל</h1>
        <p className="lead">שלחנו קוד ל־<span dir="ltr">{email.trim()}</span>. אפשר להקליד אותו כאן, או ללחוץ על הקישור שבמייל.</p>
        <div className="field">
          <label htmlFor="code">הקוד מהמייל</label>
          <input id="code" className="input code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={10}
            value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
        </div>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="stack push">
          <button className="btn btn-primary" disabled={busy || code.length < 6}>{busy ? 'בודקים...' : 'כניסה'}</button>
          <button type="button" className="btn btn-link" onClick={() => { setMode('email'); setCode(''); setErr(''); }}>שליחה לכתובת אחרת</button>
        </div>
      </form>
    );
  }

  return (
    <div className="screen">
      <Logo />
      <div className="row" style={{ marginTop: 32 }}>
        {['fox', 'panda', 'frog', 'dog'].map((k) => <Avatar key={k} kind={k} size={64} />)}
      </div>
      {invited && <span className="eyebrow">קיבלת הזמנה למשפחה</span>}
      <h1>רשימה אחת לכל הבית</h1>
      <p className="lead">
        {invited ? 'נכנסים עם החשבון שלך, ומיד אחר כך מצטרפים לרשימה של המשפחה.' : 'כל אחד מוסיף מה שחסר. מי שבסופר מסמן מה קנה. וכולם רואים מה כבר בבית.'}
      </p>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="stack push">
        {GOOGLE_ON && <button type="button" className="btn btn-outline" onClick={google}><Icon.Google />המשך עם Google</button>}
        <button type="button" className={GOOGLE_ON ? 'btn btn-dark' : 'btn btn-primary'} onClick={() => setMode('email')}>כניסה עם אימייל</button>
      </div>
    </div>
  );
}
