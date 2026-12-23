import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { get, ref, set, update } from 'firebase/database';
import { days } from '../docs/advent.js';

const projectId = 'demo-love-advent';
const databaseEmulator = 'http://127.0.0.1:9000';
const adminUid = 'migration-test-admin';
const readerUid = 'migration-test-reader';
const legacyRevision = 'cce91a38-81f4-4886-a0c7-8f0217721030';

async function setEmulatorRules(rulesText) {
  const response = await fetch(`${databaseEmulator}/.settings/rules.json?ns=${projectId}`, {
    method: 'PUT',
    headers: { authorization: 'Bearer owner', 'content-type': 'application/json' },
    body: rulesText,
  });
  const responseText = await response.text();
  assert.equal(response.status, 200, `Emulator rule update failed: ${responseText}`);
}

function makeLegacySnapshot() {
  const now = Date.now();
  const schedule = Object.fromEntries(days.map((day) => [day, now + (Number(day) - 1) * 86_400_000]));
  schedule['01'] = now - 60_000;
  const drafts = Object.fromEntries(days.map((day) => [day, { details: { title: '', body: '', voucher: '' } }]));
  return {
    settings: {
      roles: { [adminUid]: 'admin', [readerUid]: 'reader' },
      days: schedule,
    },
    welcome: {
      title: 'Calendario ficticio de ensayo',
      paragraphs: ['Datos de prueba; no hay recuerdos ni cartas personales.'],
      button: 'Abrir prueba',
      dedication: 'Texto de ensayo',
    },
    drafts,
    publications: {
      '01': {
        revision: legacyRevision,
        details: { title: 'Carta antigua ficticia', body: 'Contenido anterior de prueba.', voucher: '' },
        media: { photo: 'Zg==' },
      },
    },
  };
}

const waitUntil = async (target) => {
  const delay = target - Date.now() + 200;
  if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
};

