// The repository is public: no file, data fixtures included, may hold private process notes.
// See scripts/check-public-text.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { scan, scanText } from '../scripts/check-public-text.mjs';

test('finds process text in data files', () => {
  const hits = scanText('test/data/x.json', '{"note": "Waits for the owner\'s saved copy (approvals line 155)."}');
  assert.deepEqual(hits.map((h) => h.term), ['site-owner', 'approvals-line']);
});

test('leaves plain uses alone', () => {
  assert.deepEqual(scanText('a.json', '{"owner": "CVS Health", "note": "the owner of the pharmacy"}'), []);
});

test('this repository holds no private process text', () => {
  assert.deepEqual(scan(fileURLToPath(new URL('..', import.meta.url))), []);
});
