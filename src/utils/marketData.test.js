import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMarketCsvText } from './marketData.js';

test('detects semicolon CSV, European dates and decimal commas', () => {
  const csv = [
    'Date;Time;Open;High;Low;Close;Volume',
    '02.12.2024;09:00;1,0500;1,0600;1,0400;1,0550;100',
  ].join('\n');
  const parsed = parseMarketCsvText(csv);
  assert.equal(parsed.candles.length, 1);
  assert.equal(parsed.candles[0].open, 1.05);
  assert.equal(parsed.candles[0].close, 1.055);
  assert.equal(new Date(parsed.candles[0].time * 1000).toISOString(), '2024-12-02T09:00:00.000Z');
  assert.equal(parsed.delimiter, ';');
  assert.equal(parsed.timestampsAreUtc, false);
});

test('loads headerless YYYYMMDD plus separate time in standard OHLC order', () => {
  const csv = [
    '20241202,09:00,1.0500,1.0600,1.0400,1.0550,100',
    '20241202,09:05,1.0550,1.0650,1.0500,1.0600,120',
  ].join('\n');
  const parsed = parseMarketCsvText(csv);
  assert.equal(parsed.candles.length, 2);
  assert.equal(parsed.headerDetected, false);
  assert.equal(parsed.candles[0].open, 1.05);
  assert.equal(parsed.candles[1].time - parsed.candles[0].time, 300);
});

test('recognizes alternate OHLC price headers and ISO timestamps', () => {
  const csv = [
    'Timestamp,Open Price,High Price,Low Price,Close Price',
    '2024-12-02T09:00:00Z,1.05,1.06,1.04,1.055',
  ].join('\n');
  const parsed = parseMarketCsvText(csv);
  assert.equal(parsed.candles.length, 1);
  assert.equal(parsed.timestampsAreUtc, true);
  assert.equal(parsed.candles[0].close, 1.055);
});


test('detects a real tab character as the CSV delimiter', () => {
  const csv = [
    'Time\tOpen\tHigh\tLow\tClose',
    '2024-12-02T09:00:00Z\t1.05\t1.06\t1.04\t1.055',
    '2024-12-02T09:01:00Z\t1.055\t1.065\t1.05\t1.06',
  ].join('\n');
  const parsed = parseMarketCsvText(csv);
  assert.equal(parsed.delimiter, '\t');
  assert.equal(parsed.candles.length, 2);
  assert.equal(parsed.candles[0].close, 1.055);
});

test('retains timezone interpretation per row in mixed UTC and broker-local files', () => {
  const csv = [
    'Timestamp,Open,High,Low,Close',
    '2024-12-02T09:00:00Z,1.05,1.06,1.04,1.055',
    '2024-12-02 12:01:00,1.055,1.065,1.05,1.06',
  ].join('\n');
  const parsed = parseMarketCsvText(csv);
  assert.equal(parsed.candles.length, 2);
  assert.equal(parsed.candles[0].timestampIsUtc, true);
  assert.equal(parsed.candles[1].timestampIsUtc, false);
  assert.equal(parsed.timestampsAreUtc, false);
});


test('sorts mixed-zone rows by their normalized UTC instants', () => {
  const csv = [
    'Timestamp,Open,High,Low,Close',
    '2024-12-02T12:00:00Z,1.05,1.06,1.04,1.055',
    '2024-12-02 12:01:00,1.055,1.065,1.05,1.06',
  ].join('\n');
  const parsed = parseMarketCsvText(csv);
  assert.equal(parsed.candles.length, 2);
  const normalized = parsed.candles.map(candle => candle.time - (candle.timestampIsUtc ? 0 : 10800));
  assert.ok(normalized[0] < normalized[1]);
});


test('reports missing one-minute intervals with bounded gap details', () => {
  const csv = [
    'Timestamp,Open,High,Low,Close',
    '2024-12-02T09:00:00Z,1.05,1.06,1.04,1.055',
    '2024-12-02T09:01:00Z,1.055,1.065,1.05,1.06',
    '2024-12-02T09:05:00Z,1.06,1.07,1.05,1.065',
    '2024-12-02T09:08:00Z,1.065,1.075,1.06,1.07',
  ].join('\n');
  const parsed = parseMarketCsvText(csv);
  assert.equal(parsed.gapCount, 2);
  assert.equal(parsed.missingMinuteCount, 5);
  assert.equal(parsed.gaps[0].missingMinutes, 3);
  assert.equal(parsed.gaps[1].missingMinutes, 2);
});