test('isolated migration rehearsal backs up, applies rules/config, unlocks three events and rolls back', { timeout: 90_000 }, async () => {
  const legacyRules = await readFile(new URL('./fixtures/legacy-calendar.rules.json', import.meta.url), 'utf8');
  const targetRules = await readFile(new URL('../database.rules.json', import.meta.url), 'utf8');
  const env = await initializeTestEnvironment({ projectId, database: { rules: legacyRules } });
  const backupDirectory = await mkdtemp(resolve(tmpdir(), 'love-advent-migration-backup-'));
  try {
    await env.clearDatabase();
    const initialData = makeLegacySnapshot();
    await env.withSecurityRulesDisabled(async (admin) => set(ref(admin.database()), initialData));

    // Export and read back a disposable backup before changing rules or adding data.
    let originalSnapshot;
    await env.withSecurityRulesDisabled(async (admin) => { originalSnapshot = await get(ref(admin.database())); });
    const backupPath = resolve(backupDirectory, 'realtime-database-backup.json');
    await writeFile(backupPath, JSON.stringify(originalSnapshot.val(), null, 2), 'utf8');
    const backup = JSON.parse(await readFile(backupPath, 'utf8'));
    assert.deepEqual(backup, initialData, 'the backup round-trips the fictional legacy tree');

    const legacyReader = env.authenticatedContext(readerUid).database();
    const legacyAdmin = env.authenticatedContext(adminUid).database();
    const daysBefore = (await assertSucceeds(get(ref(legacyReader, 'settings/days')))).val();
    assert.deepEqual(Object.keys(daysBefore).sort(), [...days].sort(), 'the legacy calendar has all 24 day IDs');
    assert.equal((await assertSucceeds(get(ref(legacyReader, 'publications/01/details')))).val().body, 'Contenido anterior de prueba.');
    assert.equal((await assertSucceeds(get(ref(legacyReader, 'publications/01/media/photo')))).val(), 'Zg==');
    assert.equal((await assertSucceeds(get(ref(legacyAdmin, 'drafts/24/details')))).val().title, '');
    await assertFails(get(ref(legacyReader, 'drafts/24')));

    // Apply the candidate rules to the emulator, then add a private fictional config.
    await setEmulatorRules(targetRules);
    const migratedReader = env.authenticatedContext(readerUid).database();
    const migratedAdmin = env.authenticatedContext(adminUid).database();
    assert.deepEqual((await assertSucceeds(get(ref(migratedReader, 'settings/days')))).val(), daysBefore);
    assert.equal((await assertSucceeds(get(ref(migratedReader, 'publications/01/details')))).val().body, 'Contenido anterior de prueba.');
    assert.equal((await assertSucceeds(get(ref(migratedReader, 'publications/01/media/photo')))).val(), 'Zg==');
    await assertFails(get(ref(migratedReader, 'eventSchedule')));
    await assertFails(get(ref(migratedReader, 'eventDiscoveries')));

    const start = Date.now();
    const events = [
      { id: crypto.randomUUID(), slot: '01', offset: 5_000, presentation: 'letter' },
      { id: crypto.randomUUID(), slot: '02', offset: 10_000, presentation: 'night' },
      { id: crypto.randomUUID(), slot: '03', offset: 15_000, presentation: 'cover' },
    ].map((event, index) => ({
      ...event,
      releaseAt: start + event.offset,
      revision: crypto.randomUUID(),
      details: {
        title: `Evento ficticio ${index + 1}`,
        body: `Solo texto de prueba ${index + 1}.`,
        voucher: '',
        presentation: event.presentation,
      },
    }));

    for (const event of events) {
      await set(ref(migratedAdmin, `eventSchedule/${event.id}`), {
        slot: event.slot, releaseAt: event.releaseAt, draftReleaseAt: event.releaseAt,
        pendingRevision: event.revision, state: 'draft', kind: 'test',
      });
      await set(ref(migratedAdmin, `eventDrafts/${event.id}`), { details: event.details, media: {} });
      await update(ref(migratedAdmin), {
        [`eventPublications/${event.id}`]: { revision: event.revision, releaseAt: event.releaseAt, details: event.details },
        [`eventSchedule/${event.id}/state`]: 'published',
        [`eventSchedule/${event.id}/publishedRevision`]: event.revision,
        [`eventDiscoveries/${event.slot}`]: { eventId: event.id, revision: event.revision, releaseAt: event.releaseAt },
      });
    }

    for (const event of events) {
      await assertFails(get(ref(migratedReader, `eventDiscoveries/${event.slot}`)));
      await assertFails(get(ref(migratedReader, `eventPublications/${event.id}/details`)));
    }
    await assertFails(get(ref(migratedReader, 'eventPublications')));

    for (const [index, event] of events.entries()) {
      await waitUntil(event.releaseAt);
      const position = await assertSucceeds(get(ref(migratedReader, `eventDiscoveries/${event.slot}`)));
      assert.equal(position.val().eventId, event.id, `event in position ${event.slot} unlocks at its server timestamp`);
      const details = await assertSucceeds(get(ref(migratedReader, `eventPublications/${event.id}/details`)));
      assert.equal(details.val().title, `Evento ficticio ${index + 1}`);
      for (const future of events.slice(index + 1)) {
        await assertFails(get(ref(migratedReader, `eventDiscoveries/${future.slot}`)));
        await assertFails(get(ref(migratedReader, `eventPublications/${future.id}/details`)));
      }
      assert.deepEqual((await assertSucceeds(get(ref(migratedReader, 'settings/days')))).val(), daysBefore);
      assert.equal((await assertSucceeds(get(ref(migratedReader, 'publications/01/details')))).val().body, 'Contenido anterior de prueba.');
    }

    // Rehearse the operator-facing rollback: atomically retire and revoke every position.
    const retirement = {};
    for (const event of events) {
      retirement[`eventSchedule/${event.id}/state`] = 'retired';
      retirement[`eventDiscoveries/${event.slot}`] = null;
    }
    await update(ref(migratedAdmin), retirement);
    for (const event of events) {
      await assertFails(get(ref(migratedReader, `eventDiscoveries/${event.slot}`)));
      await assertFails(get(ref(migratedReader, `eventPublications/${event.id}/details`)));
    }

    // Restore only the disposable emulator from its saved baseline and return to legacy rules.
    await env.withSecurityRulesDisabled(async (admin) => set(ref(admin.database()), backup));
    await setEmulatorRules(legacyRules);
    const rolledBackReader = env.authenticatedContext(readerUid).database();
    assert.deepEqual((await assertSucceeds(get(ref(rolledBackReader, 'settings/days')))).val(), daysBefore);
    assert.equal((await assertSucceeds(get(ref(rolledBackReader, 'publications/01/details')))).val().body, 'Contenido anterior de prueba.');
    await assertFails(get(ref(rolledBackReader, 'eventDiscoveries/01')));
    await assertFails(get(ref(rolledBackReader, 'eventSchedule')));
    let finalSnapshot;
    await env.withSecurityRulesDisabled(async (admin) => { finalSnapshot = await get(ref(admin.database())); });
    assert.deepEqual(finalSnapshot.val(), backup, 'rollback restores the baseline without changing original calendar data');
  } finally {
    await env.cleanup();
    await rm(backupDirectory, { recursive: true, force: true });
  }
});
