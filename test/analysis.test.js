import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { tradingAnalysis } from '../src/analysis.js';
import { DAY_MS, dayStart } from '../src/history.js';

const NOW = Date.UTC(2026, 11, 23, 12);
const today = dayStart(NOW);

describe('análisis del trading', () => {
  it('días, racha, mejor día, días de más y órdenes límite', () => {
    const days = {};
    const fees = {};
    for (let i = 0; i < 30; i++) {
      if (i === 3 || i === 10) continue; // dos días sin operar
      const d = today - i * DAY_MS;
      days[d] = i === 5 ? 4_000_000 : 1_000_000; // un día de más
      fees[d] = days[d] * 0.0004; // mitad límite, mitad taker
    }
    const a = tradingAnalysis(days, fees, NOW);
    assert.equal(a.d30, 28);
    assert.equal(a.vol30, 31_000_000);
    assert.equal(a.streak, 3);
    assert.deepEqual(a.best, [today - 5 * DAY_MS, 4_000_000]);
    assert.equal(a.spikes, 1);
    assert.equal(a.limit, 50);
    assert.equal(a.dow.reduce((s, p) => s + p, 0) >= 98, true);
  });

  it('sin comisiones no estima las órdenes límite; sin volumen, todo a cero', () => {
    assert.equal(tradingAnalysis({ [today]: 100 }, {}, NOW).limit, null);
    const a = tradingAnalysis({}, {}, NOW);
    assert.equal(a.d30, 0);
    assert.equal(a.dow, null);
  });
});
