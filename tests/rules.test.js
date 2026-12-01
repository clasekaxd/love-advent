import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { get, ref, set, update } from 'firebase/database';

const projectId = 'demo-love-advent';
const revision = '12345678-1234-1234-1234-123456789abc';
const details = { title: 'Prueba', body: 'Solo en el emulador.', voucher: '' };
const publicCopy = { revision, details, media: { photo: 'Zg==' } };

test('secures parent paths, roles, time and atomic publication', async () => {
  const rules = await readFile(new URL('../database.rules.json', import.meta.url), 'utf8');
  const env = await initializeTestEnvironment({ projectId, database: { rules } });
  try {
    await env.clearDatabase();
    const now = Date.now();
    await env.withSecurityRulesDisabled(async (context) => {
      await set(ref(context.database()), {
        settings: { roles: { admin: 'admin', reader: 'reader' }, days: { '01': now - 7 * 86400000, '24': now + 86400000 } },
        welcome: { title: 'Prueba' },
        drafts: { '01': { details, media: { photo: 'Zg==' } } },
        publications: { '01': publicCopy, '24': publicCopy },
      });
    });
    const reader = env.authenticatedContext('reader').database();
    const admin = env.authenticatedContext('admin').database();
    const anonymous = env.unauthenticatedContext().database();
    const outsider = env.authenticatedContext('unknown').database();
    const read = (db, path) => get(path ? ref(db, path) : ref(db));

    for (const db of [anonymous, outsider]) {
      for (const path of ['welcome', 'settings/days', 'drafts/01/details', 'publications/01/details', 'publications/01/media/photo']) {
        await assertFails(read(db, path));
      }
    }
    for (const db of [reader, admin]) {
      for (const path of ['', 'settings', 'settings/roles', 'publications', 'publications/01', 'publications/01/media',
        'publications/24', 'publications/24/details', 'publications/24/revision', 'publications/24/media', 'publications/24/media/photo']) {
        await assertFails(read(db, path));
      }
    }
    for (const path of ['drafts', 'drafts/01', 'drafts/01/details', 'drafts/01/media/photo', 'workflow', 'workflow/01', 'settings/roles/admin']) {
      await assertFails(read(reader, path));
    }
    assert.equal((await assertSucceeds(read(reader, 'publications/01/details'))).val().body, details.body);
    assert.equal((await assertSucceeds(read(reader, 'publications/01/media/photo'))).val(), 'Zg==');
    await assertSucceeds(read(admin, 'drafts/01/details'));
    await assertFails(set(ref(reader, 'drafts/01/details'), details));
    await assertFails(set(ref(reader, 'publications/01/details'), details));
    await assertFails(set(ref(admin, 'settings/days/24'), now - 1));
    await assertFails(set(ref(admin, 'settings/roles/unknown'), 'admin'));
    await assertFails(set(ref(admin, 'publications/25'), publicCopy));

    await assertFails(update(ref(admin), {
      'publications/01': { ...publicCopy, media: { photo: 'A'.repeat(8388612) } },
      'workflow/01': revision,
    }));
    assert.equal((await assertSucceeds(read(admin, 'workflow/01'))).val(), null);
    assert.equal((await assertSucceeds(read(reader, 'publications/01/media/photo'))).val(), 'Zg==');

    await assertSucceeds(set(ref(admin, 'drafts/01/details'), { ...details, body: 'Borrador distinto.' }));
    assert.equal((await assertSucceeds(read(reader, 'publications/01/details'))).val().body, details.body);

    await assertSucceeds(update(ref(admin), {
      'publications/01': { ...publicCopy, details: { ...details, body: 'Versión aprobada.' } },
      'workflow/01': revision,
    }));
    assert.equal((await assertSucceeds(read(admin, 'workflow/01'))).val(), revision);
    assert.equal((await assertSucceeds(read(reader, 'publications/01/details'))).val().body, 'Versión aprobada.');

    await env.withSecurityRulesDisabled(async (context) => {
      await set(ref(context.database(), 'settings/days/24'), now - 1);
    });
    assert.equal((await assertSucceeds(read(reader, 'publications/24/revision'))).val(), revision);
    await assertSucceeds(read(reader, 'publications/24/media/photo'));
  } finally {
    await env.cleanup();
  }
});
