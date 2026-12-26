import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { reportJobKey } from '../src/informe.js';
import cron, { config as cronConfig } from '../netlify/functions/informe-cron.mjs';
import job, { config as jobConfig } from '../netlify/functions/informe-job.mjs';

const SESSION_SECRET = 's'.repeat(40);

describe('informe diario: cron y función de fondo', () => {
  const realFetch = globalThis.fetch;
  const realEnv = process.env;
  let calls;
  beforeEach(() => {
    calls = [];
    process.env = { ...realEnv, SESSION_SECRET, REPORT_TO: 'informe@example.com', SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'x', RESEND_API_KEY: 'x' };
    globalThis.fetch = async (url, init = {}) => {
      calls.push({ url: String(url), init });
      if (String(url).endsWith('/api/informe-job')) return new Response(null, { status: 202 });
      return Response.json([]);
    };
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    process.env = realEnv;
  });
  const mails = () => calls.filter((c) => c.url.includes('api.resend.com'));
  const post = (headers = {}) => new Request('https://api.test/api/informe-job', { method: 'POST', headers });

  it('el cron solo lanza la función de fondo, con la clave (Netlify repite las programadas que tardan)', async () => {
    await cron(null, { site: { url: 'https://api.test' } });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.test/api/informe-job');
    assert.equal(calls[0].init.headers['x-informe-key'], reportJobKey({ SESSION_SECRET }));
    assert.equal(cronConfig.schedule, '37 7 * * *');
    assert.deepEqual(jobConfig, { background: true, path: '/api/informe-job' });
  });

  it('sin la clave buena no manda nada', async () => {
    await job(post());
    await job(post({ 'x-informe-key': 'mala' }));
    assert.equal(calls.length, 0);
  });

  it('con la clave manda un solo informe', async () => {
    await job(post({ 'x-informe-key': reportJobKey({ SESSION_SECRET }) }));
    assert.equal(mails().length, 1);
  });

  it('al mandarlo, suma informe:enviado (lo mira la vigilancia) y el email queda en el registro', async () => {
    await job(post({ 'x-informe-key': reportJobKey({ SESSION_SECRET }) }));
    const sums = calls.filter((c) => c.url.includes('/rpc/sumar_estadisticas')).map((c) => JSON.parse(c.init.body).p_valores);
    assert.ok(sums.some((v) => v['informe:enviado'] === 1));
    const saved = calls.filter((c) => c.url.endsWith('/rest/v1/registros')).flatMap((c) => JSON.parse(c.init.body));
    assert.ok(saved.some((r) => r.evento === 'email_enviado' && r.datos.tipo === 'informe'));
  });

  it('sin REPORT_TO no manda nada y queda como error', async () => {
    delete process.env.REPORT_TO;
    await job(post({ 'x-informe-key': reportJobKey({ SESSION_SECRET }) }));
    assert.equal(mails().length, 0);
  });
});
