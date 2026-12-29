// Cuenta de demostración (src/demo.js, UID «PACOMASTER»): datos de ejemplo
// para enseñar la plataforma al máximo nivel, sin preguntar a LBANK y siempre
// iguales para el mismo día.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEMO_UID, demoStats, isDemoUid } from '../src/demo.js';
import { TIERS } from '../src/tiers.js';
import { dayStart, DAY_MS } from '../src/history.js';

const NOW = Date.UTC(2026, 11, 29, 12);

describe('demo.js: cuenta de demostración', () => {
  it('reconoce el UID con espacios y en minúsculas; nada más', () => {
    assert.equal(DEMO_UID, 'PACOMASTER');
    for (const u of ['PACOMASTER', ' pacomaster ', 'Paco Master']) assert.equal(isDemoUid(u), true, u);
    for (const u of [null, undefined, '', 'PACOMASTER1', 'LBA32323', 123]) assert.equal(isDemoUid(u), false, String(u));
  });

  it('nivel máximo, con depósito, completo y con rango y cashback', () => {
    const s = demoStats(NOW);
    assert.equal(s.tierId, TIERS[TIERS.length - 1].id);
    assert.equal(s.deposited, true);
    assert.equal(s.complete, true);
    assert.ok(typeof s.rango === 'string' && s.rango.length > 0);
    assert.ok(s.lifetime > 0 && s.month > 0);
    assert.ok(s.cashback && typeof s.cashback === 'object');
    assert.equal(s.since, dayStart(NOW) - 300 * DAY_MS);
  });

  it('siempre lo mismo para el mismo momento (no cambia al recargar)', () => {
    assert.deepEqual(demoStats(NOW), demoStats(NOW));
  });

  it('el día en curso no tiene comisión todavía; el de ayer sí, 2 h después de cerrarse (como LBANK)', () => {
    const today = dayStart(NOW);
    const days = (s) => s.cashback.days.map((d) => d[0]);
    const s = demoStats(NOW);
    assert.ok(s.cashback.days.length > 20);
    assert.ok(!days(s).includes(today), 'sin el día de hoy');
    assert.ok(days(s).includes(today - DAY_MS), 'con el de ayer');
    // Justo al cerrar el día de ayer (menos de 2 h): aún no.
    const early = demoStats(today + 3_600_000);
    assert.ok(!days(early).includes(today - DAY_MS));
  });
});
