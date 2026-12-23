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
        [releasedId]: { slot: '01', releaseAt: past, publishedRevision: revision, state: 'published', kind: 'event' },
        [futureId]: { slot: '02', releaseAt: future, publishedRevision: revision, state: 'published', kind: 'event' },
      },
      eventDrafts: { [futureId]: { details: fake } },
      eventPublications: {
        [releasedId]: { revision, releaseAt: past, details: fake, media: { sample: 'aGVsbG8=' } },
        [futureId]: { revision, releaseAt: future, details: fake, media: { sample: 'aGVsbG8=' } },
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
    assert.equal((await assertSucceeds(get(ref(reader, `eventPublications/${releasedId}/media/sample`)))).val(), 'aGVsbG8=');
    await assertFails(get(ref(reader, `eventPublications/${futureId}/details`)));
    await assertFails(get(ref(reader, `eventPublications/${futureId}/media/sample`)));
    assert.equal((await assertSucceeds(get(ref(admin, `eventDrafts/${futureId}`)))).val().details.title, fake.title);
    await assertFails(update(ref(reader), { [`eventSchedule/${futureId}/state`]: 'retired' }));
    await assertSucceeds(update(ref(admin), { [`eventSchedule/${releasedId}/state`]: 'retired', 'eventDiscoveries/01': null }));
    await assertFails(get(ref(reader, 'eventDiscoveries/01')));
    await assertFails(get(ref(reader, `eventPublications/${releasedId}/details`)));
    await assertFails(get(ref(reader, `eventPublications/${releasedId}/media/sample`)));
  } finally { await env.cleanup(); }
});

