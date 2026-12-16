import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { get, ref, set } from 'firebase/database';

const projectId = 'demo-love-advent';
const id = 'a4d2f70b-823d-4c28-9a7f-123456789abc';
const futureId = 'c0f1a886-9618-4ed1-a7c2-abcdefabcdef';
const retiredId = '2fb4d917-62fd-4c6a-9a11-eeeeeeeeeeee';
const revision = 'fake-revision-01';
const data = {
  roles: { admin: 'admin' },
  schedule: {
    [id]: { slot: '01', releaseAt: 1, state: 'published' },
    [futureId]: { slot: '02', releaseAt: 4102444800000, state: 'published' },
    [retiredId]: { slot: '03', releaseAt: 1, state: 'retired' },
  },
  drafts: { [futureId]: { details: { title: 'fake draft' } } },
  positions: {
    '01': { eventId: id, revision },
    '02': { eventId: futureId, revision },
    '03': { eventId: retiredId, revision },
  },
  published: {
    [id]: { revision, details: { title: 'Fake released title', body: 'Fictional test text' } },
    [futureId]: { revision, details: { title: 'FAKE FUTURE SECRET' } },
    [retiredId]: { revision, details: { title: 'FAKE RETIRED SECRET' } },
  },
};

test('isolated generic positions enforce server-time discovery and hierarchy denial over SDK and REST', async () => {
  const rules = await readFile(new URL('../prototypes/positions.rules.json', import.meta.url), 'utf8');
  const env = await initializeTestEnvironment({ projectId, database: { rules } });
  try {
    await env.clearDatabase();
    const signup = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true }) });
    assert.equal(signup.status, 200);
    const { localId: readerUid, idToken } = await signup.json();
    await env.withSecurityRulesDisabled(async (ctx) => {
      await set(ref(ctx.database()), { ...data, roles: { ...data.roles, [readerUid]: 'reader' } });
    });
    const reader = env.authenticatedContext(readerUid).database();
    const admin = env.authenticatedContext('admin').database();
    const anon = env.unauthenticatedContext().database();
    assert.equal((await assertSucceeds(get(ref(reader, 'positions/01')))).val().eventId, id);
    for (const slot of ['02', '03', '04']) await assertFails(get(ref(reader, `positions/${slot}`)));
    for (const path of ['positions', 'schedule', 'published', `published/${futureId}`, `published/${retiredId}`, `drafts/${futureId}`]) await assertFails(get(ref(reader, path)));
    await assertFails(get(ref(reader)));
    await assertFails(get(ref(anon, 'positions/01')));
    assert.equal((await assertSucceeds(get(ref(reader, `published/${id}/details`)))).val().body, 'Fictional test text');
    await assertFails(get(ref(reader, `published/${futureId}/details`)));
    await assertFails(get(ref(reader, `published/${retiredId}/details`)));
    assert.equal((await assertSucceeds(get(ref(admin, `drafts/${futureId}`)))).val().details.title, 'fake draft');

    // Emulator REST auth override models a reader without local-device time input.
    const rest = async (path) => fetch(`http://127.0.0.1:9000/${path}.json?ns=${projectId}&auth=${encodeURIComponent(idToken)}`);
    const released = await rest('positions/01');
    assert.equal(released.status, 200);
    assert.equal((await released.json()).eventId, id);
    const future = await rest('positions/02');
    const missing = await rest('positions/04');
    const retired = await rest('positions/03');
    for (const response of [future, missing, retired]) {
      assert.equal(response.status, 401);
      assert.deepEqual(await response.json(), { error: 'Permission denied' });
    }
    assert.equal((await rest('positions')).status, 401);
    assert.equal((await rest(`published/${futureId}/details`)).status, 401);
    assert.equal((await rest(`published/${id}/details`)).status, 200);
    const forgedClock = await fetch(`http://127.0.0.1:9000/positions/02.json?ns=${projectId}&auth=${encodeURIComponent(idToken)}&now=4102444800001`);
    assert.equal(forgedClock.status, 401);
    assert.deepEqual(await forgedClock.json(), { error: 'Permission denied' });

    // An unauthenticated REST request is rejected for the same released position.
    const anonymous = await fetch(`http://127.0.0.1:9000/positions/01.json?ns=${projectId}`);
    assert.equal(anonymous.status, 401);
  } finally { await env.cleanup(); }
});
