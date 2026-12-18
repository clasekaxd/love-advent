import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { get, ref, set, update } from 'firebase/database';
import { remainingTime, elapsedRelationship } from '../docs/events.js';

const projectId = 'demo-love-advent';
const releasedId = 'b7a21374-9ccf-4cab-b354-222222222222';
const futureId = '45e7dbb2-0fc0-475b-87ab-333333333333';
const revision = 'be2d03db-a205-4a46-8df6-444444444444';
const fake = { title: 'Título ficticio', body: 'Texto ficticio', voucher: '', presentation: 'letter' };

test('integrated positions protect events and make withdrawal atomic', async () => {
  const rules = await readFile(new URL('../database.rules.json', import.meta.url), 'utf8');
  const env = await initializeTestEnvironment({ projectId, database: { rules } });
  try {
    await env.clearDatabase();
    const signup = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true }) });
    const { localId: uid, idToken } = await signup.json();
    const past = Date.now() - 15000, future = Date.now() + 15000;
    await env.withSecurityRulesDisabled(async (ctx) => set(ref(ctx.database()), {
      settings: { roles: { admin: 'admin', [uid]: 'reader' } },
      eventSchedule: {
        [releasedId]: { slot: '01', releaseAt: past, state: 'published', kind: 'event' },
        [futureId]: { slot: '02', releaseAt: future, state: 'published', kind: 'event' },
      },
      eventDrafts: { [futureId]: { details: fake } },
      eventPublications: {
        [releasedId]: { revision, releaseAt: past, details: fake },
        [futureId]: { revision, releaseAt: future, details: fake },
      },
      eventDiscoveries: { '01': { eventId: releasedId, revision, releaseAt: past }, '02': { eventId: futureId, revision, releaseAt: future } },
    }));
    const reader = env.authenticatedContext(uid).database();
    const admin = env.authenticatedContext('admin').database();
    const anon = env.unauthenticatedContext().database();
    assert.equal((await assertSucceeds(get(ref(reader, 'eventDiscoveries/01')))).val().eventId, releasedId);
    const rest = async (path) => fetch(`http://127.0.0.1:9000/${path}.json?ns=${projectId}&auth=${encodeURIComponent(idToken)}`);
    assert.equal((await rest('eventDiscoveries/01')).status, 200);
    for (const slot of ['02', '03', '04']) assert.equal((await rest(`eventDiscoveries/${slot}`)).status, 401);
    assert.equal((await rest(`eventPublications/${futureId}/details`)).status, 401);
    assert.equal((await rest('eventDiscoveries')).status, 401);
    for (const path of ['eventDiscoveries', 'eventSchedule', 'eventPublications', `eventPublications/${futureId}`, `eventPublications/${futureId}/details`, 'eventDiscoveries/02', 'eventDiscoveries/03']) await assertFails(get(ref(reader, path)));
    await assertFails(get(ref(anon, 'eventDiscoveries/01')));
    assert.equal((await assertSucceeds(get(ref(reader, `eventPublications/${releasedId}/details`)))).val().body, fake.body);
    await assertFails(get(ref(reader, `eventPublications/${futureId}/details`)));
    assert.equal((await assertSucceeds(get(ref(admin, `eventDrafts/${futureId}`)))).val().details.title, fake.title);
    await assertFails(update(ref(reader), { [`eventSchedule/${futureId}/state`]: 'retired' }));
    await env.withSecurityRulesDisabled(async (ctx) => update(ref(ctx.database()), { [`eventSchedule/${releasedId}/state`]: 'retired', 'eventDiscoveries/01': null }));
    await assertFails(get(ref(reader, 'eventDiscoveries/01')));
    await assertFails(get(ref(reader, `eventPublications/${releasedId}/details`)));
  } finally { await env.cleanup(); }
});

test('countdowns use authorized values supplied at runtime', () => {
  assert.equal(remainingTime(1000, 0), '0d 00h 00m 01s');
  assert.equal(elapsedRelationship(86460000, 0), '0 años · 0 meses · 1 días · 0 h · 1 min · 0 s');
});