test('draft schedule changes stay private and publish as one atomic transition', async () => {
  const rules = await readFile(new URL('../database.rules.json', import.meta.url), 'utf8');
  const env = await initializeTestEnvironment({ projectId, database: { rules } });
  try {
    await env.clearDatabase();
    const admin = env.authenticatedContext('admin').database();
    const reader = env.authenticatedContext('reader').database();
    const anonymous = env.unauthenticatedContext().database();
    const eventId = 'c0ffee00-0000-4000-8000-000000000001';
    const oldRelease = Date.now() - 10_000;
    const draftRelease = Date.now() - 5_000;
    const newRevision = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    await env.withSecurityRulesDisabled(async (ctx) => set(ref(ctx.database()), {
      settings: { roles: { admin: 'admin', reader: 'reader' } },
      eventSchedule: { [eventId]: { slot: '01', releaseAt: oldRelease, draftReleaseAt: oldRelease, publishedRevision: revision, state: 'published', kind: 'event' } },
      eventDrafts: { [eventId]: { details: fake } },
      eventPublications: { [eventId]: { revision, releaseAt: oldRelease, details: fake } },
      eventDiscoveries: { '01': { eventId, revision, releaseAt: oldRelease } },
    }));

    await assertSucceeds(update(ref(admin), {
      [`eventSchedule/${eventId}/draftReleaseAt`]: draftRelease,
      [`eventSchedule/${eventId}/pendingRevision`]: newRevision,
    }));
    const scheduleAfterDraft = (await assertSucceeds(get(ref(admin, `eventSchedule/${eventId}`)))).val();
    assert.equal(scheduleAfterDraft.releaseAt, oldRelease);
    assert.equal(scheduleAfterDraft.draftReleaseAt, draftRelease);
    assert.equal((await assertSucceeds(get(ref(reader, 'eventDiscoveries/01')))).val().releaseAt, oldRelease);

    const next = { ...fake, title: 'Revisión ficticia' };
    const staleRevision = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
    await assertFails(update(ref(admin), {
      [`eventPublications/${eventId}`]: { revision: staleRevision, releaseAt: draftRelease, details: next, media: { sample: 'bmV4dA==' } },
      [`eventSchedule/${eventId}/releaseAt`]: draftRelease,
      [`eventSchedule/${eventId}/state`]: 'published',
      'eventDiscoveries/01': { eventId, revision: staleRevision, releaseAt: draftRelease },
    }));
    assert.equal((await assertSucceeds(get(ref(reader, 'eventDiscoveries/01')))).val().revision, revision);
    assert.equal((await assertSucceeds(get(ref(reader, `eventPublications/${eventId}/details`)))).val().title, fake.title);

    await assertSucceeds(update(ref(admin), {
      [`eventPublications/${eventId}`]: { revision: newRevision, releaseAt: draftRelease, details: next, media: { sample: 'bmV4dA==' } },
      [`eventSchedule/${eventId}/releaseAt`]: draftRelease,
      [`eventSchedule/${eventId}/state`]: 'published',
      [`eventSchedule/${eventId}/publishedRevision`]: newRevision,
      'eventDiscoveries/01': { eventId, revision: newRevision, releaseAt: draftRelease },
    }));
    assert.equal((await assertSucceeds(get(ref(reader, 'eventDiscoveries/01')))).val().revision, newRevision);
    assert.equal((await assertSucceeds(get(ref(reader, `eventPublications/${eventId}/details`)))).val().title, next.title);
    assert.equal((await assertSucceeds(get(ref(reader, `eventPublications/${eventId}/media/sample`)))).val(), 'bmV4dA==');

    const denyInconsistent = async () => {
      await assertFails(get(ref(reader, 'eventDiscoveries/01')));
      await assertFails(get(ref(reader, `eventPublications/${eventId}/details`)));
      await assertFails(get(ref(reader, `eventPublications/${eventId}/media/sample`)));
    };
    await env.withSecurityRulesDisabled(async (ctx) => update(ref(ctx.database()), { 'eventDiscoveries/01/releaseAt': draftRelease + 1 }));
    await denyInconsistent();
    await env.withSecurityRulesDisabled(async (ctx) => update(ref(ctx.database()), { 'eventDiscoveries/01/releaseAt': draftRelease, 'eventDiscoveries/01/revision': staleRevision }));
    await denyInconsistent();
    await env.withSecurityRulesDisabled(async (ctx) => update(ref(ctx.database()), { 'eventDiscoveries/01/revision': newRevision, [`eventPublications/${eventId}/releaseAt`]: draftRelease + 1 }));
    await denyInconsistent();
    await env.withSecurityRulesDisabled(async (ctx) => update(ref(ctx.database()), { [`eventPublications/${eventId}/releaseAt`]: draftRelease, [`eventSchedule/${eventId}/releaseAt`]: draftRelease + 1 }));
    await denyInconsistent();
    await env.withSecurityRulesDisabled(async (ctx) => update(ref(ctx.database()), { [`eventSchedule/${eventId}/releaseAt`]: draftRelease, [`eventSchedule/${eventId}/publishedRevision`]: staleRevision }));
    await denyInconsistent();
    await env.withSecurityRulesDisabled(async (ctx) => update(ref(ctx.database()), { [`eventSchedule/${eventId}/publishedRevision`]: newRevision }));
    assert.equal((await assertSucceeds(get(ref(reader, 'eventDiscoveries/01')))).val().revision, newRevision);

    const absent = '00000000-0000-4000-8000-000000000099';
    assert.equal((await assertSucceeds(get(ref(admin, `eventPublications/${absent}/details`)))).val(), null);
    await assertFails(get(ref(reader, `eventPublications/${absent}/details`)));
    await assertFails(get(ref(anonymous, `eventPublications/${absent}/details`)));
  } finally { await env.cleanup(); }
});

test('countdowns use authorized values supplied at runtime', () => {
  assert.equal(remainingTime(1000, 0), '0d 00h 00m 01s');
  assert.equal(elapsedRelationship(86460000, 0), '0 años · 0 meses · 1 días · 0 h · 1 min · 0 s');
  assert.equal(elapsedRelationship(86460000, undefined), 'Contador no disponible');
  assert.equal(elapsedRelationship(86460000, null), 'Contador no disponible');
  assert.equal(elapsedRelationship(86460000, 'fecha incorrecta'), 'Contador no disponible');
  assert.equal(elapsedRelationship(86460000, 8640000000000001), 'Contador no disponible');
  assert.equal(elapsedRelationship(Number.NaN, 0), 'Contador no disponible');
  assert.equal(elapsedRelationship(8640000000000001, 0), 'Contador no disponible');
  assert.equal(elapsedRelationship(1000, 2000), 'El contador aún no ha comenzado');
});
