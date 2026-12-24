import { describe, it, expect } from 'vitest';
import {
  normalizeName, guessCategory, clampQty, validateItemName, validateDisplayName, itemStatus,
  visibleItems, groupItems, progress, mineSummary, canManage, parseInviteToken, inviteUrl,
  errorText, shopperLine, finishSummary, qtyText, CATEGORIES, type Item,
} from './logic';

let seq = 0;
function item(p: Partial<Item> = {}): Item {
  seq += 1;
  return {
    id: 'id' + String(seq).padStart(3, '0'), name: 'x', qty: 1, note: null, category: 'other', urgent: false,
    photo_path: null, added_by: 'u1', created_at: '2026-12-21T10:00:' + String(seq % 60).padStart(2, '0') + 'Z',
    bought_at: null, bought_by: null, missing_at: null, deleted_at: null, archived_at: null, ...p,
  };
}

describe('LOGIC-1 normalizeName matches the database rule', () => {
  it.each([
    ['  חלב  3% ', 'חלב 3%'],
    ['Coca   Cola', 'coca cola'],
    ['לחם\tמחמצת', 'לחם מחמצת'],
    ['ביצים', 'ביצים'],
  ])('%j -> %j', (a, b) => expect(normalizeName(a)).toBe(b));
  it('treats extra spaces and case as the same product', () => {
    expect(normalizeName(' Milk ')).toBe(normalizeName('milk'));
  });
});

describe('LOGIC-2 guessCategory', () => {
  it.each([
    ['עגבניות', 'veg'], ['מלפפונים', 'veg'], ['בננות', 'veg'], ['תפוחי אדמה', 'veg'],
    ['לחם מחמצת', 'bread'], ['פיתות', 'bread'], ['חלה', 'bread'],
    ['חלב 3%', 'dairy'], ['ביצים L', 'dairy'], ['קוטג׳ 5%', 'dairy'], ["קוטג' 5%", 'dairy'], ['שמנת מתוקה', 'dairy'],
    ['חזה עוף', 'meat'], ['סלמון', 'meat'], ['בשר טחון', 'meat'],
    ['פסטה פנה', 'pantry'], ['שוקולד מריר', 'pantry'], ['במבה', 'pantry'], ['שמן זית', 'pantry'], ['פלפל שחור', 'pantry'],
    ['שניצל תירס', 'frozen'], ['גלידה', 'frozen'],
    ['נוזל כלים', 'clean'], ['נייר טואלט', 'clean'], ['שמפו', 'clean'],
    ['סוללות', 'other'], ['', 'other'],
  ])('%s -> %s', (name, cat) => expect(guessCategory(name)).toBe(cat));
  it('every guess is a known category', () => {
    for (const n of ['abc', 'פלפל', 'מים', 'דגני בוקר']) {
      expect(CATEGORIES.map((c) => c.id)).toContain(guessCategory(n));
    }
  });
  it('does not confuse cereal (דגני) with fish (דג)', () => expect(guessCategory('דגני בוקר')).toBe('pantry'));
  it('does not confuse cream (שמנת) with oil (שמן)', () => expect(guessCategory('שמנת')).toBe('dairy'));
  it('does not put pita (פיתה) with tea (תה)', () => expect(guessCategory('פיתה')).toBe('bread'));
});

describe('LOGIC-3 quantities and names', () => {
  it.each([[0, 1], [-5, 1], [1, 1], [2.6, 3], [999, 999], [5000, 999], [NaN, 1], [Infinity, 1]])(
    'clampQty(%s) = %s', (a, b) => expect(clampQty(a)).toBe(b));
  it('qtyText shows ×N only above 1', () => {
    expect(qtyText(1)).toBe('');
    expect(qtyText(3)).toBe('×3');
  });
  it('rejects empty and too long item names', () => {
    expect(validateItemName('   ').ok).toBe(false);
    expect(validateItemName('א'.repeat(81)).ok).toBe(false);
    expect(validateItemName('  חלב   3% ')).toEqual({ ok: true, name: 'חלב 3%' });
  });
  it('display name is 1..30 chars', () => {
    expect(validateDisplayName('').ok).toBe(false);
    expect(validateDisplayName('x'.repeat(31)).ok).toBe(false);
    expect(validateDisplayName(' הדר ')).toEqual({ ok: true, name: 'הדר' });
  });
});

