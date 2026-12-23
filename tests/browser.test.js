import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, extname, sep } from 'node:path';
import { once } from 'node:events';
import { chromium, webkit } from 'playwright';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { get, set, update, ref } from 'firebase/database';
import { days } from '../docs/advent.js';

const projectId = 'demo-love-advent';
const authHost = 'http://127.0.0.1:9099';
const docs = resolve('docs');
const examplePassword = 'OnlyForTheLocalEmulator2026';
const sampleRevision = '12345678-1234-1234-1234-123456789abc';
const mediaFixtures = {
  audio: { filename: 'clip.wav', type: 'audio/wav' },
  video: { filename: 'clip.mp4', type: 'video/mp4' },
};
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.webp': 'image/webp', '.svg': 'image/svg+xml' };

async function createAccount(role) {
  const username = `${role}-${crypto.randomUUID()}`;
  const email = `${username}@loveadvent.example`;
  const result = await fetch(`${authHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=key`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: examplePassword, returnSecureToken: true }),
  });
  assert.equal(result.ok, true);
  return { username, uid: (await result.json()).localId };
}

async function startFrontend() {
  const config = `export const firebaseConfig = ${JSON.stringify({
    apiKey: 'key',
    authDomain: `${projectId}.firebaseapp.com`,
    databaseURL: `https://${projectId}.firebaseio.com`,
    projectId,
    appId: '1:123:web:123',
  })};
  export const emulator = { auth: '${authHost}', host: '127.0.0.1', port: 9000 };`;
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    const filename = resolve(docs, path.replace(/^\/love-advent\//, '') || 'index.html');
    if (!filename.startsWith(docs + sep)) return response.writeHead(404).end();
    try {
      const body = filename === resolve(docs, 'firebase-config.js') ? config : await readFile(filename);
      response.writeHead(200, { 'content-type': types[extname(filename)] || 'application/octet-stream' }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, url: `http://127.0.0.1:${server.address().port}/love-advent/` };
}

async function routeSdk(context) {
  await context.route(/^https:\/\/www\.gstatic\.com\/firebasejs\/13\.4\.0\/firebase-(app|auth|database)\.js$/, async (route) => {
    const filename = route.request().url().split('/').at(-1);
    await route.fulfill({
      path: resolve('node_modules/firebase', filename),
      headers: { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' },
    });
  });
}

async function signIn(page, username) {
  await page.getByLabel('Nombre de usuario').fill(` ${username.toUpperCase()} `);
  await page.getByLabel('Contraseña').fill(examplePassword);
  await page.getByRole('button', { name: /Iniciar sesión/ }).click();
  try {
    await page.getByRole('heading', { name: 'Calendario de prueba' }).waitFor();
  } catch (error) {
    throw new Error(await page.locator('#login-status').textContent(), { cause: error });
  }
}

async function assertNoOverflow(page) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
}

function getRequests(page) {
  const paths = [];
  page.on('websocket', (socket) => socket.on('framesent', ({ payload }) => {
    try {
      const frame = JSON.parse(String(payload));
      if (frame.d?.b?.p && (frame.d.a === 'g' || frame.d.a === 'q')) paths.push(frame.d.b.p);
    } catch {
      // Firebase also sends protocol framing and keepalive messages.
    }
  }));
  return paths;
}

