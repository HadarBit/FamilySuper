import { createClient } from '@supabase/supabase-js';
import type { Browser, Page } from '@playwright/test';

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'https://yoogcckqixacaogenbin.supabase.co';
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_RTFk_fPZ6P8D9PrOEDFFyg_7gfSE059';
const REF = new globalThis.URL(URL).hostname.split('.')[0];
// Test-only accounts on a fake domain. They cannot receive mail and exist only for these tests.
const PASSWORD = process.env.E2E_PASSWORD ?? '';

/** Opens a fresh phone-sized browser already signed in as one of the e2e users. */
export async function signedInPage(browser: Browser, who: 'e2e_admin' | 'e2e_kid' | 'e2e_other', path = '/', viewport = { width: 390, height: 844 }): Promise<Page> {
  const sb = createClient(URL, KEY, { auth: { persistSession: false } });
  const { data, error } = await sb.auth.signInWithPassword({ email: `${who}@e2e.sal.test`, password: PASSWORD });
  if (error || !data.session) throw error ?? new Error('no session');
  const ctx = await browser.newContext({
    ...(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } } : {}), viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 1000, locale: 'he-IL' });
  await ctx.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [`sb-${REF}-auth-token`, JSON.stringify(data.session)] as const);
  const page = await ctx.newPage();
  await page.goto(path);
  return page;
}
