import { test, expect, type Page } from '@playwright/test';
import { signedInPage } from './helpers';

// One story, in order: a parent creates the family, invites a kid, both use the
// list at the same time, and an outsider sees nothing. Needs a clean e2e state.
test.describe.configure({ mode: 'serial' });

let admin: Page;
let kid: Page;
let inviteLink = '';

const shot = (p: Page, name: string) => p.screenshot({ path: `e2e/shots/${name}.png` });
const row = (p: Page, name: string) => p.locator('.item', { has: p.locator('.item-name', { hasText: name }) });

test('E2E-1 new person sets name and avatar, then creates a family', async ({ browser }) => {
  admin = await signedInPage(browser, 'e2e_admin');
  await expect(admin.getByText('איך יכירו אותך ברשימה?')).toBeVisible();
  await shot(admin, '01-profile');
  await admin.getByLabel('השם שיופיע למשפחה').fill('אמא E2E');
  await admin.getByRole('radio', { name: 'חתול' }).click();
  await admin.getByRole('button', { name: 'המשך' }).click();
  await expect(admin.getByText('איך קוראים לבית?')).toBeVisible();
  await admin.getByLabel('שם הבית').fill('בית E2E');
  await admin.getByRole('button', { name: 'יצירת הרשימה' }).click();
  await expect(admin.getByText('הרשימה ריקה')).toBeVisible();
});

test('E2E-1b first-time guide walks through the screen once, and does not come back', async () => {
  const card = admin.locator('.tour-card');
  await expect(card).toContainText('מה חסר בבית?');
  await shot(admin, '02-guide-1');
  const titles: string[] = [];
  for (let k = 0; k < 10 && (await card.count()); k++) {
    titles.push((await card.locator('b').textContent()) ?? '');
    if (k === 2) await shot(admin, '02-guide-3');
    const next = card.getByRole('button', { name: /הבא|יאללה, מתחילים/ });
    await next.click();
  }
  expect(titles).toContain('יוצאים לקניות?');
  expect(titles).toContain('המשפחה');
  await expect(admin.locator('.tour')).toHaveCount(0);
  await admin.reload();
  await expect(admin.getByText('הרשימה ריקה')).toBeVisible();
  await expect(admin.locator('.tour')).toHaveCount(0);
  await shot(admin, '02-empty-list');
});

test('E2E-2 adding an item, with quantity, lands in the right aisle', async () => {
  await admin.getByPlaceholder('מה חסר בבית?').fill('חלב 3%');
  await admin.getByLabel('להגדיל כמות').click();
  await admin.getByRole('button', { name: 'הוספה', exact: true }).click();
  await expect(row(admin, 'חלב 3%')).toContainText('×2');
  await expect(admin.getByRole('region', { name: 'חלב וביצים' })).toContainText('חלב 3%');
});

test('E2E-3 adding the same product asks first, and merging adds the quantity', async () => {
  await admin.getByPlaceholder('מה חסר בבית?').fill('  חלב   3% ');
  await admin.getByRole('button', { name: 'הוספה', exact: true }).click();
  await expect(admin.getByRole('dialog')).toContainText('כבר ברשימה');
  await shot(admin, '03-duplicate');
  await admin.getByRole('button', { name: /להגדיל ל/ }).click();
  await expect(row(admin, 'חלב 3%')).toContainText('×3');
  await expect(admin.locator('.item-name', { hasText: 'חלב 3%' })).toHaveCount(1);
});

test('E2E-4 admin creates an invite link', async () => {
  await admin.getByRole('button', { name: 'המשפחה' }).click();
  await admin.getByRole('button', { name: 'יצירת קישור הזמנה' }).click();
  const box = admin.locator('.link-box span');
  await expect(box).toContainText('/join/');
  inviteLink = 'http://' + (await box.textContent())!.trim();
  await admin.getByRole('button', { name: 'העתקת הקישור' }).click();
  await expect(admin.getByRole('button', { name: 'הועתק ✓' })).toBeVisible();
  await expect(admin.getByRole('link', { name: 'וואטסאפ' })).toHaveAttribute('href', /wa\.me\/\?text=.*join/);
  await shot(admin, '04-family');
  await admin.getByRole('button', { name: 'הרשימה' }).click();
});

