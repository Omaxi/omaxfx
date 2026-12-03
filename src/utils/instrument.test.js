import test from 'node:test';
import assert from 'node:assert/strict';
import { getPnlMultiplier, getPricePrecision, getPriceTickSize } from './instrument.js';

test('broker-provided precision and tick size take precedence over symbol heuristics', () => {
  const specs = { XAUUSD: { precision: 2, tickSize: 0.01 } };
  assert.equal(getPricePrecision('XAUUSD', specs), 2);
  assert.equal(getPriceTickSize('XAUUSD', specs), 0.01);
});

test('known cross-currency quotes require an explicit conversion rate', () => {
  assert.equal(Number.isNaN(getPnlMultiplier('EURJPY', {
    EURJPY: { contractSize: 100000, quoteCurrency: 'JPY', accountCurrency: 'USD' },
  })), true);
  assert.equal(getPnlMultiplier('EURJPY', {
    EURJPY: { contractSize: 100000, quoteCurrency: 'JPY', accountCurrency: 'USD', quoteToAccountRate: 0.0067 },
  }), 670);
});

test('same-currency account specifications use a conversion rate of one', () => {
  assert.equal(getPnlMultiplier('EURUSD', {
    EURUSD: { contractSize: 100000, quoteCurrency: 'USD', accountCurrency: 'USD' },
  }), 100000);
});
