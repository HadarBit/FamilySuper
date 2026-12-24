// Pure logic for Sal. No network, no React: everything here is unit tested.

export type Category = 'veg' | 'bread' | 'dairy' | 'meat' | 'pantry' | 'frozen' | 'clean' | 'other';
export const AVATAR_KINDS = ['fox', 'cat', 'dog', 'bear', 'panda', 'frog', 'bunny', 'penguin',
  'koala', 'tiger', 'lion', 'monkey', 'unicorn', 'hamster', 'pig', 'owl'] as const;
export type AvatarKind = (typeof AVATAR_KINDS)[number];

const AVATAR_INFO: Record<AvatarKind, [string, string]> = {
  fox: ['שועל', '#FFE6D5'], cat: ['חתול', '#FFE8D6'], dog: ['כלב', '#E5EDFB'], bear: ['דוב', '#F2E8DB'],
  panda: ['פנדה', '#E4F3E8'], frog: ['צפרדע', '#E2F5D6'], bunny: ['ארנב', '#FCE6EF'], penguin: ['פינגווין', '#E2EEF9'],
  koala: ['קואלה', '#ECEFF3'], tiger: ['נמר', '#FFF0D9'], lion: ['אריה', '#FFF3D1'], monkey: ['קוף', '#F3E9DF'],
  unicorn: ['חד־קרן', '#F1E6FB'], hamster: ['אוגר', '#FDEBDD'], pig: ['חזיר', '#FDE4EA'], owl: ['ינשוף', '#EAE6DF'],
};

export const AVATARS: { kind: AvatarKind; label: string; bg: string }[] =
  AVATAR_KINDS.map((kind) => ({ kind, label: AVATAR_INFO[kind][0], bg: AVATAR_INFO[kind][1] }));

// Order follows a typical walk through an Israeli supermarket.
export const CATEGORIES: { id: Category; name: string }[] = [
  { id: 'veg', name: 'ירקות ופירות' },
  { id: 'bread', name: 'מאפייה' },
  { id: 'dairy', name: 'חלב וביצים' },
  { id: 'meat', name: 'בשר ודגים' },
  { id: 'pantry', name: 'מזווה' },
  { id: 'frozen', name: 'קפואים' },
  { id: 'clean', name: 'ניקיון ופארם' },
  { id: 'other', name: 'שונות' },
];

const CATEGORY_WORDS: [Category, string[]][] = [
  // Checked first so "שניצל תירס" is frozen and "נייר טואלט" is cleaning, not veg.
  ['frozen', ['קפוא', 'שניצל', 'גלידה', 'פיצה', 'בורקס', 'אדממה']],
  ['clean', ['סבון', 'שמפו', 'מרכך', 'נייר', 'כלים', 'כביסה', 'אקונומיקה', 'מגבונ', 'משחת', 'טיטול', 'חיתול', 'דאודורנט', 'שקיות זבל', 'ספוג']],
  ['dairy', ['חלב', 'ביצ', 'גבינ', 'קוטג', 'יוגורט', 'שמנת', 'חמאה', 'מעדן', 'לבנה', 'צפתית', 'בולגרית', 'מוצרלה', 'פודינג']],
  ['bread', ['לחם', 'פיתה', 'פיתות', 'חלה', 'לחמני', 'בייגל', 'באגט', 'טורטיה', 'קרואסון', 'עוגה', 'עוגיות']],
  ['meat', ['עוף', 'בשר', 'דג ', 'דגים', 'סלמון', 'טונה', 'נקניק', 'הודו', 'שווארמה', 'קציצ', 'פרגית', 'כבד', 'אנטריקוט', 'טחון']],
  ['veg', ['עגבני', 'מלפפ', 'בננ', 'תפוח', 'תפו״א', 'בצל', 'גזר', 'פלפל', 'חסה', 'לימון', 'אבוקדו', 'תות', 'ענב', 'אבטיח', 'מלון', 'כרוב', 'קישוא', 'חציל', 'שום', 'פטרוזיליה', 'כוסברה', 'שמיר', 'נענע', 'תפוז', 'קלמנטינ', 'אגס', 'אפרסק', 'פטריות', 'ברוקולי', 'כרובית', 'בטטה', 'סלק', 'צנון', 'ירקות', 'פירות']],
  ['pantry', ['אורז', 'פסטה', 'ספגטי', 'קמח', 'סוכר', 'שמן', 'קפה', 'תה', 'שוקולד', 'במבה', 'ביסלי', 'דגני', 'שימור', 'רוטב', 'קטשופ', 'מיונז', 'חומוס', 'טחינה', 'עדשים', 'פתיתים', 'קוסקוס', 'מלח', 'פלפל שחור', 'דבש', 'ריבה', 'חטיף', 'צ׳יפס', 'שקדים', 'אגוזי', 'מים', 'מיץ', 'קולה', 'סודה', 'יין', 'בירה']],
];

