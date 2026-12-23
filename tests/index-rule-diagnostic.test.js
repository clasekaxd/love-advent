import test from 'node:test';
import assert from 'node:assert/strict';
import { initializeTestEnvironment, assertSucceeds } from '@firebase/rules-unit-testing';
import { get, ref, set, query, orderByChild, endAt, limitToFirst } from 'firebase/database';

const projectId = 'demo-love-advent';
const predicates = [
  ['role only', "auth != null && root.child('roles').child(auth.uid).val() == 'reader'", true],
  ['ordering field', "auth != null && root.child('roles').child(auth.uid).val() == 'reader' && query.orderByChild == 'releaseAt'", true],
  ['numeric endAt present', "auth != null && root.child('roles').child(auth.uid).val() == 'reader' && query.orderByChild == 'releaseAt' && query.endAt != null", true],
  ['endAt equals numeric constant', "auth != null && root.child('roles').child(auth.uid).val() == 'reader' && query.orderByChild == 'releaseAt' && query.endAt == 1000", true],
  ['endAt equals numeric string', "auth != null && root.child('roles').child(auth.uid).val() == 'reader' && query.orderByChild == 'releaseAt' && query.endAt == '1000'", false],
  ['endAt not greater than constant', "auth != null && root.child('roles').child(auth.uid).val() == 'reader' && query.orderByChild == 'releaseAt' && query.endAt < 1001", false],
  ['endAt numeric constant', "auth != null && root.child('roles').child(auth.uid).val() == 'reader' && query.orderByChild == 'releaseAt' && query.endAt <= 1000", false],
  ['endAt <= server now', "auth != null && root.child('roles').child(auth.uid).val() == 'reader' && query.orderByChild == 'releaseAt' && query.endAt <= now", false],
];

for (const [label, predicate, expectedAllow] of predicates) test(`isolated rule predicate: ${label}`, async () => {
  const rules = { rules: { '.read': false, '.write': false, roles: { '.read': false }, index: {
    '.indexOn': ['releaseAt'], '.read': predicate,
  } } };
  const env = await initializeTestEnvironment({ projectId, database: { rules: JSON.stringify(rules) } });
  try {
    await env.withSecurityRulesDisabled(async (context) => {
      await set(ref(context.database()), { roles: { reader: 'reader' }, index: { fake: { releaseAt: 500, revision: 'fake' } } });
    });
    const reader = env.authenticatedContext('reader').database();
    const q = query(ref(reader, 'index'), orderByChild('releaseAt'), endAt(1000), limitToFirst(1));
    if (expectedAllow) {
      const result = await assertSucceeds(get(q));
      assert.deepEqual(Object.keys(result.val()), ['fake']);
    } else {
      await assert.rejects(get(q), /Permission denied/);
    }
  } finally { await env.cleanup(); }
});
