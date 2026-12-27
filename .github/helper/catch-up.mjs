// Opens My Bookshelf a few times a day and lets the app fill in whatever is waiting on any reader's shelf: synopsis, cover, pages and series.
// It signs in as its own helper account, which the owner turned on under Account > Owner tools > Background helper.
// The log of this job is public, so it only ever prints counts.
import {chromium} from 'playwright-core';
import {pathToFileURL} from 'node:url';

export async function catchUp(page, {url, email, pass, minutes = 25, gap = 4000}) {
  await page.goto(url);
  await page.waitForSelector('#s-form', {state: 'visible', timeout: 30000});
  if (await page.innerText('#s-go') !== 'Sign in') await page.click('#s-swap');
  await page.fill('#s-email', email); await page.fill('#s-pass', pass); await page.click('#s-go');
  await page.waitForFunction(() => document.getElementById('app')?.offsetParent !== null || !document.getElementById('s-err').hidden || document.getElementById('s-go').textContent === 'Open my bookshelf', null, {timeout: 45000});
  if (await page.locator('#s-err').isVisible()) throw Error('Sign-in failed: ' + await page.innerText('#s-err'));
  if (!await page.locator('#app').isVisible()) throw Error('The helper account isn’t finished. Sign in as the helper once and enter the invite code.');
  const r = await page.evaluate(([ms, gap]) => window.SHELF.rounds(ms, gap), [minutes * 6e4, gap]);
  if (r.no) throw Error('This account isn’t the helper yet. In the app, open Account > Owner tools > Background helper and enter its email.');
  return r;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {HELPER_EMAIL: email, HELPER_PASSWORD: pass, APP_CHECK_TOKEN: token} = process.env, url = 'https://jtischendorf.github.io/bookshelf/';
  if (!email || !pass || !token) { console.log('Not set up yet: add HELPER_EMAIL, HELPER_PASSWORD and APP_CHECK_TOKEN under Settings > Secrets and variables > Actions.'); process.exit(0) }
  const browser = await chromium.launch({channel: 'chrome'});
  try {
    const page = await browser.newPage({timezoneId: 'America/Chicago', serviceWorkers: 'block'});
    // Firebase's own way to let a scheduled job through App Check.
    await page.addInitScript(t => { self.FIREBASE_APPCHECK_DEBUG_TOKEN = t }, token);
    const r = await catchUp(page, {url, email, pass});
    console.log(`${r.readers} ${r.readers === 1 ? 'shelf' : 'shelves'} checked. ${r.start} books waiting, ${r.did} finished, ${r.left} left.${r.limit ? ' The helper’s share of today’s free lookups is used up, so the rest will wait for tomorrow.' : ''}`);
    if (r.off) throw Error('Books are waiting but none could be filled in. Check APP_CHECK_TOKEN.');
  } catch (e) { console.error(String(e.message).split('\n')[0]); process.exitCode = 1 } finally { await browser.close() }
}
