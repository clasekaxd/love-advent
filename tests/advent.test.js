import test from 'node:test';
import assert from 'node:assert/strict';
import { days, fileLimit, letterLimit, writeLimit, prepareLetter, validateRawFiles, verifyWrite, mediaBlob, nextRefresh } from '../docs/advent.js';

const file = (id, size) => ({ id, name: id + '.png', size, type: 'image/png', base64: Buffer.alloc(size).toString('base64') });

test('preserves all 24 day IDs and chooses the next refresh without relying on a timezone setting', () => {
  assert.equal(days.length, 24);
  assert.equal(days[0], '01');
  assert.equal(days.at(-1), '24');
  assert.equal(nextRefresh({ '01': 12000, '02': 98000 }, 10000), 2150);
  assert.equal(nextRefresh({ '01': 12000, '02': 98000 }, 90000), 8150);
  assert.equal(nextRefresh({}, 10000), 60000);
});

test('enforces original and Base64 limits, including padding when several files meet the cap', () => {
  const full = file('a', fileLimit);
  const rest = file('b', letterLimit - fileLimit);
  const result = prepareLetter({ title: 'á' }, [full, rest]);
  assert.equal(Object.values(result.media).reduce((sum, item) => sum + item.length, 0), 11184812);
  assert.ok(verifyWrite({ 'publications/01': result, 'workflow/01': 'revision' }) < writeLimit);
  assert.throws(() => prepareLetter({}, [full, rest, file('c', 1)]), /8 MiB/);
  assert.throws(() => validateRawFiles([{ ...full, size: fileLimit + 1 }]), /6 MiB/);
  assert.throws(() => prepareLetter({}, [{ ...full, base64: full.base64 + 'AAAA' }]), /Base64/);
  assert.throws(() => prepareLetter({}, [{ ...rest, base64: 'Zg==' }]), /Base64/);
  assert.throws(() => validateRawFiles([{ ...rest, type: 'image/svg+xml' }]), /formato/);
});

test('measures the complete JSON write in UTF-8 bytes', () => {
  assert.equal(verifyWrite({ a: '💛' }), Buffer.byteLength(JSON.stringify({ a: '💛' })));
  assert.throws(() => verifyWrite({ a: 'é'.repeat(writeLimit / 2) }), /escritura/);
});

test('decodes supported media and rejects wrong types and sizes', async () => {
  const blob = mediaBlob('Zm9v', 'image/png', 3);
  assert.equal(await blob.text(), 'foo');
  assert.throws(() => mediaBlob('Zm9v', 'image/svg+xml', 3));
  assert.throws(() => mediaBlob('Zg==', 'image/png', 2));
});
