import test from 'node:test';
import assert from 'node:assert/strict';
import { getMaxDrawdown, formatDrawdownDuration } from './drawdown.js';

test('calculates drawdown percentage and duration until recovery', () => {
  const result = getMaxDrawdown([
    { pnl: -1000, closeTime: 1000 },
    { pnl: -500, closeTime: 1600 },
    { pnl: 1500, closeTime: 2800 },
  ], 100000);
  assert.equal(result.percentage, 1.5);
  assert.equal(result.durationMs, 1800000);
  assert.equal(result.ongoing, false);
});

test('marks the deepest unrecovered drawdown as ongoing through the latest trade', () => {
  const result = getMaxDrawdown([
    { pnl: -1000, closeTime: 1000 },
    { pnl: -500, closeTime: 1900 },
  ], 100000);
  assert.equal(result.percentage, 1.5);
  assert.equal(result.durationMs, 900000);
  assert.equal(result.ongoing, true);
});

test('resets the drawdown clock after a new equity peak', () => {
  const result = getMaxDrawdown([
    { pnl: -1000, closeTime: 1000 },
    { pnl: 1000, closeTime: 1600 },
    { pnl: -2000, closeTime: 2200 },
  ], 100000);
  assert.equal(result.percentage, 2);
  assert.equal(result.durationMs, 600000);
  assert.equal(result.ongoing, true);
});

test('formats duration in minutes, hours, and days', () => {
  assert.equal(formatDrawdownDuration(45 * 60000), '45m');
  assert.equal(formatDrawdownDuration(125 * 60000), '2h 5m');
  assert.equal(formatDrawdownDuration(26 * 60 * 60000), '1d 2h');
  assert.equal(formatDrawdownDuration(null), 'Duration unavailable');
});

test('uses the first trade entry as the initial equity peak time', () => {
  const result = getMaxDrawdown([
    { pnl: -1000, openTime: 900, closeTime: 1200 },
  ], 100000);
  assert.equal(result.durationMs, 300000);
  assert.equal(result.ongoing, true);
});
