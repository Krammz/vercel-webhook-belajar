// test/bypasswb.test.js
// Harness lokal buat /bypasswb + modul deploy platform.
// Semua fetch di-MOCK — tidak ada panggilan jaringan sungguhan, tidak ada
// token asli, dan URL webhook yang dipakai cuma placeholder:
//   https://discord.com/api/webhooks/0000000000000000000/TESTTOKEN
// Cara jalanin (dari folder repo yang sudah di-copy ke scratch + install):
//   npm install --no-save discord-interactions@^4.0.0 @vercel/functions@^3.12.1
//   node --test test/bypasswb.test.js
// (Jangan npm install di folder repo asli — node_modules tidak boleh
// ikut ke-commit ke GitHub.)

import test from 'node:test';
import assert from 'node:assert/strict';
import botHandler from '../api/bot.js';
import {
  handleBypasswb,
  validateWebhookUrl,
  slugifyName,
  randomSlug,
  PLATFORMS
} from '../api/bypasswb.js';
import { deploy as deployCloudflare, WORKER_SOURCE } from '../lib/platforms/cloudflare.js';
import { deploy as deployNetlify } from '../lib/platforms/netlify.js';
import { deploy as deployDeno, denoSlug } from '../lib/platforms/deno.js';
import { deploy as deploySupabase, FUNCTION_SOURCE as SUPABASE_SOURCE } from '../lib/platforms/supabase.js';
import { deploy as deployFirebase } from '../lib/platforms/firebase.js';
import { deploy as deployReplit } from '../lib/platforms/replit.js';
import { deploy as deployGlitch } from '../lib/platforms/glitch.js';
import { createZip, crc32, sha1Hex, sha256Hex } from '../lib/platforms/_zip.js';

const WEBHOOK = 'https://discord.com/api/webhooks/0000000000000000000/TESTTOKEN';
const OWNER_ID = '111111111111111111';
const USER_ID = '111111111111111111';
const OTHER_ID = '222222222222222222';
const APP_ID = '1518200361880391702';
const INTERACTION_TOKEN = 'INTERACTIONTOKEN';

// Response palsu buat mock fetch.
function mockResponse(status, jsonBody) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => jsonBody,
    text: async () => JSON.stringify(jsonBody)
  };
}

// Mock fetch: handler(url, opts) -> Response (atau Promise<Response>).
// Semua panggilan dicatat di calls.
function makeMockFetch(handler) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body });
    return handler(String(url), opts, calls);
  };
  fn.calls = calls;
  return fn;
}

function makeRes() {
  const res = {
    statusCode: 0,
    payload: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.payload = payload;
      return this;
    }
  };
  return res;
}

function bypasswbBody(overrides = {}) {
  return {
    type: 2,
    application_id: APP_ID,
    token: INTERACTION_TOKEN,
    guild_id: '1576929059357720587',
    channel_id: '1576940623871877202',
    member: { user: { id: overrides.userId || USER_ID, username: 'imlove' } },
    data: {
      name: 'bypasswb',
      options: [
        { name: 'webhook', value: overrides.webhook ?? WEBHOOK },
        { name: 'platform', value: overrides.platform ?? 'cloudflare' },
        ...(overrides.nama ? [{ name: 'nama', value: overrides.nama }] : [])
      ]
    }
  };
}

// Mock fetch standar: guild owner OK + Cloudflare sukses + PATCH followup OK.
function standardMock() {
  return makeMockFetch(async (url, opts) => {
    if (url.startsWith('https://discord.com/api/v10/guilds/')) {
      return mockResponse(200, { id: '1576929059357720587', owner_id: OWNER_ID });
    }
    if (url.includes('/workers/scripts/') && url.endsWith('/subdomain') && opts.method === 'POST') {
      return mockResponse(200, { success: true, result: { enabled: true } });
    }
    if (url.includes('/workers/subdomain')) {
      return mockResponse(200, { success: true, result: { subdomain: 'cfsub' } });
    }
    if (url.includes('/workers/scripts/')) {
      return mockResponse(200, { success: true, result: { id: 'wb-test' } });
    }
    if (url.includes('/messages/@original')) {
      return mockResponse(200, {});
    }
    throw new Error(`mock tidak kenal URL: ${url}`);
  });
}

function followupContent(mockFetch) {
  const patch = mockFetch.calls.find((c) => c.url.includes('/messages/@original'));
  assert.ok(patch, 'harus ada PATCH followup ke interaction webhook');
  assert.equal(patch.method, 'PATCH');
  const body = JSON.parse(patch.body);
  assert.equal(body.flags, 64, 'followup harus ephemeral (flags 64)');
  return body.content;
}

// ---------- validasi + slug ----------