/** Same rule as the database column items.name_norm, so duplicate checks agree. */
export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function guessCategory(name: string): Category {
  const n = ' ' + normalizeName(name).replace(/[׳']/g, '׳') + ' ';
  // Specific spices beat the produce word they contain.
  if (n.includes('פלפל שחור') || n.includes('פפריקה')) return 'pantry';
  for (const [cat, words] of CATEGORY_WORDS) {
    if (words.some((w) => n.includes(w))) return cat;
  }
  return 'other';
}

export function categoryName(id: string): string {
  return CATEGORIES.find((c) => c.id === id)?.name ?? 'שונות';
}

export function clampQty(n: number): number {
  if (!Number.isFinite(n)) return 1;
  return Math.min(999, Math.max(1, Math.round(n)));
}

export function validateItemName(raw: string): { ok: true; name: string } | { ok: false; error: string } {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (!name) return { ok: false, error: 'כתבו מה צריך לקנות.' };
  if (name.length > 80) return { ok: false, error: 'השם ארוך מדי. עד 80 תווים.' };
  return { ok: true, name };
}

export function validateDisplayName(raw: string): { ok: true; name: string } | { ok: false; error: string } {
  const name = raw.trim();
  if (!name) return { ok: false, error: 'כתבו איך לקרוא לך.' };
  if (name.length > 30) return { ok: false, error: 'עד 30 תווים.' };
  return { ok: true, name };
}

export interface Item {
  id: string;
  name: string;
  qty: number;
  note: string | null;
  category: string;
  urgent: boolean;
  photo_path: string | null;
  added_by: string | null;
  created_at: string;
  bought_at: string | null;
  bought_by: string | null;
  missing_at: string | null;
  deleted_at: string | null;
  archived_at: string | null;
}

export type ItemStatus = 'open' | 'missing' | 'bought';

export function itemStatus(i: Pick<Item, 'bought_at' | 'missing_at'>): ItemStatus {
  if (i.bought_at) return 'bought';
  if (i.missing_at) return 'missing';
  return 'open';
}

/** Items that belong on the list right now: not deleted, not archived to history. */
export function visibleItems<T extends Pick<Item, 'deleted_at' | 'archived_at'>>(items: T[]): T[] {
  return items.filter((i) => !i.deleted_at && !i.archived_at);
}

export interface Group<T> { id: Category; name: string; items: T[]; open: number }

/**
 * Groups items by aisle in store order. Inside a group: urgent first, then
 * oldest first, and bought items sink to the bottom. Empty groups are dropped.
 */
export function groupItems<T extends Item>(items: T[]): Group<T>[] {
  const rank = (i: T) => (i.bought_at ? 2 : i.urgent ? 0 : 1);
  return CATEGORIES.map((c) => {
    const list = visibleItems(items)
      .filter((i) => (CATEGORIES.some((x) => x.id === i.category) ? i.category : 'other') === c.id)
      .sort((a, b) => rank(a) - rank(b) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
    return { id: c.id, name: c.name, items: list, open: list.filter((i) => !i.bought_at).length };
  }).filter((g) => g.items.length > 0);
}

export function progress(items: Item[]): { done: number; total: number; pct: number } {
  const v = visibleItems(items);
  const done = v.filter((i) => i.bought_at).length;
  return { done, total: v.length, pct: v.length ? Math.round((done / v.length) * 100) : 0 };
}

export function mineSummary(items: Item[], me: string) {
  const mine = visibleItems(items).filter((i) => i.added_by === me);
  return {
    items: mine,
    open: mine.filter((i) => itemStatus(i) === 'open').length,
    bought: mine.filter((i) => itemStatus(i) === 'bought').length,
    missing: mine.filter((i) => itemStatus(i) === 'missing').length,
  };
}

/** Who may delete or edit an item: the person who added it, or an admin. */
export function canManage(item: Pick<Item, 'added_by'>, me: string, isAdmin: boolean): boolean {
  return isAdmin || item.added_by === me;
}

/** Accepts a full invite link or a bare token. Returns null when it is neither. */
export function parseInviteToken(input: string): string | null {
  const s = input.trim();
  const m = s.match(/\/join\/([A-Za-z0-9_-]{20,})\/?(?:[?#].*)?$/);
  const tok = m ? m[1] : s;
  return /^[A-Za-z0-9_-]{20,100}$/.test(tok) ? tok : null;
}

export function inviteUrl(origin: string, token: string): string {
  return origin.replace(/\/+$/, '') + '/join/' + token;
}

/** Hebrew text for errors the database raises. Never shows raw technical text. */
export function errorText(err: unknown): string {
  const msg = typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : String(err ?? '');
  const map: [string, string][] = [
    ['not_owner', 'אפשר למחוק או לערוך רק פריטים שהוספת. מנהלי המשפחה יכולים לעזור.'],
    ['not_admin', 'רק מנהלי המשפחה יכולים לעשות את זה.'],
    ['last_admin', 'צריך להשאיר לפחות מנהל אחד במשפחה. קודם הפכו מישהו אחר למנהל.'],
    ['rate_limited', 'היו יותר מדי ניסיונות עם קישורים לא תקינים. נסו שוב בעוד שעה.'],
    ['item_not_found', 'הפריט כבר לא ברשימה. אולי מישהו אחר מחק אותו.'],
    ['item_deleted', 'הפריט נמחק בינתיים.'],
    ['household_not_found', 'לא מצאנו את המשפחה. אולי הוסרת ממנה.'],
    ['not_authenticated', 'צריך להתחבר מחדש.'],
    ['bad_photo_path', 'לא הצלחנו לצרף את התמונה. נסו שוב.'],
    ['Failed to fetch', 'אין חיבור לאינטרנט. ננסה שוב כשהחיבור יחזור.'],
    ['NetworkError', 'אין חיבור לאינטרנט. ננסה שוב כשהחיבור יחזור.'],
  ];
  for (const [key, text] of map) if (msg.includes(key)) return text;
  return 'משהו השתבש. נסו שוב.';
}

/** "אבא בסופר עכשיו" style line for the people currently shopping, excluding me. */
export function shopperLine(shoppers: { name: string }[]): string {
  if (shoppers.length === 0) return '';
  if (shoppers.length === 1) return shoppers[0].name + ' בסופר עכשיו';
  if (shoppers.length === 2) return shoppers[0].name + ' ו' + shoppers[1].name + ' בסופר עכשיו';
  return shoppers[0].name + ' ועוד ' + (shoppers.length - 1) + ' בסופר עכשיו';
}

export function finishSummary(bought: number, missing: number): string {
  if (bought === 0 && missing === 0) return 'יצאת ממצב קנייה.';
  const a = bought === 0 ? 'לא סומן שום פריט כנקנה' : bought === 1 ? 'פריט אחד נקנה' : bought + ' פריטים נקנו';
  if (!missing) return a + '. כל הכבוד!';
  const b = missing === 1 ? 'פריט אחד לא היה במדף ונשאר' : missing + ' לא היו במדף ונשארו';
  return a + '. ' + b + ' ברשימה.';
}

export function qtyText(qty: number): string {
  return qty > 1 ? '×' + qty : '';
}
