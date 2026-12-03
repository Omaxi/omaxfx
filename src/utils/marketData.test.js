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

test('detects tab-separated CSV using an actual tab delimiter', () => {
  const csv = [
    'Timestamp\tOpen\tHigh\tLow\tClose',
    '2024-01-01T00:00:00Z\t1.0\t1.2\t0.9\t1.1',
    '2024-01-01T00:01:00Z\t1.1\t1.3\t1.0\t1.2',
  ].join('\n');
  const parsed = parseMarketCsvText(csv);
  assert.equal(parsed.delimiter, '\t');
  assert.equal(parsed.candles.length, 2);
  assert.match(parsed.detectedFormat, /Tab separated/);
});

test('normalizes mixed UTC and broker-local timestamps per row before ordering and gap checks', () => {
  const csv = [
    'Timestamp,Open,High,Low,Close',
    '2024-01-01T00:00:00Z,1.0,1.2,0.9,1.1',
    '2024-01-01 03:01:00,1.1,1.3,1.0,1.2',
  ].join('\n');
  const parsed = parseMarketCsvText(csv);
  assert.equal(parsed.mixedTimestampZones, true);
  assert.equal(parsed.candles[0].timestampIsUtc, true);
  assert.equal(parsed.candles[1].timestampIsUtc, false);
  const normalized = parsed.candles.map(c => c.time - (c.timestampIsUtc ? 0 : 3 * 3600));
  assert.deepEqual(normalized, [Date.parse('2024-01-01T00:00:00Z') / 1000, Date.parse('2024-01-01T00:01:00Z') / 1000]);
  assert.equal(parsed.missingMinutes, 0);
});

test('reports missing one-minute intervals between market candles', () => {
  const csv = [
    'Timestamp,Open,High,Low,Close',
    '2024-01-01 00:00:00,1.0,1.2,0.9,1.1',
    '2024-01-01 00:03:00,1.1,1.3,1.0,1.2',
  ].join('\n');
  const parsed = parseMarketCsvText(csv);
  assert.equal(parsed.missingMinutes, 2);
  assert.equal(parsed.missingIntervals.length, 1);
  assert.equal(parsed.missingIntervals[0].missingMinutes, 2);
});

test('does not silently guess ambiguous day/month CSV dates', () => {
  const csv = [
    'Timestamp,Open,High,Low,Close',
    '03/04/2024 09:00,1.0,1.2,0.9,1.1',
    '13/04/2024 09:01,1.1,1.3,1.0,1.2',
  ].join('\\n');
  const parsed = parseMarketCsvText(csv);
  assert.equal(parsed.candles.length, 1);
  assert.equal(parsed.ambiguousDateRows, 1);
  assert.equal(parsed.invalidRows, 1);
  assert.equal(new Date(parsed.candles[0].time * 1000).toISOString(), '2024-04-13T09:01:00.000Z');
});
