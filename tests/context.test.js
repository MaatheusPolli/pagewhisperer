import test from 'node:test';
import assert from 'node:assert/strict';
import { selectContext } from '../services/context.js';

test('retrieves matching passage beyond the opening without exceeding budget', () => {
  const text = 'Introduction. '.repeat(1000) + ' Warranty lasts 24 months. ';
  const result = selectContext(text, 'How long is the warranty?');
  assert.ok(result.includes('Warranty lasts 24 months'));
  assert.ok(result.length <= 5000);
});
test('short texts stay intact and unmatched questions use the opening', () => {
  assert.equal(selectContext('short page', 'question'), 'short page');
  const text = 'abc '.repeat(3000);
  assert.equal(selectContext(text, 'unmatched'), text.slice(0, 5000));
});
