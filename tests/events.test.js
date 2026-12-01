import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { get, ref, set, query, orderByChild, endAt, limitToFirst, orderByKey, startAt, equalTo, limitToLast } from 'firebase/database';
import { remainingTime, elapsedRelationship } from '../docs/events.js';

const projectId = 'demo-love-advent';
const eventId = 'b7a21374-9ccf-4cab-b354-222222222222';
const futureId = '45e7dbb2-0fc0-475b-87ab-333333333333';
const revision = 'be2d03db-a205-4a46-8df6-444444444444';
const details = { title: 'Título ficticio', body: 'Texto ficticio', voucher: '', presentation: 'letter' };

test('generic event index and content enforce authorization and server time', async () => {
  const rules = await readFile(new URL('../database.rules.json', import.meta.url), 'utf8');
  const env = await initializeTestEnvironment({ projectId, database: { rules } });
  try {
    await env.clearDatabase();
    const past = Date.now() - 15000;
    const future = Date.now() + 15000;
    await env.withSecurityRulesDisabled(async (context) => {
      await set(ref(context.database()), {
        settings: { roles: { admin: 'admin', reader: 'reader' }, days: { '01': past } },
        eventSchedule: {
          [eventId]: { releaseAt: past, kind: 'letter', label: 'Prueba' },
          [futureId]: { releaseAt: future, kind: 'letter', label: 'Prueba' },
        },
        eventDrafts: { [futureId]: { details } },
        eventPublications: {
          [eventId]: { releaseAt: past, revision, details, media: { file: 'Zg==' } },
          [futureId]: { releaseAt: future, revision, details, media: { file: 'Zg==' } },
        },
        eventIndex: {
          [eventId]: { releaseAt: past, revision },
          [futureId]: { releaseAt: future, revision },
        },
      });
    });
    const reader = env.authenticatedContext('reader').database();
    const admin = env.authenticatedContext('admin').database();
    const anon = env.unauthenticatedContext().database();
    const readPath = (db, path) => get(ref(db, path));
    const valid = (db, cutoff) => get(query(ref(db, 'eventIndex'), orderByChild('releaseAt'), endAt(cutoff), limitToFirst(3)));

    assert.deepEqual(Object.keys((await assertSucceeds(valid(reader, Date.now() - 1500))).val()), [eventId]);
    for (const db of [reader, anon]) {
      for (const path of ['eventIndex', 'eventSchedule', 'eventSchedule/' + futureId, 'eventDrafts/' + futureId,
        'eventPublications', 'eventPublications/' + futureId, 'eventPublications/' + futureId + '/details',
        'eventPublications/' + futureId + '/media/file', 'eventPublications/' + eventId,
        'eventPublications/' + eventId + '/media', 'eventIndex/' + futureId]) {
        await assertFails(readPath(db, path));
      }
    }
    await assertFails(valid(anon, Date.now() - 1500));
    await assertFails(valid(reader, future + 1000));
    await assertFails(get(query(ref(reader, 'eventIndex'), orderByChild('releaseAt'), endAt(Date.now() - 1500))));
    await assertFails(get(query(ref(reader, 'eventIndex'), orderByKey(), endAt('z'), limitToFirst(3))));
    await assertFails(get(query(ref(reader, 'eventIndex'), orderByChild('revision'), endAt(Date.now() - 1500), limitToFirst(3))));
    await assertFails(get(query(ref(reader, 'eventIndex'), orderByChild('releaseAt'), startAt(0), endAt(Date.now() - 1500), limitToFirst(3))));
    await assertFails(get(query(ref(reader, 'eventIndex'), orderByChild('releaseAt'), endAt(Date.now() - 1500), limitToLast(3))));
    await assertFails(get(query(ref(reader, 'eventIndex'), orderByChild('releaseAt'), equalTo(past), limitToFirst(3))));
    for (const path of ['eventSchedule/' + futureId, 'eventDrafts/' + futureId, 'eventIndex/' + futureId,
      'eventPublications/' + futureId, 'settings/roles/admin']) {
      await assertFails(set(ref(reader, path), { releaseAt: past, revision }));
    }
    assert.equal((await assertSucceeds(readPath(reader, 'eventPublications/' + eventId + '/details'))).val().title, details.title);
    assert.equal((await assertSucceeds(readPath(reader, 'eventPublications/' + eventId + '/media/file'))).val(), 'Zg==');
    await assertSucceeds(readPath(admin, 'eventDrafts/' + futureId));
    await assertSucceeds(readPath(admin, 'eventSchedule'));
    await assertFails(set(ref(admin, 'eventIndex/' + futureId), { releaseAt: past, revision }));
    await assertFails(set(ref(admin, 'eventPublications/' + futureId), { releaseAt: past, revision, details }));
    await env.withSecurityRulesDisabled(async (context) => {
      await set(ref(context.database(), 'eventSchedule/' + futureId + '/releaseAt'), Date.now() - 1000);
      await set(ref(context.database(), 'eventIndex/' + futureId + '/releaseAt'), Date.now() - 1000);
    });
    assert.ok((await assertSucceeds(readPath(reader, 'eventPublications/' + futureId + '/details'))).val());
  } finally {
    await env.cleanup();
  }
});

test('countdowns use authorized values supplied at runtime', () => {
  assert.equal(remainingTime(1000, 0), '0d 00h 00m 01s');
  assert.equal(elapsedRelationship(86460000, 0), '1 días, 0 horas y 1 minutos');
});
