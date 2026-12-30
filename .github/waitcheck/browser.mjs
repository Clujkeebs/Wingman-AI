import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { webkit, chromium } from 'playwright-core';
import { Wingman } from './src/brain/wingman.ts';
import { startServer } from './src/brain/server.ts';
const candidate = process.argv[2] === 'candidate';
process.env.WINGMAN_TOKEN = randomBytes(32).toString('hex');
process.env.WINGMAN_QUIET = '1';
process.env.WINGMAN_CONTACT = 'owner@example.invalid';
const dataDir = mkdtempSync('/tmp/browser-');
const w = new Wingman({ dataDir });
const server = startServer(w, 0);
if (!server.listening) await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port;
try {
  assert.equal((await fetch(base + '/health')).status, 200);
  assert.equal((await fetch(base + '/v1/admin/waitlist')).status, 401);
  assert.equal((await fetch(base + '/waitlist', { headers: { accept: 'text/html' } })).status, candidate ? 200 : 404);
  for (const engine of [webkit, chromium]) {
    const b = await engine.launch();
    try {
      for (const [width, height] of [[390,844],[820,1180],[1180,820],[1440,960]]) {
        const page = await b.newPage({ viewport: {width,height}, reducedMotion: 'reduce' });
        const errors = [];
        page.on('pageerror', () => errors.push('script'));
        await page.route(/^https?:/, async route => {
          const request = route.request();
          if (new URL(request.url()).origin !== base) {
            errors.push('external'); return route.abort();
          }
          return route.continue({ headers: { ...request.headers(), 'x-real-ip': '192.0.2.' + (engine === chromium ? 2 : 1) } });
        });
        await page.goto(base);
        await page.waitForSelector('.home img');
        assert.equal(await page.locator('.home img').first().evaluate(el => el.naturalWidth), 180);
        assert.equal(await page.locator('.top .pill').getAttribute('href'), '/app');
        await page.click('.act a[href="/demo"]');
        await page.getByRole('button',{name:'Add the train',exact:true}).click();
        await page.waitForSelector('.result');
        assert.match(await page.innerText('.result'), /No ticket purchased/);
        await page.goBack();
        if (candidate) {
          await page.click('.act a[href="/waitlist"]');
          await page.waitForSelector('#join');
          assert.equal(await page.isChecked('#agree'), false);
          assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          await page.fill('#address', 'fixture' + width + '@example.com');
          await page.click('#join button');
          assert(await page.isVisible('#join'));
          await page.focus('#agree');
          await page.keyboard.press('Space');
          await page.focus('#join button');
          await page.keyboard.press('Enter');
          await page.waitForSelector('#join[hidden]', { state:'attached' });
          assert.match(await page.innerText('#reply'), /on the waitlist/);
        }
        assert.deepEqual(errors, []);
        await page.close();
      }
    } finally { await b.close(); }
  }
  if (candidate) assert.equal(w.early.waitlistExport().length, 4);
} finally {
  server.close();
  server.closeAllConnections();
  w.kill.abort();
}
process.exit(0);
