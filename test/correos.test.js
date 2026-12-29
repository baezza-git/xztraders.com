import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { memoryAccounts } from '../src/cuentas.js';
import { MIN_GAP_MS, SEQUENCES, lifecycleEmail, mailContent, planFor, runMailJob, stageOf, unsubOk, unsubToken } from '../src/correos.js';
import { handleApi } from '../src/handler.js';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 1, 16, 7);
const env = { SESSION_SECRET: 's'.repeat(40), SUPABASE_URL: 'x', SUPABASE_SERVICE_KEY: 'x', RESEND_API_KEY: 'x' };
const member = (stats) => ({ ok: true, stats: { deposited: true, lifetime: 500, lastTrade: T0 - DAY, ...stats } });

describe('emails automáticos: fase de cada socio', () => {
  it('uid, deposito, operar, activo e inactivo', () => {
    assert.equal(stageOf({ ok: true, stats: { pending: 'not_registered' } }, T0).stage, 'uid');
    assert.equal(stageOf({ ok: false }, T0).stage, 'uid');
    assert.equal(stageOf(member({ deposited: false, lifetime: 0 }), T0).stage, 'deposito');
    assert.equal(stageOf(member({ lifetime: 0, lastTrade: null }), T0).stage, 'operar');
    assert.equal(stageOf(member({}), T0).stage, 'activo');
    const ina = stageOf(member({ lastTrade: T0 - 31 * DAY }), T0);
    assert.equal(ina.stage, 'inactivo');
    assert.equal(ina.since, T0 - DAY);
    assert.equal(ina.days, 31);
    assert.equal(stageOf({ ok: true, stats: { master: true, deposited: true } }, T0).stage, null);
  });
});

describe('emails automáticos: calendario', () => {
  // Simula la tarea diaria durante 40 días con la misma fase.
  const simulate = (stage, info = {}, days = 40, start = {}) => {
    let acc = { id: 'a', ...start };
    const sent = [];
    for (let d = 0; d <= days; d++) {
      const now = T0 + d * DAY + (d % 3) * 60_000 - (d % 2) * 120_000; // el cron no siempre a la misma hora
      const { patch, mail } = planFor(acc, { stage, ...info }, now);
      acc = { ...acc, ...patch };
      if (mail) {
        sent.push(d);
        acc.mail_last_at = new Date(now).toISOString();
        acc.mail_step = mail.step + 1;
      }
    }
    return sent;
  };
  it('cada fase manda sus 6 emails en los días previstos y para', () => {
    assert.deepEqual(simulate('uid', {}, 60), [1, 3, 7, 12, 20, 30]);
    assert.deepEqual(simulate('deposito', {}, 60), [1, 4, 10, 15, 22, 35]);
    assert.deepEqual(simulate('operar', {}, 60), [1, 3, 8, 13, 20, 30]);
  });
  it('inactivo: desde que cumple 30 días sin operar', () => {
    assert.deepEqual(simulate('inactivo', { since: T0 }, 60), [0, 7, 14, 21, 30, 45]);
  });
  it('quien ya recibió los 3 de antes: los nuevos, uno cada 2 días como mínimo', () => {
    // Lleva 40 días en «deposito» con los 3 de antes: el 4.º ya toca, el 5.º 2 días después.
    assert.deepEqual(simulate('deposito', {}, 20, { mail_stage: 'deposito', mail_stage_at: new Date(T0 - 40 * DAY).toISOString(), mail_step: 3, mail_last_at: new Date(T0 - 30 * DAY).toISOString() }), [0, 2, 4]);
  });
  it('activo: nada, salvo la enhorabuena al llegar desde el embudo', () => {
    assert.deepEqual(simulate('activo'), []);
    assert.deepEqual(simulate('activo', {}, 5, { mail_stage: 'operar', mail_stage_at: new Date(T0 - 9 * DAY).toISOString(), mail_step: 3 }), [0]);
  });
  it('nunca dos emails en menos de 2 días, ni con el cambio de fase', () => {
    const acc = { id: 'a', mail_stage: 'uid', mail_stage_at: new Date(T0 - 9 * DAY).toISOString(), mail_step: 3, mail_last_at: new Date(T0 - DAY).toISOString() };
    assert.equal(planFor(acc, { stage: 'deposito' }, T0 + DAY).mail, null); // día 1 de deposito, pero ayer hubo email
    assert.ok(planFor({ ...acc, mail_stage: 'deposito', mail_stage_at: new Date(T0).toISOString(), mail_step: 0 }, { stage: 'deposito' }, T0 + 2 * DAY).mail);
    assert.ok(MIN_GAP_MS > DAY);
  });
});