describe('LOGIC-4 status and visibility', () => {
  it('bought wins over missing', () => {
    expect(itemStatus({ bought_at: 't', missing_at: 't' })).toBe('bought');
    expect(itemStatus({ bought_at: null, missing_at: 't' })).toBe('missing');
    expect(itemStatus({ bought_at: null, missing_at: null })).toBe('open');
  });
  it('hides deleted and archived items, keeps the rest', () => {
    const list = [item(), item({ deleted_at: 't' }), item({ archived_at: 't' }), item({ bought_at: 't' })];
    expect(visibleItems(list)).toHaveLength(2);
  });
});

describe('LOGIC-5 groupItems (aisle order)', () => {
  it('orders groups like a walk through the store and drops empty ones', () => {
    const g = groupItems([item({ category: 'clean' }), item({ category: 'veg' }), item({ category: 'dairy' })]);
    expect(g.map((x) => x.id)).toEqual(['veg', 'dairy', 'clean']);
  });
  it('puts urgent first and bought last inside a group', () => {
    const a = item({ name: 'a', category: 'veg' });
    const b = item({ name: 'b', category: 'veg', bought_at: 't' });
    const c = item({ name: 'c', category: 'veg', urgent: true });
    expect(groupItems([b, a, c])[0].items.map((i) => i.name)).toEqual(['c', 'a', 'b']);
  });
  it('unknown category falls into שונות instead of disappearing', () => {
    const g = groupItems([item({ category: 'weird' })]);
    expect(g).toHaveLength(1);
    expect(g[0].id).toBe('other');
  });
  it('never loses or duplicates an item', () => {
    const list = Array.from({ length: 200 }, (_, k) => item({
      category: CATEGORIES[k % 8].id, urgent: k % 7 === 0, bought_at: k % 3 === 0 ? 't' : null,
      deleted_at: k % 11 === 0 ? 't' : null,
    }));
    const ids = groupItems(list).flatMap((g) => g.items.map((i) => i.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(visibleItems(list).length);
  });
  it('is stable: same input gives the same order', () => {
    const list = [item({ category: 'veg' }), item({ category: 'veg' }), item({ category: 'veg' })];
    expect(groupItems([...list].reverse())[0].items.map((i) => i.id)).toEqual(groupItems(list)[0].items.map((i) => i.id));
  });
  it('counts open items per group', () => {
    const g = groupItems([item({ category: 'veg' }), item({ category: 'veg', bought_at: 't' })]);
    expect(g[0].open).toBe(1);
  });
});

describe('LOGIC-6 progress and my items', () => {
  it('progress counts only visible items', () => {
    const list = [item({ bought_at: 't' }), item(), item({ deleted_at: 't', bought_at: 't' }), item({ archived_at: 't' })];
    expect(progress(list)).toEqual({ done: 1, total: 2, pct: 50 });
    expect(progress([])).toEqual({ done: 0, total: 0, pct: 0 });
  });
  it('mineSummary shows only my items, split by status', () => {
    const list = [
      item({ added_by: 'me' }), item({ added_by: 'me', bought_at: 't' }), item({ added_by: 'me', missing_at: 't' }),
      item({ added_by: 'other' }), item({ added_by: 'me', deleted_at: 't' }),
    ];
    const s = mineSummary(list, 'me');
    expect([s.items.length, s.open, s.bought, s.missing]).toEqual([3, 1, 1, 1]);
  });
});

describe('LOGIC-7 permissions shown in the UI match the database', () => {
  it('owner can manage, others cannot, admin always can', () => {
    expect(canManage({ added_by: 'me' }, 'me', false)).toBe(true);
    expect(canManage({ added_by: 'kid' }, 'me', false)).toBe(false);
    expect(canManage({ added_by: 'kid' }, 'me', true)).toBe(true);
    expect(canManage({ added_by: null }, 'me', false)).toBe(false);
  });
});

describe('LOGIC-8 invite links', () => {
  const tok = 'aB3_-xYz0123456789abcdefghijklmnopqrstuvwx';
  it('round-trips a link', () => expect(parseInviteToken(inviteUrl('https://sal.app/', tok))).toBe(tok));
  it('accepts a bare token and a link with a query', () => {
    expect(parseInviteToken(tok)).toBe(tok);
    expect(parseInviteToken('https://x.vercel.app/join/' + tok + '?utm=wa')).toBe(tok);
  });
  it.each(['', 'hello', 'https://x/join/short', 'https://x/join/' + 'a'.repeat(30) + '<script>', 'a b c d e f g h i j k l m n o p'])(
    'rejects %j', (s) => expect(parseInviteToken(s)).toBeNull());
});

describe('LOGIC-9 messages', () => {
  it('maps database errors to Hebrew and never leaks raw text', () => {
    expect(errorText({ message: 'not_owner' })).toContain('רק פריטים שהוספת');
    expect(errorText({ message: 'rate_limited' })).toContain('שעה');
    expect(errorText(new Error('TypeError: Failed to fetch'))).toContain('אין חיבור');
    expect(errorText({ message: 'duplicate key value violates unique constraint "x"' })).toBe('משהו השתבש. נסו שוב.');
    expect(errorText(null)).toBe('משהו השתבש. נסו שוב.');
  });
  it('shopperLine', () => {
    expect(shopperLine([])).toBe('');
    expect(shopperLine([{ name: 'אבא' }])).toBe('אבא בסופר עכשיו');
    expect(shopperLine([{ name: 'אבא' }, { name: 'נוי' }])).toBe('אבא ונוי בסופר עכשיו');
    expect(shopperLine([{ name: 'א' }, { name: 'ב' }, { name: 'ג' }])).toBe('א ועוד 2 בסופר עכשיו');
  });
  it('finishSummary', () => {
    expect(finishSummary(0, 0)).toBe('יצאת ממצב קנייה.');
    expect(finishSummary(1, 0)).toBe('פריט אחד נקנה. כל הכבוד!');
    expect(finishSummary(5, 2)).toBe('5 פריטים נקנו. 2 לא היו במדף ונשארו ברשימה.');
    expect(finishSummary(3, 1)).toBe('3 פריטים נקנו. פריט אחד לא היה במדף ונשאר ברשימה.');
    expect(finishSummary(0, 1)).toBe('לא סומן שום פריט כנקנה. פריט אחד לא היה במדף ונשאר ברשימה.');
  });
});

describe('LOGIC-10 avatars', () => {
  it('has 16 animals with unique kinds, Hebrew labels and a picture file each', async () => {
    const { AVATARS } = await import('./logic');
    const fs = await import('node:fs');
    expect(AVATARS).toHaveLength(16);
    expect(new Set(AVATARS.map((a) => a.kind)).size).toBe(16);
    for (const a of AVATARS) {
      expect(a.label).toMatch(/[א-ת]/);
      expect(fs.existsSync(`public/avatars/${a.kind}.svg`)).toBe(true);
    }
  });
  it('matches the database list of allowed avatars', async () => {
    const { AVATAR_KINDS } = await import('./logic');
    const fs = await import('node:fs');
    const sql = fs.readFileSync('supabase/migrations/20261224000001_more_avatars.sql', 'utf8');
    const inDb = [...sql.matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
    expect([...inDb].sort()).toEqual([...AVATAR_KINDS].sort());
  });
});