for (const [engine, browserType, viewport] of [
  ['Chromium', chromium, { width: 390, height: 844 }],
  ['WebKit', webkit, { width: 375, height: 812 }],
]) {
  test(`${engine} mobile reads, unlocks and restores the session`, { timeout: 85_000, skip: process.env.LOVE_ADVENT_ENGINE && process.env.LOVE_ADVENT_ENGINE !== engine }, async () => {
    const rules = await readFile(new URL('../database.rules.json', import.meta.url), 'utf8');
    const env = await initializeTestEnvironment({ projectId, database: { rules } });
    const dataDir = await mkdtemp(resolve(tmpdir(), 'love-advent-browser-'));
    const frontend = await startFrontend();
    let context;
    try {
      const [reader, admin] = await Promise.all([createAccount('reader'), createAccount('admin')]);
      const attachments = {};
      const media = {};
      for (const [id, file] of Object.entries(mediaFixtures)) {
        const data = await readFile(resolve('tests/fixtures', file.filename));
        attachments[id] = { name: file.filename, type: file.type, size: data.length };
        media[id] = data.toString('base64');
      }
      const options = { viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
      if (engine === 'Chromium' && process.env.LOVE_ADVENT_CHROMIUM) options.executablePath = process.env.LOVE_ADVENT_CHROMIUM;
      context = await browserType.launchPersistentContext(dataDir, options);
      await routeSdk(context);
      const page = await context.newPage();
      page.setDefaultTimeout(12_000);
      const socketPaths = getRequests(page);
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await env.clearDatabase();
      const now = Date.now();
      const sampleEventId = '95d5fa63-071b-4237-9e4c-42d7d1b14f12';
      const clock = Object.fromEntries(days.map((day) => [day, now + 86400000 * Number(day)]));
      clock['01'] = now - 1000;
      clock['02'] = now + 15000;
      await env.withSecurityRulesDisabled(async (adminContext) => set(ref(adminContext.database()), {
        settings: { roles: { [reader.uid]: 'reader', [admin.uid]: 'admin' }, days: clock },
        eventSchedule: { [sampleEventId]: { slot: '01', releaseAt: now + 120000, state: 'draft', kind: 'event', label: 'Evento', presentation: 'letter' } },
        eventDrafts: { [sampleEventId]: { details: { title: '', body: '', voucher: '' }, media: {} } },
        welcome: { title: 'Calendario de prueba', paragraphs: ['Bienvenida ficticia del emulador.'], button: 'Abrir prueba', dedication: 'Dedicatoria de prueba' },
        drafts: { '01': { details: { title: '', body: '', voucher: '' } } },
        publications: {
          '01': { revision: sampleRevision, details: { title: 'Carta del emulador', body: 'Texto de prueba', voucher: 'Vale de prueba', attachments }, media },
          '02': { revision: sampleRevision, details: { title: 'Segunda carta', body: 'Texto de medianoche', voucher: '' } },
        },
      }));
      await page.goto(frontend.url);
      await page.waitForTimeout(500);
      if (errors.length) throw new Error(errors.join(" | "));
      await assertNoOverflow(page);
      await page.getByLabel('Nombre de usuario').fill(`${reader.username}@loveadvent.example`);
      await page.getByLabel('Contraseña').fill(examplePassword);
      await page.getByRole('button', { name: /Iniciar sesión/ }).click();
      await page.getByText('Introduce tu nombre de usuario sin el dominio.').waitFor();
      await signIn(page, reader.username);
      await page.getByRole('button', { name: 'Abrir prueba' }).click();
      assert.equal(await page.locator('.envelope').count(), 24);
      await page.getByRole('button', { name: '1 de diciembre de 2026, disponible', exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: '2 de diciembre de 2026, bloqueado', exact: true }).isDisabled(), true);
      assert.equal(await page.getByRole('button', { name: 'Editor' }).isVisible(), false);
      if (engine === 'Chromium') {
        const denied = await page.evaluate(async () => {
          const { getDatabase, get, ref } = await import('https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js');
          const realTime = Date.now;
          Date.now = () => realTime() + 60_000;
          try {
            await get(ref(getDatabase(), 'publications/02/details'));
            return false;
          } catch (error) {
            return String(error.code || error.message).toLowerCase().includes('permission');
          } finally {
            Date.now = realTime;
          }
        });
        assert.equal(denied, true, 'the emulator still denies a future letter with the browser clock advanced');
        await page.evaluate(async () => {
          const { getDatabase, goOffline } = await import('https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js');
          goOffline(getDatabase());
        });
        await page.getByText('Conectando para comprobar los sobres…').waitFor();
        await page.evaluate(async () => {
          const { getDatabase, goOnline } = await import('https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js');
          goOnline(getDatabase());
        });
        await page.waitForFunction(() => document.getElementById('calendar-status').textContent === '');
      }
      await assertNoOverflow(page);
      if (process.env.LOVE_ADVENT_SCREENSHOTS) {
        await mkdir(process.env.LOVE_ADVENT_SCREENSHOTS, { recursive: true });
        await page.screenshot({ path: resolve(process.env.LOVE_ADVENT_SCREENSHOTS, `antes-del-desbloqueo-${engine}.png`), fullPage: true });
        if (engine === 'Chromium') {
          const capture = async (name, fullPage = true) => page.screenshot({ path: resolve(process.env.LOVE_ADVENT_SCREENSHOTS, `${name}.png`), fullPage });
          await page.evaluate(() => {
            const list = document.getElementById('event-envelopes'); list.hidden = false;
            const envelope = document.createElement('button'); envelope.className = 'event-envelope'; envelope.textContent = 'Una carta para ti ✦'; list.append(envelope);
          });
          await capture('sobre-cerrado-ficticio');
          await page.evaluate(() => {
            document.getElementById('letter-title').textContent = 'Una carta de prueba';
            document.getElementById('letter-body').textContent = 'Contenido ficticio para revisar la presentación.';
            document.getElementById('event-countdown').hidden = false;
            document.getElementById('event-countdown').textContent = 'Cuenta atrás · 0d 00h 12m 34s';
            const dialog = document.getElementById('letter-dialog'); dialog.classList.add('event-surprise-letter'); dialog.showModal();
          });
          await page.waitForTimeout(1100);
          await capture('carta-abierta-y-cuenta-atras-ficticia', false);
          await page.evaluate(() => document.getElementById('letter-dialog').classList.add('event-night-letter'));
          await page.waitForTimeout(1100);
          await capture('celebracion-nocturna-ficticia', false);
          await page.evaluate(() => {
            document.getElementById('letter-dialog').close();
            document.getElementById('calendar-view').hidden = true;
            document.getElementById('event-cover-view').hidden = false;
            document.getElementById('event-cover-title').textContent = 'Nuestro pequeño universo';
            document.getElementById('event-cover-body').textContent = 'Una pantalla permanente con texto de prueba.';
            document.getElementById('relationship-time').textContent = '2 años · 4 meses · 12 días · 3 h · 28 min · 10 s';
          });
          await capture('transicion-y-espacio-permanente-ficticio');
          await page.setViewportSize({ width: 1440, height: 1000 });
          await capture('espacio-permanente-escritorio-ficticio');
          await page.setViewportSize(viewport);
          await page.evaluate(() => { document.querySelector('#event-envelopes').replaceChildren(); document.querySelector('#event-envelopes').hidden = true; });
          await page.evaluate(() => { document.getElementById('event-cover-view').hidden = true; document.getElementById('calendar-view').hidden = false; });
        }
      }
      await page.getByRole('button', { name: '1 de diciembre de 2026, disponible', exact: true }).click();
      await page.getByRole('dialog').getByText('Texto de prueba', { exact: true }).waitFor();
      assert.ok(socketPaths.some((path) => path.includes('/publications/01/details')), 'observed the letter read on the wire');
      assert.ok(!socketPaths.some((path) => path.includes('/media/')), 'opening the letter leaves attachments on the server');
      await page.getByRole('button', { name: 'Abrir clip.wav' }).click();
      await page.waitForFunction(() => document.querySelector('#letter-files audio')?.readyState >= 2);
      await page.getByRole('button', { name: 'Abrir clip.mp4' }).click();
      await page.waitForFunction(() => document.querySelector('#letter-files video')?.readyState >= 2);
      assert.ok(socketPaths.some((path) => path.endsWith('/media/audio')));
      assert.ok(socketPaths.some((path) => path.endsWith('/media/video')));
      await page.getByRole('button', { name: 'Cerrar carta' }).click();
      await page.getByText('1 de 24 cartas abiertas').waitFor();
      assert.equal(await page.locator('.bloom').count(), 1);
      await page.getByRole('button', { name: '2 de diciembre de 2026, disponible', exact: true }).waitFor({ timeout: 25_000 });
      assert.deepEqual(errors, []);
      await context.close();

      context = await browserType.launchPersistentContext(dataDir, options);
      await routeSdk(context);
      const reopened = await context.newPage();
      reopened.setDefaultTimeout(12_000);
      await reopened.goto(frontend.url);
      await reopened.getByRole('heading', { name: 'Calendario de prueba' }).waitFor();
      await reopened.getByRole('button', { name: 'Abrir prueba' }).click();
      await reopened.getByRole('button', { name: '1 de diciembre de 2026, leído', exact: true }).waitFor();
      await reopened.getByRole('button', { name: 'Cerrar sesión' }).click();
      await reopened.getByRole('button', { name: /Iniciar sesión/ }).waitFor();
      assert.equal(await reopened.locator('#welcome-title').textContent(), '');

      if (engine === 'Chromium') {
        await signIn(reopened, admin.username);
        await reopened.getByRole('button', { name: 'Editor', exact: true }).click();
        await reopened.locator('#event-editor-days').getByRole('button', { name: 'Evento', exact: true }).click();
        if (process.env.LOVE_ADVENT_SCREENSHOTS) await reopened.screenshot({ path: resolve(process.env.LOVE_ADVENT_SCREENSHOTS, 'panel-administracion-ficticio.png'), fullPage: true });
        await reopened.getByRole('button', { name: '3 de diciembre de 2026', exact: true }).click();
        await reopened.getByRole('button', { name: 'Programar', exact: true }).click();
        await reopened.getByText('Añade una carta, un vale o un archivo antes de programar.').waitFor();
        await reopened.locator('#editor-form').getByLabel('Título').fill('Solo en pruebas');
        await reopened.locator('#editor-form').getByLabel('Carta o recuerdo').fill('Contenido de prueba del editor');
        await reopened.locator('#attachments').setInputFiles({
          name: 'archivo.wav',
          mimeType: 'audio/wav',
          buffer: await readFile(resolve('tests/fixtures/clip.wav')),
        });
        await reopened.getByText('archivo.wav', { exact: true }).waitFor();
        await reopened.locator('#editor-form').getByRole('button', { name: 'Previsualizar' }).click();
        await reopened.getByRole('dialog').getByText('Contenido de prueba del editor').waitFor();
        await reopened.getByRole('button', { name: 'Cerrar carta' }).click();
        await reopened.locator('#editor-form').getByRole('button', { name: 'Guardar borrador' }).click();
        await reopened.getByText('Borrador guardado.').waitFor();
        await reopened.getByRole('button', { name: 'Programar', exact: true }).click();
        await reopened.getByRole('button', { name: 'Confirmar', exact: true }).click();
        await reopened.getByText('Publicación confirmada.', { exact: true }).waitFor();
        await reopened.getByRole('button', { name: 'Volver al calendario' }).click();
        assert.equal(await reopened.getByRole('button', { name: '3 de diciembre de 2026, bloqueado', exact: true }).isDisabled(), true);

        await reopened.getByRole('button', { name: 'Editor', exact: true }).click();
        await reopened.locator('#event-editor-days').getByRole('button', { name: 'Evento', exact: true }).click();
        const eventAdminDb = env.authenticatedContext(admin.uid).database();
        const draftBefore = (await get(ref(eventAdminDb, `eventSchedule/${sampleEventId}`))).val();
        const changedRelease = Math.ceil((Date.now() + 4 * 60 * 60 * 1000) / 60_000) * 60_000;
        const changedLocal = await reopened.evaluate((value) => {
          const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value)).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
          return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
        }, changedRelease);
        await reopened.locator('#event-editor input[name="releaseAt"]').fill(changedLocal);
        await reopened.locator('#event-editor input[name="title"]').fill('Borrador ficticio');
        await reopened.locator('#event-editor textarea[name="body"]').fill('Contenido sintético para publicación futura.');
        await reopened.locator('#event-editor').getByRole('button', { name: 'Guardar borrador' }).click();
        await reopened.getByText('Borrador guardado.', { exact: true }).waitFor();
        const afterDraft = (await get(ref(eventAdminDb, `eventSchedule/${sampleEventId}`))).val();
        assert.equal(afterDraft.releaseAt, draftBefore.releaseAt, 'draft edits do not change the active release time');
        assert.equal(afterDraft.state, 'draft', 'draft edits do not publish an event');
        assert.equal(afterDraft.draftReleaseAt, changedRelease, 'the private draft date is persisted');
        let publicationPrompt = '';
        reopened.once('dialog', async (dialog) => { publicationPrompt = dialog.message(); await dialog.accept(); });
        await reopened.locator('#event-editor').getByRole('button', { name: 'Publicar versión' }).click();
        await reopened.getByText('Publicación confirmada.', { exact: true }).waitFor();
        assert.ok(publicationPrompt.includes(new Date(changedRelease).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', dateStyle: 'long', timeStyle: 'short' })), 'the confirmation names the exact input date');
        const afterPublication = (await get(ref(eventAdminDb, `eventSchedule/${sampleEventId}`))).val();
        let discovery;
        await env.withSecurityRulesDisabled(async (adminContext) => { discovery = (await get(ref(adminContext.database(), `eventDiscoveries/${afterPublication.slot}`))).val(); });
        assert.equal(afterPublication.releaseAt, changedRelease);
        assert.equal(afterPublication.publishedRevision, discovery.revision);
        assert.equal(discovery.releaseAt, changedRelease);
        const readerDb = env.authenticatedContext(reader.uid).database();
        await assert.rejects(get(ref(readerDb, `eventDiscoveries/${afterPublication.slot}`)), /permission/i);
        await assert.rejects(get(ref(readerDb, `eventPublications/${sampleEventId}/details`)), /permission/i);
        await reopened.locator('#event-editor select[name="presentation"]').selectOption('cover');
        await reopened.locator('#event-editor').getByRole('button', { name: 'Previsualizar' }).click();
        assert.equal(await reopened.locator('#event-cover-title').textContent(), 'Borrador ficticio');
        await reopened.locator('#relationship-time').evaluate((node) => { node.textContent = 'Relación de ensayo'; });
        await reopened.getByRole('button', { name: 'Cerrar sesión' }).click();
        await reopened.getByRole('button', { name: /Iniciar sesión/ }).waitFor();
        assert.equal(await reopened.locator('#event-cover-title').textContent(), '');
        assert.equal(await reopened.locator('#event-cover-body').textContent(), '');
        assert.equal(await reopened.locator('#relationship-time').textContent(), '');
      }
    } finally {
      await context?.close();
      frontend.server.closeAllConnections();
      await new Promise((resolve) => frontend.server.close(resolve));
      await env.cleanup();
      await rm(dataDir, { recursive: true, force: true });
    }
  });
}

