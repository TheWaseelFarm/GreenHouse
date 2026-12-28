import { describe, it, expect, beforeAll, afterEach, afterAll } from 'vitest';
import { createRequire } from 'node:module';
import nock from 'nock';
import { makeReq, makeRes, waitUntilEnded } from './helpers/http.js';
import { authedHeaders, TEST_SESSION_SECRET } from './helpers/auth.js';

const SUPA = 'https://test.supabase.co';
process.env.SUPABASE_URL = SUPA;
process.env.SUPABASE_KEY = 'test-key';
process.env.SESSION_SECRET = TEST_SESSION_SECRET;

const require = createRequire(import.meta.url);
const save = require('../_lib/handlers/harvest-save.js');
const list = require('../_lib/handlers/harvest-list.js');
const data = require('../api/data.js');

const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAg=';

beforeAll(() => nock.disableNetConnect());
afterAll(() => nock.enableNetConnect());
afterEach(() => nock.cleanAll());

const post = (body, headers = authedHeaders()) => makeReq({ method: 'POST', headers, body });

describe('api/data/harvest-save', () => {
  it('rejects an unauthenticated request (401)', async () => {
    const res = makeRes();
    await save(post({ variety: 'albion', gross_kg: 2 }, {}), res);
    expect(res.statusCode).toBe(401);
  });

  it('rejects non-POST (405)', async () => {
    const res = makeRes();
    await save(makeReq({ method: 'GET', headers: authedHeaders() }), res);
    expect(res.statusCode).toBe(405);
  });

  it('requires a known variety', async () => {
    const res = makeRes();
    await save(post({ variety: 'other', gross_kg: 2 }), res);
    expect(res.statusCode).toBe(400);
  });

  it('requires a positive total weight', async () => {
    const res = makeRes();
    await save(post({ variety: 'albion', gross_kg: '' }), res);
    expect(res.statusCode).toBe(400);
  });

  it('rejects rejected weight above total', async () => {
    const res = makeRes();
    await save(post({ variety: 'festival', gross_kg: 2, rejected_kg: 3 }), res);
    expect(res.statusCode).toBe(400);
  });

  it('saves a weighing without photos', async () => {
    let inserted;
    nock(SUPA).post('/rest/v1/harvest_logs', (b) => { inserted = b; return true; })
      .reply(201, [{ id: 'h1' }]);
    const res = makeRes();
    await save(post({ harvest_date: '2026-12-23', line: '3', variety: 'albion', gross_kg: '4.2', rejected_kg: '0.3', sample_g: '230', note: 'good' }), res);
    await waitUntilEnded(res);
    expect(res.statusCode).toBe(200);
    expect(inserted).toMatchObject({ harvest_date: '2026-12-23', entry_type: 'harvest', destination: null, line: 3, variety: 'albion', gross_kg: 4.2, rejected_kg: 0.3, sample_g: 230, note: 'good', photo_urls: [] });
  });

  it('defaults rejected weight to 0 and uploads photos', async () => {
    let inserted;
    nock(SUPA).post(/\/storage\/v1\/object\/plant-photos\/harvest\/2026\/12\/23\/.+\.jpg/).reply(200, { Key: 'x' });
    nock(SUPA).post('/rest/v1/harvest_logs', (b) => { inserted = b; return true; }).reply(201, [{ id: 'h2' }]);
    const res = makeRes();
    await save(post({ harvest_date: '2026-12-23', variety: 'festival', gross_kg: 5, photos: [PHOTO] }), res);
    await waitUntilEnded(res);
    expect(res.statusCode).toBe(200);
    expect(inserted.rejected_kg).toBe(0);
    expect(inserted.photo_urls).toHaveLength(1);
    expect(inserted.photo_urls[0]).toMatch(/\/storage\/v1\/object\/public\/plant-photos\/harvest\//);
  });

  it('records an outflow with destination and punnets', async () => {
    let inserted;
    nock(SUPA).post('/rest/v1/harvest_logs', (b) => { inserted = b; return true; }).reply(201, [{ id: 'o1' }]);
    const res = makeRes();
    await save(post({ entry_type: 'out', destination: 'grove', variety: 'albion', gross_kg: '3', punnets: '12', line: '2', rejected_kg: '1', sample_g: '200' }), res);
    await waitUntilEnded(res);
    expect(res.statusCode).toBe(200);
    expect(inserted).toMatchObject({ entry_type: 'out', destination: 'grove', gross_kg: 3, punnets: 12, rejected_kg: 0, line: null, sample_g: null });
  });

  it('requires a destination for an outflow', async () => {
    const res = makeRes();
    await save(post({ entry_type: 'out', variety: 'albion', gross_kg: 1 }), res);
    expect(res.statusCode).toBe(400);
  });

  it('records a fridge count, defaulting weight to punnets x 250 g', async () => {
    let inserted;
    nock(SUPA).post('/rest/v1/harvest_logs', (b) => { inserted = b; return true; }).reply(201, [{ id: 'c1' }]);
    const res = makeRes();
    await save(post({ entry_type: 'count', variety: 'festival', punnets: '14' }), res);
    await waitUntilEnded(res);
    expect(res.statusCode).toBe(200);
    expect(inserted).toMatchObject({ entry_type: 'count', punnets: 14, gross_kg: 3.5, rejected_kg: 0, destination: null, line: null });
  });

  it('requires punnets for a fridge count', async () => {
    const res = makeRes();
    await save(post({ entry_type: 'count', variety: 'albion', gross_kg: 1 }), res);
    expect(res.statusCode).toBe(400);
  });

  it('rejects an invalid photo', async () => {
    const res = makeRes();
    await save(post({ variety: 'albion', gross_kg: 1, photos: ['not-an-image'] }), res);
    await waitUntilEnded(res);
    expect(res.statusCode).toBe(400);
  });

  it('returns 502 when the insert fails', async () => {
    nock(SUPA).post('/rest/v1/harvest_logs').reply(400, { message: 'no table' });
    const res = makeRes();
    await save(post({ variety: 'albion', gross_kg: 1 }), res);
    await waitUntilEnded(res);
    expect(res.statusCode).toBe(502);
  });
});

describe('api/data/harvest-list', () => {
  it('rejects an unauthenticated request (401)', async () => {
    const res = makeRes();
    await list(makeReq({ method: 'GET', headers: {} }), res);
    expect(res.statusCode).toBe(401);
  });

  it('returns rows oldest first, with optional variety filter', async () => {
    let seenPath;
    nock(SUPA).get(/\/rest\/v1\/harvest_logs/).reply(function (uri) { seenPath = uri; return [200, [{ id: 'h1' }]]; });
    const res = makeRes();
    await list(makeReq({ method: 'GET', headers: authedHeaders(), query: { variety: 'albion' } }), res);
    await waitUntilEnded(res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual([{ id: 'h1' }]);
    expect(seenPath).toContain('order=harvest_date.asc');
    expect(seenPath).toContain('variety=eq.albion');
  });
});

describe('api/data dispatcher', () => {
  it('routes harvest-list', async () => {
    nock(SUPA).get(/\/rest\/v1\/harvest_logs/).reply(200, []);
    const res = makeRes();
    await data(makeReq({ method: 'GET', url: '/api/data.js?_a=harvest-list', headers: authedHeaders(), query: { _a: 'harvest-list' } }), res);
    await waitUntilEnded(res);
    expect(res.statusCode).toBe(200);
  });
});
