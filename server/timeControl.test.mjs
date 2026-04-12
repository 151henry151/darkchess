import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTimeControl, DEFAULT_TIME_CONTROL } from './timeControl.js';

test('parseTimeControl parses M+I', () => {
  const a = parseTimeControl('10+0');
  assert.equal(a.initialMs, 10 * 60 * 1000);
  assert.equal(a.incrementMs, 0);
  assert.equal(a.label, '10+0');
  const b = parseTimeControl('3+2');
  assert.equal(b.incrementMs, 2000);
});

test('parseTimeControl rejects garbage', () => {
  assert.equal(parseTimeControl(''), null);
  assert.equal(parseTimeControl('blitz'), null);
});

test('DEFAULT_TIME_CONTROL', () => {
  assert.equal(DEFAULT_TIME_CONTROL.label, '10+0');
});