test('validateWebhookUrl: terima discord.com dan discordapp.com, tolak yang lain', () => {
  assert.equal(validateWebhookUrl(WEBHOOK), true);
  assert.equal(validateWebhookUrl('https://discordapp.com/api/webhooks/0000000000000000000/TESTTOKEN'), true);
  assert.equal(validateWebhookUrl('http://discord.com/api/webhooks/1/abc'), false);
  assert.equal(validateWebhookUrl('https://discord.com/api/webhooks/abc/TESTTOKEN'), false);
  assert.equal(validateWebhookUrl('https://discord.com/api/webhooks/1/'), false);
  assert.equal(validateWebhookUrl('https://example.com/api/webhooks/1/abc'), false);
  assert.equal(validateWebhookUrl(''), false);
});

test('slugifyName + randomSlug', () => {
  assert.equal(slugifyName('Hello World!'), 'hello-world');
  assert.equal(slugifyName('123abc'), 'wb-123abc');
  assert.equal(slugifyName(''), '');
  assert.equal(slugifyName('UPPER_case'), 'upper-case');
  assert.equal(slugifyName('a'.repeat(60)).length, 50);
  assert.match(randomSlug(), /^wb-[a-z0-9]{4}$/);
});

// ---------- modul Cloudflare ----------

test('cloudflare deploy: request benar + secret di metadata + URL publik benar', async () => {
  const mockFetch = standardMock();
  const result = await deployCloudflare({
    name: 'wb-test',
    webhookUrl: WEBHOOK,
    env: { CF_API_TOKEN: 'CFTOKEN', CF_ACCOUNT_ID: 'CFACCOUNT' },
    fetchImpl: mockFetch
  });
  assert.equal(result.ok, true);
  assert.equal(result.url, 'https://wb-test.cfsub.workers.dev');
  assert.ok(!JSON.stringify(result).includes('TESTTOKEN'), 'hasil deploy tidak boleh berisi URL webhook');

  const put = mockFetch.calls.find((c) => c.method === 'PUT' && c.url.includes('/workers/scripts/wb-test'));
  assert.ok(put, 'harus ada PUT upload script');
  assert.equal(put.headers.Authorization, 'Bearer CFTOKEN');
  const metadata = JSON.parse(await put.body.get('metadata').text());
  assert.equal(metadata.main_module, 'worker.mjs');
  assert.deepEqual(metadata.bindings, [
    { type: 'secret_text', name: 'DISCORD_WEBHOOK_URL', text: WEBHOOK }
  ]);
  const code = await put.body.get('worker.mjs').text();
  assert.equal(code, WORKER_SOURCE);
  assert.ok(!code.includes('TESTTOKEN'), 'kode worker tidak boleh berisi URL webhook');

  const enable = mockFetch.calls.find((c) => c.method === 'POST' && c.url.includes('/subdomain'));
  assert.ok(enable, 'harus ada POST aktifkan workers.dev');
  assert.deepEqual(JSON.parse(enable.body), { enabled: true });
});

