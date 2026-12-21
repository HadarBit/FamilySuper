'use client';
import { api } from '@/lib/api';
import { errorText, itemStatus, mineSummary, qtyText } from '@/lib/logic';
import type { Ctx } from './Home';

export function MineTab({ ctx }: { ctx: Ctx }) {
  const s = mineSummary(ctx.items, ctx.me);
  return (
    <>
      <div className="stats">
        <div className="stat"><b>{s.open}</b><span style={{ color: 'var(--muted)' }}>מחכים לקנייה</span></div>
        <div className="stat teal"><b>{s.bought}</b><span>נקנו</span></div>
        <div className="stat amber"><b>{s.missing}</b><span>לא היו במדף</span></div>
      </div>
      {s.items.length === 0 ? (
        <div className="empty">
          <b>עוד לא ביקשת כלום</b>
          <span>מה שתוסיפו לרשימה יופיע כאן, ותראו מתי זה נקנה.</span>
        </div>
      ) : (
        <div className="group-list">
          {s.items.map((i) => {
            const st = itemStatus(i);
            const buyer = ctx.person(i.bought_by);
            const status = st === 'bought' ? 'נקנה' + (buyer ? (buyer.user_id === ctx.me ? ' על ידך' : ' על ידי ' + buyer.name) : '')
              : st === 'missing' ? 'לא היה במדף בפעם האחרונה' : 'עוד לא נקנה';
            const dot = st === 'bought' ? 'var(--teal)' : st === 'missing' ? '#D97706' : '#B5BAC3';
            return (
              <div key={i.id} className="item">
                <span className="dot" style={{ background: dot }} aria-hidden="true" />
                <button type="button" className="item-main" style={{ border: 0, background: 'none', padding: 0, textAlign: 'start' }} onClick={() => ctx.openItem(i)}>
                  <span className="item-name">{i.name}{qtyText(i.qty) && <span className="qty">{qtyText(i.qty)}</span>}</span>
                  <span className="item-sub" style={{ fontSize: 13 }}>{status}</span>
                </button>
                {st !== 'bought' && (
                  <button type="button" className="missing-btn" aria-pressed={i.urgent}
                    style={i.urgent ? { background: 'var(--red-soft)', color: 'var(--red)', borderColor: 'transparent' } : undefined}
                    onClick={async () => {
                      ctx.patchItem(i.id, { urgent: !i.urgent });
                      try { await api.setUrgent(i.id, !i.urgent); } catch (e) { ctx.toast({ text: errorText(e) }); }
                      ctx.reload();
                    }}>דחוף</button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
