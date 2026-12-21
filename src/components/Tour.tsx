'use client';
import { useCallback, useEffect, useLayoutEffect, useState } from 'react';

export interface TourStep { target: string; title: string; text: string }

// First-run guide: dims the screen, lights up one control at a time and says
// what it does. Steps whose control is not on screen are skipped.
export function Tour({ steps, onDone }: { steps: TourStep[]; onDone: () => void }) {
  const [k, setK] = useState(0);
  const [box, setBox] = useState<DOMRect | null>(null);
  const live = steps.filter((s) => typeof document !== 'undefined' && document.querySelector(`[data-tour="${s.target}"]`));
  const step = live[k];

  const measure = useCallback(() => {
    if (!step) return;
    const el = document.querySelector(`[data-tour="${step.target}"]`);
    setBox(el ? el.getBoundingClientRect() : null);
  }, [step]);

  useLayoutEffect(() => {
    if (!step) return;
    const el = document.querySelector(`[data-tour="${step.target}"]`);
    el?.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
    measure();
  }, [step, measure]);

  useEffect(() => {
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => { window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); };
  }, [measure]);

  useEffect(() => { if (!step) onDone(); }, [step, onDone]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onDone(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onDone]);

  if (!step || !box) return null;
  const pad = 6;
  const last = k === live.length - 1;
  const below = box.top + box.height / 2 < window.innerHeight / 2;
  const cardStyle: React.CSSProperties = below
    ? { top: Math.min(box.bottom + pad + 12, window.innerHeight - 220) }
    : { bottom: Math.max(window.innerHeight - box.top + pad + 12, 16) };

  return (
    <div className="tour" role="dialog" aria-modal="true" aria-label="מדריך קצר">
      <div className="tour-hole" style={{ top: box.top - pad, left: box.left - pad, width: box.width + pad * 2, height: box.height + pad * 2 }} />
      <div className="tour-card" style={cardStyle}>
        <span className="tour-count">{k + 1} מתוך {live.length}</span>
        <b>{step.title}</b>
        <p>{step.text}</p>
        <div className="row">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => (last ? onDone() : setK(k + 1))} autoFocus>
            {last ? 'יאללה, מתחילים' : 'הבא'}
          </button>
          {k > 0 && <button type="button" className="btn btn-link btn-sm" onClick={() => setK(k - 1)}>הקודם</button>}
          {!last && <button type="button" className="btn btn-link btn-sm" style={{ marginInlineStart: 'auto', color: 'var(--muted)' }} onClick={onDone}>דילוג</button>}
        </div>
      </div>
    </div>
  );
}

export function tourSteps(isAdmin: boolean): TourStep[] {
  return [
    { target: 'add', title: 'מה חסר בבית?', text: 'כותבים כאן, בוחרים כמות, ואפשר לצרף תמונה של המוצר המדויק. לוחצים ״הוספה״ וכל המשפחה רואה מיד.' },
    { target: 'staples', title: 'הוספה בלחיצה', text: 'דברים שקונים הרבה מופיעים כאן. לחיצה אחת מוסיפה אותם לרשימה.' },
    { target: 'item', title: 'כל פריט ברשימה', text: 'בצד מופיע מי ביקש. העיגול מסמן שנקנה. לחיצה על השם פותחת פרטים, ושם אפשר לסמן דחוף או למחוק פריט שהוספת.' },
    { target: 'shop', title: 'יוצאים לקניות?', text: 'לוחצים ״אני בסופר״. כולם רואים שאתם בסופר, הרשימה מסודרת לפי מחלקות, ומסמנים מה נכנס לעגלה. בסוף לוחצים ״סיימתי״.' },
    { target: 'tab-mine', title: 'הבקשות שלי', text: 'כאן רואים רק מה שביקשתם, ומה כבר נקנה ועל ידי מי.' },
    {
      target: 'tab-family', title: 'המשפחה',
      text: isAdmin ? 'כאן יוצרים קישור הזמנה ושולחים בוואטסאפ, ורואים מי במשפחה.' : 'כאן רואים מי במשפחה. קישור הזמנה מקבלים מהמנהל.',
    },
    { target: 'me', title: 'הדמות שלך', text: 'לחיצה כאן משנה שם ודמות. שם אפשר גם לפתוח שוב את המדריך הזה.' },
  ];
}
