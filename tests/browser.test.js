import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, extname, sep } from 'node:path';
import { once } from 'node:events';
import { chromium, webkit } from 'playwright';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { set, ref } from 'firebase/database';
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
