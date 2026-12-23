import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { once } from 'node:events';
import { resolve } from 'node:path';

const probe = resolve('tests/manual-cloud-rehearsal/browser-probe.html');
const dbHost = 'https://love-advent-test-default-rtdb.europe-west1.firebasedatabase.app';
const eventId = 'c0ffee00-0000-4000-8000-000000000003';
const browserPath = process.env.LOVE_ADVENT_CHROMIUM || '/usr/bin/chromium';

test('manual probe retries transient details, refreshes token and resets dedup on relogin', { timeout: 60_000, skip: !process.env.LOVE_ADVENT_CHROMIUM && process.platform !== 'linux' }, async () => {
  const html = await readFile(probe);
  const server = createServer((request, response) => response.writeHead(200, { 'content-type': 'text/html' }).end(html));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let context;
  let browser;
  let polling = false;
  let detailCalls = 0;
  let refreshCalls = 0;
  let pollDiscoveryCalls = 0;
  let loginCalls = 0;
  let holdNextDays = false;
  let heldDaysStarted;
  const heldDaysSeen = new Promise((resolve) => { heldDaysStarted = resolve; });
  try {
    browser = await chromium.launch({ executablePath: browserPath, headless: true, args: ['--no-sandbox'] });
    context = await browser.newContext();
    await context.addInitScript(() => {
      const originalNow = Date.now.bind(Date);
      window.__clockAdvance = 0;
      Date.now = () => originalNow() + window.__clockAdvance;
      const original = window.setInterval;
      window.setInterval = (callback, delay, ...args) => original(callback, delay === 15000 ? 30 : delay, ...args);
    });
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname === '127.0.0.1') return route.continue();
      if (url.hostname === 'identitytoolkit.googleapis.com') {
        loginCalls++;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ idToken: `fake-token-${loginCalls}`, refreshToken: `fake-refresh-${loginCalls}`, localId: 'fake-reader' }) });
      }
      if (url.hostname === 'securetoken.googleapis.com') {
        refreshCalls++;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id_token: 'fake-token-2', refresh_token: 'fake-refresh-2' }) });
      }
      if (url.origin !== dbHost) return route.abort();
      const path = decodeURIComponent(url.pathname).replace(/^\//, '').replace(/\.json$/, '');
      if (path === 'settings/days' && holdNextDays) {
        holdNextDays = false;
        heldDaysStarted();
        await new Promise((resolve) => setTimeout(resolve, 900));
      }
      if (path === 'eventDiscoveries/01' && polling) {
        pollDiscoveryCalls++;
        if (pollDiscoveryCalls === 1) return route.fulfill({ status: 401, body: 'null' });
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ eventId, revision: 'fake-revision', releaseAt: 1 }) });
      }
      if (/^eventDiscoveries\/(02|03|04)$/.test(path) || path === 'eventDiscoveries') return route.fulfill({ status: 401, body: 'null' });
      if (path === `eventPublications/${eventId}/details`) {
        detailCalls++;
        if (detailCalls === 1) {
          await new Promise((resolve) => setTimeout(resolve, 120));
          return route.fulfill({ status: 503, body: 'temporary fixture failure' });
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ title: 'Evento ficticio', body: 'Detalle ficticio', voucher: '' }) });
      }
      if (path === 'settings/days' || path === 'publications/01/details') return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      return route.fulfill({ status: 401, body: 'null' });
    });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/probe`);
    await page.locator('#apiKey').fill('fake-test-key');
    await page.locator('#email').fill('reader@example.invalid');
    await page.locator('#password').fill('fictional-password');
    await page.locator('#login').click();
    await page.waitForFunction(() => document.querySelector('#password').value === '');
    await page.waitForFunction(() => document.querySelector('#log').textContent.includes('La autorización de cada posición'));
    await page.evaluate(() => { window.__clockAdvance = 46 * 60 * 1000; });
    await page.locator('#togglePoll').click();
    polling = true;
    await page.waitForFunction(() => document.querySelector('#log').textContent.includes('marcada como completada'), null, { timeout: 5_000 });
    assert.equal(refreshCalls, 1);
    assert.equal(detailCalls, 2, 'detail is retried once after the first transient failure');
    await page.waitForTimeout(100);
    assert.equal(detailCalls, 2, 'completed position is deduplicated for the session');

    await page.locator('#logout').click();
    polling = false;
    assert.match(await page.locator('#session').textContent(), /Sin sesión/);
    await page.locator('#email').fill('reader@example.invalid');
    await page.locator('#password').fill('fictional-password');
    await page.locator('#login').click();
    await page.waitForFunction(() => document.querySelector('#password').value === '');
    await page.waitForFunction(() => (document.querySelector('#log').textContent.match(/La autorización de cada posición/g) || []).length >= 2);
    await page.waitForTimeout(100);
    polling = true;
    await page.locator('#togglePoll').click();
    await page.waitForFunction(() => (document.querySelector('#log').textContent.match(/marcada como completada/g) || []).length >= 2, null, { timeout: 5_000 });
    assert.equal(detailCalls, 3, 'a new session starts with an empty deduplication set');

    await page.locator('#logout').click();
    holdNextDays = true;
    await page.locator('#email').fill('reader@example.invalid');
    await page.locator('#password').fill('fictional-password');
    await page.locator('#login').click();
    await heldDaysSeen;
    await page.locator('#logout').click();
    await page.locator('#email').fill('reader@example.invalid');
    await page.locator('#password').fill('fictional-password');
    await page.locator('#login').click();
    await page.waitForFunction(() => (document.querySelector('#log').textContent.match(/La autorización de cada posición/g) || []).length >= 3);
    await page.waitForFunction(() => !document.querySelector('#password').value);
    const newSessionLog = await page.locator('#log').textContent();
    await page.waitForTimeout(1_100);
    assert.equal(await page.locator('#log').textContent(), newSessionLog, 'a held request from the previous session cannot write into the new session log');
    assert.equal(loginCalls, 4, 'the overlapping login created a fresh session without reusing the prior request');
  } finally {
    await browser?.close();
    await context?.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
