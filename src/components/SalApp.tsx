'use client';
import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { myHouseholds } from '@/lib/api';
import { errorText } from '@/lib/logic';
import { Welcome } from './Auth';
import { CreateHousehold, InviteScreen, ProfileSetup } from './Onboarding';
import { Home } from './Home';
import { Spinner } from './ui';

const INVITE_KEY = 'sal.invite';
const HH_KEY = 'sal.household';

type Step =
  | { s: 'loading' }
  | { s: 'invite'; token: string }
  | { s: 'profile'; then: 'create' | 'home'; hid?: string }
  | { s: 'create' }
  | { s: 'home'; hid: string }
  | { s: 'error'; text: string };

export function SalApp({ inviteToken }: { inviteToken?: string }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [step, setStep] = useState<Step>({ s: 'loading' });

  useEffect(() => {
    if (inviteToken) localStorage.setItem(INVITE_KEY, inviteToken);
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, [inviteToken]);

  const me = session?.user.id;

  const route = useCallback(async () => {
    if (!me) return;
    setStep({ s: 'loading' });
    const token = localStorage.getItem(INVITE_KEY);
    if (token) { setStep({ s: 'invite', token }); return; }
    try {
      const hids = await myHouseholds(me);
      if (!hids.length) { setStep({ s: 'profile', then: 'create' }); return; }
      const saved = localStorage.getItem(HH_KEY);
      setStep({ s: 'home', hid: saved && hids.includes(saved) ? saved : hids[0] });
    } catch (e) {
      setStep({ s: 'error', text: errorText(e) });
    }
  }, [me]);

  useEffect(() => { route(); }, [route]);

  const finishInvite = useCallback(() => {
    localStorage.removeItem(INVITE_KEY);
    if (window.location.pathname !== '/') window.history.replaceState(null, '', '/');
  }, []);

  const goHome = useCallback((hid: string) => {
    localStorage.setItem(HH_KEY, hid);
    setStep({ s: 'home', hid });
  }, []);

  const onLeft = useCallback(() => { localStorage.removeItem(HH_KEY); route(); }, [route]);

  if (session === undefined) return <div className="shell"><Spinner /></div>;
  if (!session || !me) return <div className="shell"><Welcome invited={!!inviteToken || (typeof window !== 'undefined' && !!localStorage.getItem(INVITE_KEY))} /></div>;

  switch (step.s) {
    case 'loading':
      return <div className="shell"><Spinner /></div>;
    case 'error':
      return (
        <div className="shell"><div className="screen center">
          <h2>{step.text}</h2>
          <button type="button" className="btn btn-primary" onClick={route}>לנסות שוב</button>
        </div></div>
      );
    case 'invite':
      return (
        <div className="shell">
          <InviteScreen token={step.token}
            onJoined={(hid) => { finishInvite(); localStorage.setItem(HH_KEY, hid); setStep({ s: 'profile', then: 'home', hid }); }}
            onSkip={() => { finishInvite(); route(); }} />
        </div>
      );
    case 'profile':
      return (
        <div className="shell">
          <ProfileSetup me={me} cta={step.then === 'home' ? 'כניסה לרשימה' : 'המשך'}
            onDone={() => (step.then === 'home' && step.hid ? goHome(step.hid) : setStep({ s: 'create' }))} />
        </div>
      );
    case 'create':
      return <div className="shell"><CreateHousehold onCreated={goHome} /></div>;
    case 'home':
      return <Home key={step.hid} me={me} hid={step.hid} onLeft={onLeft} />;
  }
}