test('cloudflare deploy: gagal upload -> ok:false + pesan error Cloudflare', async () => {
  const mockFetch = makeMockFetch(async (url) => {
    if (url.includes('/workers/scripts/')) {
      return mockResponse(400, { success: false, errors: [{ message: 'Script name is invalid' }] });
    }
    return mockResponse(200, {});
  });
  const result = await deployCloudflare({
    name: 'wb-test',
    webhookUrl: WEBHOOK,
    env: { CF_API_TOKEN: 'CFTOKEN', CF_ACCOUNT_ID: 'CFACCOUNT' },
    fetchImpl: mockFetch
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /400/);
  assert.match(result.error, /Script name is invalid/);
});

test('cloudflare deploy: akun belum punya subdomain -> ok:false + suruh pilih subdomain', async () => {
  const mockFetch = makeMockFetch(async (url, opts) => {
    if (url.includes('/workers/subdomain')) {
      return mockResponse(200, { success: true, result: { subdomain: '' } });
    }
    if (url.includes('/workers/scripts/')) {
      return mockResponse(200, { success: true, result: { id: 'wb-test' } });
    }
    return mockResponse(200, {});
  });
  const result = await deployCloudflare({
    name: 'wb-test',
    webhookUrl: WEBHOOK,
    env: { CF_API_TOKEN: 'CFTOKEN', CF_ACCOUNT_ID: 'CFACCOUNT' },
    fetchImpl: mockFetch
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /subdomain/);
});

// ---------- modul Glitch (platform mati) ----------

test('glitch deploy: selalu tolak dengan penjelasan hosting tutup', async () => {
  const result = await deployGlitch({ name: 'wb-test', webhookUrl: WEBHOOK, env: {}, fetchImpl: standardMock() });
  assert.equal(result.ok, false);
  assert.match(result.error, /tutup/);
});

// ---------- handler /bypasswb ----------

test('handleBypasswb: DM -> tolak, deferred dulu, followup ephemeral', async () => {
  const mockFetch = standardMock();
  const res = makeRes();
  const body = bypasswbBody();
  delete body.guild_id;
  await handleBypasswb({ body, res, env: { DISCORD_BOT_TOKEN: 'BOTTOKEN' }, fetchImpl: mockFetch });
  assert.equal(res.payload.type, 5, 'balasan pertama harus deferred (type 5)');
  assert.equal(res.payload.data.flags, 64, 'deferred harus ephemeral');
  const content = followupContent(mockFetch);
  assert.match(content, /tidak bisa dipakai di DM/);
  assert.ok(!content.includes('TESTTOKEN'));
});

test('handleBypasswb: bukan owner -> tolak', async () => {
  const mockFetch = standardMock();
  const res = makeRes();
  await handleBypasswb({
    body: bypasswbBody({ userId: OTHER_ID }),
    res,
    env: { DISCORD_BOT_TOKEN: 'BOTTOKEN' },
    fetchImpl: mockFetch
  });
  assert.match(followupContent(mockFetch), /bukan owner server ini/);
});

test('handleBypasswb: webhook tidak valid -> tolak', async () => {
  const mockFetch = standardMock();
  const res = makeRes();
  await handleBypasswb({
    body: bypasswbBody({ webhook: 'https://example.com/hook' }),
    res,
    env: { DISCORD_BOT_TOKEN: 'BOTTOKEN' },
    fetchImpl: mockFetch
  });
  assert.match(followupContent(mockFetch), /harus URL Discord webhook yang valid/);
});

test('handleBypasswb: platform tidak dikenal -> tolak', async () => {
  const mockFetch = standardMock();
  const res = makeRes();
  await handleBypasswb({
    body: bypasswbBody({ platform: 'ngawur' }),
    res,
    env: { DISCORD_BOT_TOKEN: 'BOTTOKEN' },
    fetchImpl: mockFetch
  });
  assert.match(followupContent(mockFetch), /tidak dikenal/);
});

test('handleBypasswb: token platform belum diisi -> sebut nama env var-nya', async () => {
  const mockFetch = standardMock();
  const res = makeRes();
  await handleBypasswb({
    body: bypasswbBody({ platform: 'cloudflare' }),
    res,
    env: { DISCORD_BOT_TOKEN: 'BOTTOKEN' },
    fetchImpl: mockFetch
  });
  const content = followupContent(mockFetch);
  assert.match(content, /belum diaktifkan/);
  assert.match(content, /CF_API_TOKEN/);
  assert.match(content, /CF_ACCOUNT_ID/);
  assert.ok(!content.includes('TESTTOKEN'));
});

test('handleBypasswb: sukses cloudflare -> followup berisi URL lapis, bukan webhook', async () => {
  const mockFetch = standardMock();
  const res = makeRes();
  await handleBypasswb({
    body: bypasswbBody({ nama: 'wb-ku' }),
    res,
    env: { DISCORD_BOT_TOKEN: 'BOTTOKEN', CF_API_TOKEN: 'CFTOKEN', CF_ACCOUNT_ID: 'CFACCOUNT' },
    fetchImpl: mockFetch
  });
  const content = followupContent(mockFetch);
  assert.match(content, /Cloudflare Workers/);
  assert.match(content, /wb-ku/);
  assert.match(content, /https:\/\/wb-ku\.cfsub\.workers\.dev/);
  assert.ok(!content.includes('TESTTOKEN'), 'balasan tidak boleh berisi URL webhook');
  assert.ok(!content.includes('discord.com/api/webhooks'), 'balasan tidak boleh berisi URL webhook');
});

test('handleBypasswb: deploy lambat -> pesan timeout yang jelas', async () => {
  const mockFetch = makeMockFetch(async (url) => {
    if (url.startsWith('https://discord.com/api/v10/guilds/')) {
      return mockResponse(200, { id: '1576929059357720587', owner_id: OWNER_ID });
    }
    if (url.includes('/messages/@original')) {
      return mockResponse(200, {});
    }
    return new Promise(() => {}); // deploy tidak pernah selesai
  });
  const res = makeRes();
  await handleBypasswb({
    body: bypasswbBody(),
    res,
    env: { DISCORD_BOT_TOKEN: 'BOTTOKEN', CF_API_TOKEN: 'CFTOKEN', CF_ACCOUNT_ID: 'CFACCOUNT' },
    fetchImpl: mockFetch,
    deadlineMs: 60
  });
  assert.match(followupContent(mockFetch), /Waktu habis/);
});

// ---------- routing bot.js ----------

test('bot.js: /ping lama tetap jalan, command lain tidak berubah', async () => {
  const res = makeRes();
  await botHandler(
    { method: 'POST', headers: {}, body: { type: 2, data: { name: 'ping' }, member: { user: { username: 'Krammz' } } } },
    res
  );
  assert.equal(res.payload.type, 4);
  assert.match(res.payload.data.content, /Pong! Halo Krammz/);
});

test('bot.js: command tidak dikenal -> fallback deprau, daftar sudah termasuk /bypasswb', async () => {
  const res = makeRes();
  await botHandler(
    { method: 'POST', headers: {}, body: { type: 2, data: { name: 'ngawur' }, member: { user: { username: 'Krammz' } } } },
    res
  );
  assert.equal(res.payload.data.flags, 64);
  assert.match(res.payload.data.content, /bukan punya deprau/);
  assert.match(res.payload.data.content, /\/bypasswb/);
});

test('bot.js: /bypasswb lewat handler bot -> deferred + followup URL lapis', async () => {
  const mockFetch = standardMock();
  const realFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;
  const savedEnv = { ...process.env };
  process.env.DISCORD_BOT_TOKEN = 'BOTTOKEN';
  process.env.CF_API_TOKEN = 'CFTOKEN';
  process.env.CF_ACCOUNT_ID = 'CFACCOUNT';
  delete process.env.DISCORD_PUBLIC_KEY;
  try {
    const res = makeRes();
    await botHandler(
      { method: 'POST', headers: {}, body: bypasswbBody({ nama: 'wb-ku' }) },
      res
    );
    assert.equal(res.payload.type, 5, 'bot harus balas deferred dulu');
    assert.equal(res.payload.data.flags, 64);
    const content = followupContent(mockFetch);
    assert.match(content, /https:\/\/wb-ku\.cfsub\.workers\.dev/);
    assert.ok(!content.includes('TESTTOKEN'));
  } finally {
    globalThis.fetch = realFetch;
    process.env = savedEnv;
  }
});

test('semua platform terdaftar dengan env var-nya', () => {
  assert.deepEqual(Object.keys(PLATFORMS).sort(), ['cloudflare', 'deno', 'firebase', 'glitch', 'netlify', 'replit', 'supabase']);
  assert.deepEqual(PLATFORMS.cloudflare.envVars, ['CF_API_TOKEN', 'CF_ACCOUNT_ID']);
  assert.deepEqual(PLATFORMS.netlify.envVars, ['NETLIFY_TOKEN']);
  assert.deepEqual(PLATFORMS.deno.envVars, ['DENO_DEPLOY_TOKEN']);
  assert.deepEqual(PLATFORMS.supabase.envVars, ['SUPABASE_ACCESS_TOKEN', 'SUPABASE_PROJECT_REF']);
  assert.deepEqual(PLATFORMS.firebase.envVars, ['FIREBASE_TOKEN', 'FIREBASE_PROJECT_ID']);
  assert.deepEqual(PLATFORMS.replit.envVars, []);
  assert.deepEqual(PLATFORMS.glitch.envVars, []);
});

// ---------- helper _zip ----------

test('_zip: CRC32 + createZip hasilkan zip valid (stored)', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  assert.equal(sha1Hex('abc'), 'a9993e364706816aba3e25717850c26c9cd0d89d');
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  const zip = createZip([
    { path: 'index.html', content: '<html>OK</html>' },
    { path: 'netlify/functions/forward.js', content: 'exports.handler = 1;' }
  ]);
  assert.equal(zip[0], 0x50);
  assert.equal(zip[1], 0x4b);
  assert.equal(zip[2], 0x03);
  assert.equal(zip[3], 0x04);
  const eocd = zip.subarray(zip.length - 22);
  assert.equal(eocd.readUInt32LE(0), 0x06054b50);
  assert.equal(eocd.readUInt16LE(8), 2, 'harus ada 2 entri');
  const text = zip.toString('utf8');
  assert.ok(text.includes('index.html'));
  assert.ok(text.includes('netlify/functions/forward.js'));
  assert.ok(text.includes('<html>OK</html>'));
});

// ---------- modul Netlify ----------

function netlifyMock({ siteExists = false, envExists = false } = {}) {
  return makeMockFetch(async (url, opts) => {
    const method = opts.method || 'GET';
    if (method === 'POST' && url === 'https://api.netlify.com/api/v1/sites') {
      if (siteExists) return mockResponse(422, { message: 'name already taken' });
      return mockResponse(201, { id: 'site1', name: 'wb-test', url: 'https://wb-test.netlify.app', ssl_url: 'https://wb-test.netlify.app', account_id: 'acc1' });
    }
    if (method === 'GET' && url.startsWith('https://api.netlify.com/api/v1/sites?name=')) {
      return mockResponse(200, [{ id: 'site1', name: 'wb-test', url: 'https://wb-test.netlify.app', ssl_url: 'https://wb-test.netlify.app', account_id: 'acc1' }]);
    }
    if (method === 'POST' && url.includes('/accounts/acc1/env')) {
      if (envExists) return mockResponse(409, { message: 'already exists' });
      return mockResponse(201, [{ key: 'DISCORD_WEBHOOK_URL' }]);
    }
    if (method === 'PATCH' && url.includes('/accounts/acc1/env/DISCORD_WEBHOOK_URL')) {
      return mockResponse(200, { key: 'DISCORD_WEBHOOK_URL' });
    }
    if (method === 'POST' && url.includes('/sites/site1/deploys')) {
      const manifest = JSON.parse(opts.body);
      return mockResponse(201, { id: 'deploy1', required: [manifest.files['/index.html']], required_functions: [manifest.functions.forward] });
    }
    if (method === 'PUT' && url.includes('/deploys/deploy1/files/index.html')) {
      return mockResponse(200, { sha: 'file-sha' });
    }
    if (method === 'PUT' && url.includes('/deploys/deploy1/functions/forward')) {
      return mockResponse(200, { id: 'fn1', name: 'forward', sha: 'fn-sha' });
    }
    if (method === 'GET' && url.includes('/deploys/deploy1')) {
      return mockResponse(200, { id: 'deploy1', state: 'ready' });
    }
    throw new Error(`mock netlify tidak kenal: ${method} ${url}`);
  });
}

test('netlify deploy: buat site + secret + file-digest deploy + poll ready -> URL function', async () => {
  const mockFetch = netlifyMock();
  const result = await deployNetlify({ name: 'wb-test', webhookUrl: WEBHOOK, env: { NETLIFY_TOKEN: 'NTTOKEN' }, fetchImpl: mockFetch });
  assert.equal(result.ok, true);
  assert.equal(result.url, 'https://wb-test.netlify.app/.netlify/functions/forward');
  assert.ok(!JSON.stringify(result).includes('TESTTOKEN'));

  const createSite = mockFetch.calls.find((c) => c.method === 'POST' && c.url.endsWith('/sites'));
  assert.deepEqual(JSON.parse(createSite.body), { name: 'wb-test' });
  assert.equal(createSite.headers.Authorization, 'Bearer NTTOKEN');

  const envCall = mockFetch.calls.find((c) => c.url.includes('/env'));
  assert.ok(envCall.url.includes('site_id=site1'));
  const envBody = JSON.parse(envCall.body);
  assert.equal(envBody[0].key, 'DISCORD_WEBHOOK_URL');
  assert.equal(envBody[0].values[0].value, WEBHOOK);
  assert.equal(envBody[0].values[0].context, 'production', "context 'all' ditolak Netlify kalau scopes diisi (HTTP 422)");
  assert.equal(envBody[0].is_secret, true);
  assert.deepEqual(envBody[0].scopes, ['builds', 'functions', 'runtime'], 'secret dilarang di scope post_processing (HTTP 422)');

  const manifestCall = mockFetch.calls.find((c) => c.method === 'POST' && c.url.includes('/sites/site1/deploys'));
  const manifest = JSON.parse(manifestCall.body);
  assert.match(manifest.files['/index.html'], /^[0-9a-f]{40}$/, 'file hash harus SHA1');
  assert.match(manifest.functions.forward, /^[0-9a-f]{64}$/, 'function hash harus SHA256');

  const fileUpload = mockFetch.calls.find((c) => c.method === 'PUT' && c.url.includes('/files/index.html'));
  assert.equal(fileUpload.headers['Content-Type'], 'application/octet-stream');
  assert.equal(fileUpload.body.toString('utf8'), '<!doctype html><html><body>OK</body></html>\n');

  const fnUpload = mockFetch.calls.find((c) => c.method === 'PUT' && c.url.includes('/functions/forward'));
  assert.ok(fnUpload.url.includes('runtime=js'));
  assert.equal(fnUpload.headers['Content-Type'], 'application/octet-stream');
  assert.ok(Buffer.isBuffer(fnUpload.body), 'body function harus Buffer zip');
  const zipText = fnUpload.body.toString('utf8');
  assert.ok(zipText.includes('forward.js'));
  assert.ok(zipText.includes('exports.handler'));
  assert.ok(!zipText.includes('TESTTOKEN'), 'zip tidak boleh berisi URL webhook');
});

test('netlify deploy: env var sudah ada -> update lewat PATCH setEnvVarValue', async () => {
  const mockFetch = netlifyMock({ envExists: true });
  const result = await deployNetlify({ name: 'wb-test', webhookUrl: WEBHOOK, env: { NETLIFY_TOKEN: 'NTTOKEN' }, fetchImpl: mockFetch });
  assert.equal(result.ok, true);
  const patch = mockFetch.calls.find((c) => c.method === 'PATCH' && c.url.includes('/env/DISCORD_WEBHOOK_URL'));
  assert.ok(patch, 'harus ada PATCH update env var');
  assert.deepEqual(JSON.parse(patch.body), { context: 'production', value: WEBHOOK, scopes: ['builds', 'functions', 'runtime'] });
});

test('netlify deploy: nama site sudah dipakai -> pakai site lama', async () => {
  const mockFetch = netlifyMock({ siteExists: true });
  const result = await deployNetlify({ name: 'wb-test', webhookUrl: WEBHOOK, env: { NETLIFY_TOKEN: 'NTTOKEN' }, fetchImpl: mockFetch });
  assert.equal(result.ok, true);
  assert.equal(result.url, 'https://wb-test.netlify.app/.netlify/functions/forward');
  assert.ok(mockFetch.calls.some((c) => c.method === 'GET' && c.url.includes('/sites?name=wb-test')));
});

// ---------- modul Deno v2 ----------

function denoMock({ appExists = false } = {}) {
  let pollCount = 0;
  return makeMockFetch(async (url, opts) => {
    const method = opts.method || 'GET';
    if (method === 'POST' && url === 'https://api.deno.com/v2/apps') {
      if (appExists) return mockResponse(409, { message: 'slug already exists' });
      return mockResponse(201, { id: 'app1', slug: 'wb-test' });
    }
    if (method === 'GET' && url === 'https://api.deno.com/v2/apps/wb-test') {
      return mockResponse(200, { id: 'app1', slug: 'wb-test' });
    }
    if (method === 'POST' && url === 'https://api.deno.com/v2/apps/wb-test/deploy') {
      return mockResponse(202, { id: 'rev1', status: 'queued' });
    }
    if (method === 'GET' && url === 'https://api.deno.com/v2/revisions/rev1') {
      pollCount++;
      if (pollCount < 2) return mockResponse(200, { id: 'rev1', status: 'building' });
      return mockResponse(200, { id: 'rev1', status: 'succeeded', timelines: [{ name: 'Production', hostnames: ['wb-test.myorg.deno.net'] }] });
    }
    throw new Error(`mock deno tidak kenal: ${method} ${url}`);
  });
}

test('denoSlug: aturan slug Deno v2', () => {
  assert.equal(denoSlug('Hello World!'), 'hello-world');
  assert.equal(denoSlug('UPPER_case'), 'upper-case');
  assert.equal(denoSlug('a'), 'wb-a');
  assert.equal(denoSlug('x'.repeat(40)).length, 32);
  assert.equal(denoSlug('a--b'), 'a-b');
});

test('deno deploy v2: buat app + deploy revision + poll -> URL .deno.net dari timeline', async () => {
  const mockFetch = denoMock();
  const result = await deployDeno({ name: 'wb-test', webhookUrl: WEBHOOK, env: { DENO_DEPLOY_TOKEN: 'ddo_TEST' }, fetchImpl: mockFetch, budgetMs: 5000 });
  assert.equal(result.ok, true);
  assert.equal(result.url, 'https://wb-test.myorg.deno.net');
  assert.ok(!JSON.stringify(result).includes('TESTTOKEN'));

  const createApp = mockFetch.calls.find((c) => c.method === 'POST' && c.url === 'https://api.deno.com/v2/apps');
  const appBody = JSON.parse(createApp.body);
  assert.equal(appBody.slug, 'wb-test');
  assert.equal(appBody.config.runtime.type, 'dynamic');
  assert.equal(appBody.config.runtime.entrypoint, 'main.ts');
  assert.equal(appBody.env_vars[0].key, 'DISCORD_WEBHOOK_URL');
  assert.equal(appBody.env_vars[0].value, WEBHOOK);
  assert.equal(appBody.env_vars[0].secret, true);

  const deployCall = mockFetch.calls.find((c) => c.url.endsWith('/deploy'));
  const deployBody = JSON.parse(deployCall.body);
  assert.equal(deployBody.assets['main.ts'].kind, 'file');
  assert.equal(deployBody.assets['main.ts'].encoding, 'utf-8');
  assert.ok(deployBody.assets['main.ts'].content.includes('Deno.env.get'));
  assert.ok(!deployBody.assets['main.ts'].content.includes('TESTTOKEN'));
  assert.equal(deployBody.production, true);
});

test('deno deploy v2: slug sudah dipakai -> deploy revision ke app lama', async () => {
  const mockFetch = denoMock({ appExists: true });
  const result = await deployDeno({ name: 'wb-test', webhookUrl: WEBHOOK, env: { DENO_DEPLOY_TOKEN: 'ddo_TEST' }, fetchImpl: mockFetch, budgetMs: 5000 });
  assert.equal(result.ok, true);
  assert.equal(result.url, 'https://wb-test.myorg.deno.net');
  assert.ok(mockFetch.calls.some((c) => c.method === 'GET' && c.url === 'https://api.deno.com/v2/apps/wb-test'));
});

// ---------- modul Supabase ----------

function supabaseMock({ verifyJwt = false } = {}) {
  return makeMockFetch(async (url, opts) => {
    const method = opts.method || 'GET';
    if (method === 'POST' && url.endsWith('/projects/projref/secrets')) {
      return mockResponse(201, {});
    }
    if (method === 'POST' && url.includes('/functions/deploy')) {
      return mockResponse(201, { id: 'func1', name: 'wb-test', status: 'ACTIVE' });
    }
    if (method === 'GET' && url.includes('/functions/wb-test')) {
      return mockResponse(200, { id: 'func1', slug: 'wb-test', name: 'wb-test', status: 'ACTIVE', verify_jwt: verifyJwt, entrypoint_path: 'index.ts' });
    }
    if (method === 'PATCH' && url.includes('/functions/wb-test')) {
      return mockResponse(200, { id: 'func1', slug: 'wb-test', name: 'wb-test', status: 'ACTIVE', verify_jwt: false, entrypoint_path: 'index.ts' });
    }
    throw new Error(`mock supabase tidak kenal: ${method} ${url}`);
  });
}

test('supabase deploy: set secret + deploy multipart verify_jwt false -> URL invoke', async () => {
  const mockFetch = supabaseMock();
  const result = await deploySupabase({ name: 'wb-test', webhookUrl: WEBHOOK, env: { SUPABASE_ACCESS_TOKEN: 'SBTOKEN', SUPABASE_PROJECT_REF: 'projref' }, fetchImpl: mockFetch });
  assert.equal(result.ok, true);
  assert.equal(result.url, 'https://projref.supabase.co/functions/v1/wb-test');
  assert.ok(!JSON.stringify(result).includes('TESTTOKEN'));

  const secretCall = mockFetch.calls.find((c) => c.url.endsWith('/secrets'));
  const secretBody = JSON.parse(secretCall.body);
  assert.deepEqual(secretBody, [{ name: 'DISCORD_WEBHOOK_URL', value: WEBHOOK }]);

  const deployCall = mockFetch.calls.find((c) => c.url.includes('/functions/deploy'));
  assert.ok(deployCall.url.includes('slug=wb-test'));
  assert.ok(deployCall.body instanceof FormData);
  assert.equal(await deployCall.body.get('file').text(), SUPABASE_SOURCE);
  const metadata = JSON.parse(await deployCall.body.get('metadata').text());
  assert.equal(metadata.entrypoint_path, 'index.ts');
  assert.equal(metadata.verify_jwt, false);
  assert.equal(metadata.name, 'wb-test');

  assert.ok(mockFetch.calls.some((c) => c.method === 'GET' && c.url.includes('/functions/wb-test')), 'harus ada GET verifikasi verify_jwt');
  assert.ok(!result.warning, 'verify_jwt false -> tidak ada warning');
});

test('supabase deploy: verify_jwt masih true -> PATCH jadi false', async () => {
  const mockFetch = supabaseMock({ verifyJwt: true });
  const result = await deploySupabase({ name: 'wb-test', webhookUrl: WEBHOOK, env: { SUPABASE_ACCESS_TOKEN: 'SBTOKEN', SUPABASE_PROJECT_REF: 'projref' }, fetchImpl: mockFetch });
  assert.equal(result.ok, true);
  assert.equal(result.url, 'https://projref.supabase.co/functions/v1/wb-test');
  const patch = mockFetch.calls.find((c) => c.method === 'PATCH' && c.url.includes('/functions/wb-test'));
  assert.ok(patch, 'harus ada PATCH verify_jwt');
  assert.deepEqual(JSON.parse(patch.body), { verify_jwt: false });
  assert.ok(!result.warning);
});

// ---------- modul Firebase ----------

function firebaseMock({ neverDone = false, iamFails = false } = {}) {
  let pollCount = 0;
  return makeMockFetch(async (url, opts) => {
    const method = opts.method || 'GET';
    if (method === 'POST' && url.includes(':generateUploadUrl')) {
      return mockResponse(200, { uploadUrl: 'https://storage.googleapis.com/upload/xyz', storageSource: { bucket: 'gcf-sources-123', object: 'abc123' } });
    }
    if (method === 'PUT' && url === 'https://storage.googleapis.com/upload/xyz') {
      return mockResponse(200, {});
    }
    if (method === 'POST' && url.includes('/functions?functionId=')) {
      return mockResponse(200, { name: 'projects/proj/locations/us-central1/operations/op1', done: false });
    }
    if (method === 'GET' && url.includes('/operations/op1')) {
      pollCount++;
      if (neverDone) return mockResponse(200, { name: 'projects/proj/locations/us-central1/operations/op1', done: false });
      if (pollCount < 2) return mockResponse(200, { name: 'projects/proj/locations/us-central1/operations/op1', done: false });
      return mockResponse(200, { name: 'projects/proj/locations/us-central1/operations/op1', done: true, response: { serviceConfig: { uri: 'https://us-central1-proj.cloudfunctions.net/wb-test', service: 'projects/proj/locations/us-central1/services/wb-test' } } });
    }
    if (method === 'GET' && url.includes(':getIamPolicy')) {
      return mockResponse(200, { bindings: [], etag: 'etag1' });
    }
    if (method === 'POST' && url.includes(':setIamPolicy')) {
      if (iamFails) return mockResponse(403, { error: { message: 'Permission denied' } });
      return mockResponse(200, { bindings: [{ role: 'roles/run.invoker', members: ['allUsers'] }], etag: 'etag2' });
    }
    throw new Error(`mock firebase tidak kenal: ${method} ${url}`);
  });
}

test('firebase deploy: generateUploadUrl + PUT zip tanpa auth + create + poll + setIamPolicy -> URL dari operasi', async () => {
  const mockFetch = firebaseMock();
  const result = await deployFirebase({ name: 'wb-test', webhookUrl: WEBHOOK, env: { FIREBASE_TOKEN: 'GCPTOKEN', FIREBASE_PROJECT_ID: 'proj' }, fetchImpl: mockFetch, budgetMs: 5000 });
  assert.equal(result.ok, true);
  assert.equal(result.url, 'https://us-central1-proj.cloudfunctions.net/wb-test');
  assert.ok(!JSON.stringify(result).includes('TESTTOKEN'));
  assert.ok(!result.warning, 'IAM sukses -> tidak ada warning');

  const uploadCall = mockFetch.calls.find((c) => c.method === 'PUT');
  assert.equal(uploadCall.headers['Content-Type'], 'application/zip');
  assert.ok(!uploadCall.headers.Authorization, 'PUT upload tidak boleh pakai Authorization');
  assert.ok(Buffer.isBuffer(uploadCall.body));
  assert.ok(uploadCall.body.toString('utf8').includes('package.json'));
  assert.ok(uploadCall.body.toString('utf8').includes('index.js'));

  const createCall = mockFetch.calls.find((c) => c.method === 'POST' && c.url.includes('/functions?functionId=wb-test'));
  const createBody = JSON.parse(createCall.body);
  assert.equal(createBody.environment, 'GEN_2');
  assert.equal(createBody.buildConfig.runtime, 'nodejs22');
  assert.equal(createBody.buildConfig.entryPoint, 'forward');
  assert.equal(createBody.buildConfig.source.storageSource.bucket, 'gcf-sources-123');
  assert.equal(createBody.serviceConfig.environmentVariables.DISCORD_WEBHOOK_URL, WEBHOOK);
  assert.equal(createBody.serviceConfig.ingressSettings, 'ALLOW_ALL');

  const iamCall = mockFetch.calls.find((c) => c.method === 'POST' && c.url.includes(':setIamPolicy'));
  assert.ok(iamCall, 'harus ada POST setIamPolicy ke Cloud Run');
  assert.ok(iamCall.url.includes('run.googleapis.com/v2/projects/proj/locations/us-central1/services/wb-test:setIamPolicy'));
  const iamBody = JSON.parse(iamCall.body);
  assert.deepEqual(iamBody.policy.bindings, [{ role: 'roles/run.invoker', members: ['allUsers'] }]);
});

test('firebase deploy: setIamPolicy gagal -> URL + warning akses publik', async () => {
  const mockFetch = firebaseMock({ iamFails: true });
  const result = await deployFirebase({ name: 'wb-test', webhookUrl: WEBHOOK, env: { FIREBASE_TOKEN: 'GCPTOKEN', FIREBASE_PROJECT_ID: 'proj' }, fetchImpl: mockFetch, budgetMs: 5000 });
  assert.equal(result.ok, true);
  assert.equal(result.url, 'https://us-central1-proj.cloudfunctions.net/wb-test');
  assert.ok(result.warning, 'harus ada warning akses publik');
  assert.match(result.warning, /403/);
});

test('firebase deploy: build belum selesai saat budget habis -> URL prediksi + warning', async () => {
  const mockFetch = firebaseMock({ neverDone: true });
  const result = await deployFirebase({ name: 'wb-test', webhookUrl: WEBHOOK, env: { FIREBASE_TOKEN: 'GCPTOKEN', FIREBASE_PROJECT_ID: 'proj' }, fetchImpl: mockFetch, budgetMs: 100 });
  assert.equal(result.ok, true);
  assert.equal(result.url, 'https://us-central1-proj.cloudfunctions.net/wb-test');
  assert.ok(result.warning, 'harus ada warning build masih berjalan');
  assert.match(result.warning, /masih berjalan/);
});

// ---------- modul Replit (tidak ada API) ----------

test('replit deploy: selalu tolak dengan penjelasan tidak ada API publik', async () => {
  const result = await deployReplit({ name: 'wb-test', webhookUrl: WEBHOOK, env: {}, fetchImpl: standardMock() });
  assert.equal(result.ok, false);
  assert.match(result.error, /tidak ada API publik/);
});

// ---------- handler: platform baru ----------

test('handleBypasswb: firebase belum dikonfigurasi -> sebut FIREBASE_TOKEN + FIREBASE_PROJECT_ID', async () => {
  const mockFetch = standardMock();
  const res = makeRes();
  await handleBypasswb({ body: bypasswbBody({ platform: 'firebase' }), res, env: { DISCORD_BOT_TOKEN: 'BOTTOKEN' }, fetchImpl: mockFetch });
  const content = followupContent(mockFetch);
  assert.match(content, /FIREBASE_TOKEN/);
  assert.match(content, /FIREBASE_PROJECT_ID/);
});

test('handleBypasswb: replit -> tolak karena tidak ada API publik', async () => {
  const mockFetch = standardMock();
  const res = makeRes();
  await handleBypasswb({ body: bypasswbBody({ platform: 'replit' }), res, env: { DISCORD_BOT_TOKEN: 'BOTTOKEN' }, fetchImpl: mockFetch });
  assert.match(followupContent(mockFetch), /tidak ada API publik/);
});
