import { test, expect, type Page } from '@playwright/test';
import { signedInPage } from './helpers';

// Every main screen on small and large phones, a tablet and a desktop:
// nothing spills sideways, tap targets are big enough, sheets fit the screen.
// Uses the e2e family left by family.spec.ts.
const DEVICES = [
  { name: 'iphone-se', width: 375, height: 667 },
  { name: 'iphone-15', width: 393, height: 852 },
  { name: 'android-small', width: 360, height: 740 },
  { name: 'pixel-7', width: 412, height: 915 },
  { name: 'ipad', width: 820, height: 1180 },
  { name: 'desktop', width: 1440, height: 900 },
];

async function checkLayout(p: Page, where: string) {
  const r = await p.evaluate(() => {
    const vw = window.innerWidth, vh = window.innerHeight;
    const overflowX = document.documentElement.scrollWidth - vw;
    const small: string[] = [];
    document.querySelectorAll('button, input, a').forEach((el) => {
      const b = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      if (b.width === 0 || st.visibility === 'hidden' || (el as HTMLInputElement).type === 'file') return;
      if (el.closest('.lightbox')) return;
      if (b.height < 32 || b.width < 32) small.push(`${el.tagName} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 20)}" ${Math.round(b.width)}x${Math.round(b.height)}`);
    });
    const sheet = document.querySelector('.sheet, .tour-card');
    let sheetOut = 0;
    if (sheet) { const b = sheet.getBoundingClientRect(); sheetOut = Math.max(0, -b.top, b.bottom - vh, -b.left, b.right - vw); if (sheetOut > 1) small.push(`SHEET ${JSON.stringify(b)} vh=${vh} vw=${vw}`); }
    const wide = [...document.querySelectorAll('.item-name, .title, h1, .toast')].filter((e) => e.scrollWidth > e.clientWidth + 1).length;
    return { overflowX, small, sheetOut, wide };
  });
  expect(r.overflowX, `${where}: page scrolls sideways`).toBeLessThanOrEqual(0);
  expect(r.small, `${where}: tap targets under 32px`).toEqual([]);
  expect(r.sheetOut, `${where}: sheet goes off screen`).toBeLessThanOrEqual(1);
  expect(r.wide, `${where}: text cut off`).toBe(0);
}

for (const d of DEVICES) {
  test(`RESP ${d.name} ${d.width}x${d.height}`, async ({ browser }) => {
    const shot = (n: string) => p.screenshot({ path: `e2e/shots/resp-${d.name}-${n}.png` });
    // Signed out
    const ctx0 = await browser.newContext({ viewport: d, ...(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } } : {}) });
    const w = await ctx0.newPage();
    await w.goto('/');
    await expect(w.getByText('רשימה אחת לכל הבית')).toBeVisible();
    await checkLayout(w, 'welcome');
    await w.screenshot({ path: `e2e/shots/resp-${d.name}-0-welcome.png` });
    await ctx0.close();

    const p = await signedInPage(browser, 'e2e_admin', '/', d);
    await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('sb-')) { const u = JSON.parse(localStorage.getItem(k)!).user.id; localStorage.setItem('sal.tour.' + u, '1'); } });
    await p.reload();
    await expect(p.getByPlaceholder('מה חסר בבית?')).toBeVisible();
    await checkLayout(p, 'list'); await shot('1-list');

    await p.getByPlaceholder('מה חסר בבית?').fill('שוקולד מריר 70% של עלית בחבילה משפחתית גדולה');
    await p.getByRole('button', { name: 'הוספה', exact: true }).click();
    const dup = p.getByRole('button', { name: 'לא צריך, זה מספיק' });
    await dup.waitFor({ timeout: 2500 }).then(() => dup.click()).catch(() => {});
    await expect(p.locator('.item-name', { hasText: 'שוקולד מריר 70%' }).first()).toBeVisible();
    await checkLayout(p, 'list with long name');

    await p.locator('.item-main').first().click();
    await expect(p.getByRole('dialog')).toBeVisible();
    await p.waitForTimeout(350); // let the slide-up animation finish
    await checkLayout(p, 'item sheet'); await shot('2-item');
    await p.keyboard.press('Escape');

    await p.getByRole('button', { name: 'אני בסופר' }).click();
    await expect(p.getByText('בסופר', { exact: true })).toBeVisible();
    await checkLayout(p, 'shopping'); await shot('3-shopping');
    await p.getByRole('button', { name: 'סיימתי', exact: true }).click();

    await p.getByRole('button', { name: 'שלי', exact: true }).click();
    await checkLayout(p, 'mine'); await shot('4-mine');
    await p.getByRole('button', { name: 'המשפחה', exact: true }).click();
    await checkLayout(p, 'family'); await shot('5-family');

    await p.getByLabel('הפרופיל שלי').click();
    await expect(p.getByRole('dialog', { name: 'הפרופיל שלי' })).toBeVisible();
    await p.waitForTimeout(350);
    await checkLayout(p, 'profile sheet'); await shot('6-profile');
    await p.getByRole('button', { name: 'איך משתמשים? מדריך קצר' }).click();
    await expect(p.locator('.tour-card')).toBeVisible();
    await p.waitForTimeout(300);
    await checkLayout(p, 'guide'); await shot('7-guide');
    await p.locator('.tour-card').getByRole('button', { name: 'דילוג' }).click();

    // Clean up the long item so runs stay repeatable.
    await p.getByRole('button', { name: 'הרשימה', exact: true }).click();
    await p.locator('.item-main', { hasText: 'שוקולד מריר 70%' }).first().click();
    await p.getByRole('button', { name: 'מחיקה מהרשימה' }).click();
    await p.context().close();
  });
}