describe('emails automáticos: textos', () => {
  it('cada email tiene asunto, botón y enlace de baja; sin premios ni promesas', () => {
    for (const [stage, seq] of Object.entries({ ...SEQUENCES, activo: [0] })) {
      seq.forEach((_, step) => {
        const email = lifecycleEmail(env, { id: 'acc-1', exchange: 'bingx' }, { stage, step, days: 45 });
        assert.ok(email.subject && email.html.includes('/baja/#u=acc-1&t='), `${stage} ${step}`);
        assert.match(email.headers['List-Unsubscribe'], /\/api\/baja\?u=acc-1&t=/);
        assert.equal(email.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
        assert.ok(email.text.includes('Dejar de recibir'));
        assert.doesNotMatch(email.text, /premio|torneo|reto|garantiz|ganar[aá]s|beneficios? asegurad/i);
        assert.doesNotMatch(email.text, /LBANK/); // el exchange de la cuenta (BingX)
      });
    }
    assert.equal(mailContent('uid', 6, { ex: 'LBANK' }), null);
  });
  const all = (ex) => Object.entries(SEQUENCES).flatMap(([stage, seq]) => seq.map((_, step) => ({ stage, step, c: mailContent(stage, step, { ex, days: 45 }) })));
  it('6 modelos distintos por fase, sin asuntos repetidos', () => {
    for (const ex of ['LBANK', 'BingX']) {
      const list = all(ex);
      assert.equal(list.length, 24);
      assert.ok(list.every((m) => m.c && m.c.subject && m.c.title && m.c.button && m.c.path.startsWith('/socios/')), ex);
      assert.equal(new Set(list.map((m) => m.c.subject)).size, 24, `${ex}: asuntos repetidos`);
    }
  });
  it('reglas: cashback «10 % de la comisión» solo en LBANK; «No es un pago» en el depósito; riesgo al hablar del mercado', () => {
    const text = (m) => [m.c.subject, m.c.preheader, m.c.title, ...[].concat(m.c.intro), ...(m.c.points || []), m.c.foot || '', m.c.note || ''].join(' ');
    for (const m of all('LBANK')) {
      const t = text(m);
      if (/cashback/i.test(t)) assert.match(t, /10 % de la comisión/, `${m.stage}-${m.step}`);
      assert.doesNotMatch(t, /del volumen|torneo|racha|premio|miedo y codicia|win rate|garantiz|seguro que ganas|copy ?trading|recomendado/i, `${m.stage}-${m.step}`);
      if (/no espera|se mueve|se ha movido/i.test(t)) assert.ok(m.c.note, `${m.stage}-${m.step}: falta el aviso de riesgo`);
      if (m.stage === 'deposito') assert.match(m.c.foot, /No es un pago/, `${m.stage}-${m.step}`);
    }
    assert.ok(all('LBANK').some((m) => /cashback.*10 % de la comisión/.test(text(m))), 'LBANK: el cashback sale');
    for (const m of all('BingX')) {
      const t = text(m);
      assert.doesNotMatch(t, /cashback|LBANK|ranking semanal/i, `BingX ${m.stage}-${m.step}: el cashback y el ranking son de LBANK`);
      assert.doesNotMatch(t, /copy ?trading/i);
      assert.notEqual(m.c.path, '/socios/ranking/');
    }
    assert.ok(all('BingX').some((m) => /futuros fáciles y transparentes/i.test(text(m))));
    assert.ok(all('LBANK').some((m) => m.c.note && /No es una recomendación de inversión/.test(m.c.note)));
  });
  it('el último de cada fase lo dice («último»), y el de inactivo es la despedida', () => {
    for (const stage of ['uid', 'deposito', 'operar']) assert.match(mailContent(stage, 5, { ex: 'LBANK' }).subject, /[Úú]ltim/);
    assert.equal(mailContent('inactivo', 5, { ex: 'LBANK', days: 75 }).subject, '¿Seguimos contando contigo?');
    assert.match(mailContent('inactivo', 5, { ex: 'LBANK', days: 75 }).intro[0], /75 días/);
  });
});

describe('emails automáticos: tarea diaria y baja', () => {
  it('revisa, envía, guarda la fase y respeta la baja', async () => {
    const accounts = memoryAccounts();
    const a = await accounts.insert({ email: 'a@x.com', exchange: 'lbank', uid: 'LBA1' });
    const b = await accounts.insert({ email: 'b@x.com', exchange: 'lbank', uid: 'LBA2' });
    const c = await accounts.insert({ email: 'c@x.com', exchange: 'lbank', uid: 'LBA3' });
    for (const r of [a, b, c]) await accounts.update(r.id, { verified: true });
    await accounts.update(c.id, { mail_optout: true });
    const results = { LBA1: { ok: true, stats: { pending: 'not_registered' } }, LBA2: member({ deposited: false, lifetime: 0 }) };
    const sent = [];
    const mailer = async (m) => sent.push(m);
    const check = async (acc) => ({ result: results[acc.uid] });
    let now = T0;
    const run = () => runMailJob({ env, accounts, mailer, check, now: () => now, pauseMs: 0, sleep: async () => {} });
    let out = await run();
    assert.equal(out.checked, 2);
    assert.equal(sent.length, 0); // día 0: aún nada
    assert.equal((await accounts.byId(a.id)).mail_stage, 'uid');
    out = await run();
    assert.equal(out.skipped, 2); // ya revisadas hoy
    now = T0 + DAY;
    out = await run();
    assert.deepEqual(out.sent, { 'uid-1': 1, 'deposito-1': 1 });
    assert.deepEqual(sent.map((m) => m.to).sort(), ['a@x.com', 'b@x.com']);
    assert.equal((await accounts.byId(b.id)).mail_step, 1);
    // Se da de baja con el enlace del email
    const t = unsubToken(env, a.id);
    assert.ok(unsubOk(env, a.id, t) && !unsubOk(env, a.id, 'x'.repeat(32)) && !unsubOk(env, b.id, t));
    const res = await handleApi(new Request(`https://api.test/api/baja?u=${a.id}&t=${t}`, { method: 'POST', body: 'List-Unsubscribe=One-Click' }), env, { accounts });
    assert.deepEqual(await res.json(), { ok: true, optout: true });
    assert.equal((await accounts.byId(a.id)).mail_optout, true);
    const bad = await handleApi(new Request('https://api.test/api/baja', { method: 'POST', body: JSON.stringify({ u: a.id, t: 'x'.repeat(32) }) }), env, { accounts });
    assert.equal(bad.status, 400);
    const back = await handleApi(new Request('https://api.test/api/baja', { method: 'POST', body: JSON.stringify({ u: a.id, t, alta: true }) }), env, { accounts });
    assert.deepEqual(await back.json(), { ok: true, optout: false });
    // CORREOS_OFF lo apaga todo
    assert.equal((await runMailJob({ env: { ...env, CORREOS_OFF: '1' }, accounts, mailer, check })).off, true);
  });
  it('si el exchange no responde, no marca la cuenta como revisada', async () => {
    const accounts = memoryAccounts();
    const a = await accounts.insert({ email: 'a@x.com', exchange: 'lbank', uid: 'LBA1' });
    await accounts.update(a.id, { verified: true });
    const out = await runMailJob({ env, accounts, mailer: async () => {}, check: async () => ({ error: new Response('', { status: 502 }) }), now: () => T0, pauseMs: 0, sleep: async () => {} });
    assert.equal(out.errors, 1);
    assert.equal((await accounts.byId(a.id)).mail_checked_at, undefined);
  });
});