test('E2E-5 kid opens the link, sees who invited, joins and picks an avatar', async ({ browser }) => {
  kid = await signedInPage(browser, 'e2e_kid', new URL(inviteLink).pathname);
  await expect(kid.getByText('אמא E2E הזמין/ה אותך להצטרף ל״בית E2E״')).toBeVisible();
  await shot(kid, '05-invite');
  await kid.getByRole('button', { name: /הצטרפות ל/ }).click();
  await kid.getByLabel('השם שיופיע למשפחה').fill('יואב E2E');
  await kid.getByRole('radio', { name: 'צפרדע' }).click();
  await kid.getByRole('button', { name: 'כניסה לרשימה' }).click();
  await kid.locator('.tour-card').getByRole('button', { name: 'דילוג' }).click();
  await expect(row(kid, 'חלב 3%')).toContainText('אמא E2E');
});

test('E2E-6 what the kid adds shows up for the parent live, without refresh', async () => {
  await kid.getByPlaceholder('מה חסר בבית?').fill('במבה');
  await kid.getByRole('button', { name: 'הוספה', exact: true }).click();
  await expect(row(admin, 'במבה')).toContainText('יואב E2E', { timeout: 8000 });
});

test('E2E-7 kid cannot delete the parent\'s item, only mark it', async () => {
  await kid.locator('.item-main', { hasText: 'חלב 3%' }).click();
  const d = kid.getByRole('dialog');
  await expect(d).toContainText('רק אמא E2E או מנהלי המשפחה יכולים למחוק');
  await expect(d.getByRole('button', { name: 'מחיקה מהרשימה' })).toHaveCount(0);
  await kid.keyboard.press('Escape');
});

test('E2E-8 "אני בסופר": others see who is shopping, ticks show up live', async () => {
  await admin.getByRole('button', { name: 'אני בסופר' }).click();
  await expect(admin.getByText('בסופר', { exact: true })).toBeVisible();
  await expect(kid.getByText('אמא E2E בסופר עכשיו', { exact: false })).toBeVisible({ timeout: 8000 });
  await admin.getByRole('button', { name: 'סימון שנקנה: במבה' }).click();
  await row(admin, 'חלב 3%').getByRole('button', { name: 'אין במדף' }).click();
  await shot(admin, '06-shopping');
  await expect(row(kid, 'במבה')).toContainText('נקנה על ידי אמא E2E', { timeout: 8000 });
  await kid.getByRole('button', { name: 'שלי', exact: true }).click();
  await expect(kid.locator('.item', { hasText: 'במבה' })).toContainText('נקנה על ידי אמא E2E');
  await shot(kid, '07-mine');
  await kid.getByRole('button', { name: 'הרשימה' }).click();
});

test('E2E-9 finishing moves bought items to history; missing ones stay', async () => {
  await admin.getByRole('button', { name: 'סיימתי', exact: true }).click();
  await expect(admin.getByRole('status').filter({ hasText: 'פריט אחד נקנה' })).toBeVisible();
  await expect(row(admin, 'במבה')).toHaveCount(0);
  await expect(row(admin, 'חלב 3%')).toContainText('לא היה במדף');
  await expect(row(kid, 'במבה')).toHaveCount(0, { timeout: 8000 });
  await expect(kid.getByText('בסופר עכשיו')).toHaveCount(0, { timeout: 8000 });
});

test('E2E-10 delete can be undone', async () => {
  await admin.locator('.item-main', { hasText: 'חלב 3%' }).click();
  await admin.getByRole('button', { name: 'מחיקה מהרשימה' }).click();
  await expect(row(admin, 'חלב 3%')).toHaveCount(0);
  await expect(row(kid, 'חלב 3%')).toHaveCount(0, { timeout: 8000 });
  await admin.getByRole('button', { name: 'ביטול' }).click();
  await expect(row(admin, 'חלב 3%')).toBeVisible();
  await expect(row(kid, 'חלב 3%')).toBeVisible({ timeout: 8000 });
});

test('E2E-11 an outsider sees none of it, and a fake link is refused', async ({ browser }) => {
  const other = await signedInPage(browser, 'e2e_other', '/join/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
  await expect(other.getByText('הקישור לא תקין או שפג תוקפו')).toBeVisible();
  await other.getByRole('button', { name: 'להמשיך בלי הזמנה' }).click();
  await expect(other.getByText('איך יכירו אותך ברשימה?')).toBeVisible();
  await expect(other.getByText('חלב 3%')).toHaveCount(0);
  await expect(other.getByText('בית E2E')).toHaveCount(0);
});
