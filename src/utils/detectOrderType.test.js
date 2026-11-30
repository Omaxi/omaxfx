import test from 'node:test';
import assert from 'node:assert/strict';
import { detectOrderType } from './detectOrderType.js';

test('automatically detects all four pending order combinations', () => {
  assert.equal(detectOrderType('buy', 101, 100), 'stop');
  assert.equal(detectOrderType('buy', 99, 100), 'limit');
  assert.equal(detectOrderType('sell', 99, 100), 'stop');
  assert.equal(detectOrderType('sell', 101, 100), 'limit');
});

test('entry at market price is a market order', () => {
  assert.equal(detectOrderType('buy', 100, 100), 'market');
  assert.equal(detectOrderType('sell', 100, 100), 'market');
});

test('rejects invalid prices and side', () => {
  assert.equal(detectOrderType('buy', 0, 100), null);
  assert.equal(detectOrderType('buy', 101, 0), null);
  assert.equal(detectOrderType('long', 101, 100), null);
});