for (const [engine, browserType, viewport] of [
  ['Chromium', chromium, { width: 390, height: 844 }],
  ['WebKit', webkit, { width: 375, height: 812 }],
]) {
test(`${engine} three consecutive events unlock, survive reconnect and reload`, { timeout: 120_000, skip: process.env.LOVE_ADVENT_ENGINE && process.env.LOVE_ADVENT_ENGINE !== engine }, async () => {
  const rules = await readFile(new URL('../database.rules.json', import.meta.url), 'utf8');
  const env = await initializeTestEnvironment({ projectId, database: { rules } });
  const dataDir = await mkdtemp(resolve(tmpdir(), 'love-advent-three-events-'));
  const frontend = await startFrontend();
  let context;
  try {
    const reader = await createAccount('reader');
    const options = { viewport, deviceScaleFactor: 1, isMobile: true, hasTouch: true };
    if (engine === 'Chromium' && process.env.LOVE_ADVENT_CHROMIUM) options.executablePath = process.env.LOVE_ADVENT_CHROMIUM;
    context = await browserType.launchPersistentContext(dataDir, options);
    await routeSdk(context);
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    await env.clearDatabase();
    const base = Date.now();
    const entries = [
      { id: 'a89ba311-45b4-4a80-9be7-100000000001', slot: '01', releaseAt: base + 7000, presentation: 'letter', countdownTo: base + 25000 },
      { id: 'a89ba311-45b4-4a80-9be7-100000000002', slot: '02', releaseAt: base + 19000, presentation: 'night' },
      { id: 'a89ba311-45b4-4a80-9be7-100000000003', slot: '03', releaseAt: base + 31000, presentation: 'cover', relationshipStart: base - 86400000 * 400 },
    ];
    const schedule = Object.fromEntries(entries.map((item, index) => [item.id, { slot: item.slot, releaseAt: item.releaseAt, publishedRevision: `test-revision-${index + 1}`, state: 'published', kind: 'test', presentation: item.presentation }]));
    const publications = Object.fromEntries(entries.map((item, index) => [item.id, {
      releaseAt: item.releaseAt, revision: `test-revision-${index + 1}`,
      details: { title: `Ficción ${index + 1}`, body: `Contenido de prueba ${index + 1}`, voucher: '', presentation: item.presentation,
        ...(item.countdownTo ? { countdownTo: item.countdownTo } : {}), ...(item.relationshipStart ? { relationshipStart: item.relationshipStart } : {}) },
    }]));
    const positions = Object.fromEntries(entries.map((item, index) => [item.slot, { eventId: item.id, revision: `test-revision-${index + 1}`, releaseAt: item.releaseAt }]));
    const dayDates = Object.fromEntries(days.map((day) => [day, base + 86400000 * Number(day)]));
    dayDates['01'] = base - 1000;
    await env.withSecurityRulesDisabled(async (admin) => set(ref(admin.database()), {
      settings: { roles: { [reader.uid]: 'reader' }, days: dayDates },
      welcome: { title: 'Calendario de prueba', paragraphs: ['Solo contenido ficticio.'], button: 'Abrir prueba', dedication: 'Prueba visual' },
      drafts: { '01': { details: { title: '', body: '', voucher: '' } } },
      publications: { '01': { revision: sampleRevision, details: { title: 'Carta anterior', body: 'Texto antiguo ficticio', voucher: '' } } },
      eventSchedule: schedule, eventPublications: publications, eventDiscoveries: positions,
    }));
    await page.goto(frontend.url);
    // Let the module attach its submit handler before exercising login.
    await page.getByLabel('Nombre de usuario').waitFor();
    await page.waitForTimeout(500);
    await signIn(page, reader.username);
    await page.getByRole('button', { name: 'Abrir prueba' }).click();
    assert.equal(await page.locator('.envelope').count(), 24);
    assert.equal(await page.locator('.event-envelope').count(), 0, 'future positions stay absent before their server timestamps');
    const firstDeniedWithClockSkew = await page.evaluate(async (eventId) => {
      const { getDatabase, get, ref } = await import('https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js');
      const realNow = Date.now;
      Date.now = () => realNow() + 60_000;
      try { await get(ref(getDatabase(), `eventPublications/${eventId}/details`)); return false; }
      catch (error) { return String(error.code || error.message).toLowerCase().includes('permission'); }
      finally { Date.now = realNow; }
    }, entries[0].id);
    assert.equal(firstDeniedWithClockSkew, true, 'device clock changes cannot authorize a future event');

    await page.locator('.event-envelope').first().waitFor({ timeout: 15_000 });
    assert.equal(await page.locator('.event-envelope').count(), 1);
    assert.equal(await page.locator('#event-countdown').isVisible(), false, 'countdown stays hidden until the letter is opened');
    if (process.env.LOVE_ADVENT_SCREENSHOTS) await page.screenshot({ path: resolve(process.env.LOVE_ADVENT_SCREENSHOTS, 'e2e-sobre-disponible.png') });
    await page.locator('.event-envelope').first().click();
    await page.getByRole('dialog').getByText('Contenido de prueba 1').waitFor();
    assert.equal(await page.locator('#event-countdown').isVisible(), true, 'countdown is shown only after opening');
    if (process.env.LOVE_ADVENT_SCREENSHOTS) await page.screenshot({ path: resolve(process.env.LOVE_ADVENT_SCREENSHOTS, 'e2e-carta-abierta.png') });
    await page.getByRole('button', { name: 'Cerrar carta' }).click();
    await page.evaluate(async () => {
      const { getDatabase, goOffline } = await import('https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js');
      goOffline(getDatabase());
    });
    await page.waitForTimeout(11_000); // Let the active poll timer expire while disconnected.
    await page.evaluate(async () => {
      const { getDatabase, goOnline } = await import('https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js');
      goOnline(getDatabase());
    });
    await page.locator('.event-envelope').nth(1).waitFor({ timeout: 15_000 });
    assert.equal(await page.locator('.event-envelope').count(), 2, 'second experience appears after reconnect without page reload');
    await page.locator('.event-envelope').nth(1).click();
    await page.getByRole('dialog').getByText('Contenido de prueba 2').waitFor();
    assert.equal(await page.locator('#letter-dialog').evaluate((dialog) => dialog.classList.contains('event-night-letter')), true);
    if (process.env.LOVE_ADVENT_SCREENSHOTS) await page.screenshot({ path: resolve(process.env.LOVE_ADVENT_SCREENSHOTS, 'e2e-experiencia-nocturna.png') });
    // Keep the previous letter modal open. The next publication must close it before the cover transition.
    await page.getByRole('heading', { name: 'Ficción 3' }).waitFor({ timeout: 25_000 });
    assert.equal(await page.locator('#event-cover-view').isVisible(), true, 'third experience replaces the cover automatically');
    assert.equal(await page.locator('#letter-dialog').evaluate((dialog) => dialog.open), false, 'cover transition closes any previous modal');
    assert.equal(await page.locator('#letter-title').textContent(), '', 'cover transition clears old letter content');
    assert.equal(await page.locator('#letter-body').textContent(), '', 'cover transition clears old letter content');
    const firstRelationshipTime = await page.locator('#relationship-time').textContent();
    assert.match(firstRelationshipTime, /años/);
    await page.waitForTimeout(1_500);
    const laterRelationshipTime = await page.locator('#relationship-time').textContent();
    assert.notEqual(laterRelationshipTime, firstRelationshipTime, `visible relationship counter should advance: ${firstRelationshipTime} -> ${laterRelationshipTime}`);
    if (process.env.LOVE_ADVENT_SCREENSHOTS) await page.screenshot({ path: resolve(process.env.LOVE_ADVENT_SCREENSHOTS, `portada-movil-${engine}.png`) });

    await page.getByRole('button', { name: 'Ver las cartas' }).click();
    assert.equal(await page.locator('#calendar-view').isVisible(), true);
    assert.equal(await page.locator('#return-to-cover').isVisible(), true, 'calendar has a voluntary route back to the permanent cover');
    assert.equal(await page.locator('.event-envelope').count(), 2, 'both earlier secret letters remain in the calendar');
    if (process.env.LOVE_ADVENT_SCREENSHOTS) await page.screenshot({ path: resolve(process.env.LOVE_ADVENT_SCREENSHOTS, `calendario-con-secretos-${engine}.png`), fullPage: true });
    await page.locator('.event-envelope').first().click();
    await page.getByRole('dialog').getByText('Contenido de prueba 1').waitFor();
    await page.waitForTimeout(11_000);
    assert.equal(await page.locator('#letter-dialog').evaluate((dialog) => dialog.open), true, 'scheduled polls do not interrupt an open letter');
    assert.equal(await page.locator('#calendar-view').isVisible(), true, 'scheduled polls keep the user in the calendar');
    await page.evaluate(async () => {
      const { getDatabase, goOffline } = await import('https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js');
      goOffline(getDatabase());
    });
    await page.getByText('Conectando para comprobar los sobres…').waitFor();
    await page.evaluate(async () => {
      const { getDatabase, goOnline } = await import('https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js');
      goOnline(getDatabase());
    });
    await page.waitForTimeout(11_000);
    assert.equal(await page.locator('#letter-dialog').evaluate((dialog) => dialog.open), true, 'reconnection and another poll do not interrupt a letter');
    assert.equal(await page.locator('#calendar-view').isVisible(), true, 'reconnection respects the current session calendar choice');
    await page.getByRole('button', { name: 'Cerrar carta' }).click();
    await page.getByRole('button', { name: 'Volver a la portada' }).click();
    await page.getByRole('heading', { name: 'Ficción 3' }).waitFor();
    assert.equal(await page.locator('#return-to-cover').isVisible(), false, 'the voluntary return hides its own control');

    await page.getByRole('button', { name: 'Cerrar sesión' }).click();
    await page.getByRole('button', { name: /Iniciar sesión/ }).waitFor();
    await page.getByLabel('Nombre de usuario').fill(reader.username);
    await page.getByLabel('Contraseña').fill(examplePassword);
    await page.getByRole('button', { name: /Iniciar sesión/ }).click();
    await page.getByRole('heading', { name: 'Ficción 3' }).waitFor({ timeout: 15_000 });
    assert.equal(await page.locator('#event-cover-view').isVisible(), true, 'a new session automatically opens an already available cover');
    await env.withSecurityRulesDisabled(async (adminContext) => update(ref(adminContext.database()), {
      [`eventPublications/${entries[2].id}/details/relationshipStart`]: 'fixture-invalid-timestamp',
    }));
    await page.getByRole('button', { name: 'Ver las cartas' }).click();
    await page.getByRole('button', { name: 'Volver a la portada' }).click();
    await page.getByText('Contador no disponible', { exact: true }).waitFor();
    await env.withSecurityRulesDisabled(async (adminContext) => update(ref(adminContext.database()), {
      [`eventPublications/${entries[2].id}/details/relationshipStart`]: null,
    }));
    await page.getByRole('button', { name: 'Ver las cartas' }).click();
    await page.getByRole('button', { name: 'Volver a la portada' }).click();
    await page.getByText('Contador no disponible', { exact: true }).waitFor();

    await context.close();
    context = await browserType.launchPersistentContext(dataDir, options);
    await routeSdk(context);
    const reopened = await context.newPage();
    await reopened.goto(frontend.url);
    await reopened.getByRole('heading', { name: 'Ficción 3' }).waitFor({ timeout: 15_000 });
    await reopened.getByRole('button', { name: 'Ver las cartas' }).click();
    assert.equal(await reopened.getByRole('button', { name: 'Volver a leer ✦', exact: true }).count(), 2, 'the two opened event letters remain marked as read after reopening');
    await reopened.getByRole('button', { name: '1 de diciembre de 2026, disponible', exact: true }).waitFor();
    await reopened.getByRole('button', { name: '1 de diciembre de 2026, disponible', exact: true }).click();
    await reopened.getByRole('dialog').getByText('Texto antiguo ficticio').waitFor();
    assert.equal(await reopened.locator('.envelope').count(), 24, 'the original calendar remains reachable after the permanent transition');
  } finally {
    await context?.close();
    frontend.server.closeAllConnections();
    await new Promise((resolve) => frontend.server.close(resolve));
    await env.cleanup();
    await rm(dataDir, { recursive: true, force: true });
  }
});
}
