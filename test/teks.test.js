// test/teks.test.js
// Harness lokal buat /api/teks + handler /setteks di api/bot.js.
// Semua fetch di-MOCK — tidak ada panggilan jaringan sungguhan, tidak ada
// key/token asli. Penyimpanan pakai fallback memori (tanpa KV env vars).
// Cara jalanin (dari folder repo yang sudah di-copy ke scratch + install):
//   npm install --no-save discord-interactions@^4.0.0 @vercel/functions@^3.12.1 @vercel/kv@^3.0.0
//   node --test test/teks.test.js
// (Jangan npm install di folder repo asli — node_modules tidak boleh
// ikut ke-commit ke GitHub.)

import test from 'node:test';
import assert from 'node:assert/strict';
import teksHandler from '../api/teks.js';
import botHandler from '../api/bot.js';

const OWNER_ID = '111111111111111111';
const USER_ID = '111111111111111111';
const OTHER_ID = '222222222222222222';
const APP_ID = '1518200361880391702';
const GUILD_ID = '1576929059357720587';

function mockResponse(status, jsonBody) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => jsonBody,
    text: async () => JSON.stringify(jsonBody)
  };
}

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

function makeReq({ method = 'POST', query = {}, body = {} } = {}) {
  return { method, query, body };
}

function setteksBody(overrides = {}) {
  return {
    type: 2,
    application_id: APP_ID,
    token: 'INTERACTIONTOKEN',
    guild_id: overrides.guildId ?? GUILD_ID,
    channel_id: '1576940623871877202',
    member: { user: { id: overrides.userId || USER_ID, username: 'imlove' } },
    data: {
      name: 'setteks',
      options: [{ name: 'teks', value: overrides.teks ?? 'Halo dari /setteks' }]
    }
  };
}

// Mock fetch buat handler /setteks: cek owner lewat guild, lalu
// POST /api/teks sukses. Teks yang dikirim dicatat di calls.
function setteksMock() {
  return makeMockFetch(async (url, opts) => {
    if (url.startsWith('https://discord.com/api/v10/guilds/')) {
      return mockResponse(200, { id: GUILD_ID, owner_id: OWNER_ID });
    }
    if (url === 'https://lib-auto.vercel.app/api/teks' && opts.method === 'POST') {
      const body = JSON.parse(opts.body);
      return mockResponse(200, { ok: true, id: body.id, panjang: String(body.teks || '').length });
    }
    throw new Error(`mock tidak kenal URL: ${url}`);
  });
}

// ---------- endpoint /api/teks ----------

test('teks: GET id 9 sebelum diset -> 404 "belum diset"', async () => {
  const res = makeRes();
  await teksHandler(makeReq({ method: 'GET', query: { id: '9' } }), res);
  assert.equal(res.statusCode, 404);
  assert.equal(res.payload.ok, false);
  assert.match(res.payload.error, /belum diset/);
});

test('teks: POST set key salah -> 401', async () => {
  const savedEnv = { ...process.env };
  process.env.SHARED_KEY = 'kunci-rahasia';
  try {
    const res = makeRes();
    await teksHandler(makeReq({ body: { key: 'salah', action: 'set', id: 9, teks: 'x' } }), res);
    assert.equal(res.statusCode, 401);
    assert.equal(res.payload.ok, false);
  } finally {
    process.env = savedEnv;
  }
});

test('teks: POST set id 9 -> GET kembali sama persis', async () => {
  const savedEnv = { ...process.env };
  process.env.SHARED_KEY = 'kunci-rahasia';
  try {
    const resSet = makeRes();
    await teksHandler(makeReq({ body: { key: 'kunci-rahasia', action: 'set', id: 9, teks: 'Teks pertama id 9' } }), resSet);
    assert.equal(resSet.statusCode, 200);
    assert.deepEqual(resSet.payload, { ok: true, id: 9, panjang: 17 });

    const resGet = makeRes();
    await teksHandler(makeReq({ method: 'GET', query: { id: '9' } }), resGet);
    assert.equal(resGet.statusCode, 200);
    assert.deepEqual(resGet.payload, { ok: true, id: 9, teks: 'Teks pertama id 9', ada: true });
  } finally {
    process.env = savedEnv;
  }
});

test('teks: POST set ulang menimpa teks lama id 9', async () => {
  const savedEnv = { ...process.env };
  process.env.SHARED_KEY = 'kunci-rahasia';
  try {
    const resSet = makeRes();
    await teksHandler(makeReq({ body: { key: 'kunci-rahasia', action: 'set', id: 9, teks: 'Teks kedua, ganti yang lama' } }), resSet);
    assert.equal(resSet.statusCode, 200);
    assert.equal(resSet.payload.panjang, 27);

    const resGet = makeRes();
    await teksHandler(makeReq({ method: 'GET', query: { id: '9' } }), resGet);
    assert.equal(resGet.payload.teks, 'Teks kedua, ganti yang lama');
  } finally {
    process.env = savedEnv;
  }
});

test('teks: POST teks kosong -> 400, id 9 tetap teks lama', async () => {
  const savedEnv = { ...process.env };
  process.env.SHARED_KEY = 'kunci-rahasia';
  try {
    const res = makeRes();
    await teksHandler(makeReq({ body: { key: 'kunci-rahasia', action: 'set', id: 9, teks: '   ' } }), res);
    assert.equal(res.statusCode, 400);
    assert.match(res.payload.error, /teks wajib diisi/);

    const resGet = makeRes();
    await teksHandler(makeReq({ method: 'GET', query: { id: '9' } }), resGet);
    assert.equal(resGet.payload.teks, 'Teks kedua, ganti yang lama');
  } finally {
    process.env = savedEnv;
  }
});

test('teks: id lain (7) tersimpan terpisah, id 9 tidak berubah', async () => {
  const savedEnv = { ...process.env };
  process.env.SHARED_KEY = 'kunci-rahasia';
  try {
    const resSet = makeRes();
    await teksHandler(makeReq({ body: { key: 'kunci-rahasia', action: 'set', id: 7, teks: 'Teks id 7' } }), resSet);
    assert.equal(resSet.statusCode, 200);
    assert.equal(resSet.payload.id, 7);

    const resGet7 = makeRes();
    await teksHandler(makeReq({ method: 'GET', query: { id: '7' } }), resGet7);
    assert.equal(resGet7.payload.teks, 'Teks id 7');

    const resGet9 = makeRes();
    await teksHandler(makeReq({ method: 'GET', query: { id: '9' } }), resGet9);
    assert.equal(resGet9.payload.teks, 'Teks kedua, ganti yang lama');
  } finally {
    process.env = savedEnv;
  }
});

test('teks: GET id belum diset (8) -> 404, GET tanpa id -> 400', async () => {
  const res8 = makeRes();
  await teksHandler(makeReq({ method: 'GET', query: { id: '8' } }), res8);
  assert.equal(res8.statusCode, 404);
  assert.match(res8.payload.error, /belum diset/);

  const resNoId = makeRes();
  await teksHandler(makeReq({ method: 'GET', query: {} }), resNoId);
  assert.equal(resNoId.statusCode, 400);
});

// ---------- handler /setteks di bot.js ----------

test('bot.js: /setteks bukan owner -> tolak ephemeral', async () => {
  const mockFetch = setteksMock();
  const realFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;
  const savedEnv = { ...process.env };
  process.env.DISCORD_BOT_TOKEN = 'BOTTOKEN';
  process.env.SHARED_KEY = 'kunci-rahasia';
  delete process.env.DISCORD_PUBLIC_KEY;
  try {
    const res = makeRes();
    await botHandler(
      { method: 'POST', headers: {}, body: setteksBody({ userId: OTHER_ID }) },
      res
    );
    assert.equal(res.payload.type, 4);
    assert.equal(res.payload.data.flags, 64);
    assert.match(res.payload.data.content, /Hanya owner server/);
    assert.ok(!mockFetch.calls.some((c) => c.url.includes('/api/teks')), 'bukan owner tidak boleh POST ke /api/teks');
  } finally {
    globalThis.fetch = realFetch;
    process.env = savedEnv;
  }
});

test('bot.js: /setteks owner -> POST id 9 + balasan konfirmasi + pratinjau', async () => {
  const mockFetch = setteksMock();
  const realFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;
  const savedEnv = { ...process.env };
  process.env.DISCORD_BOT_TOKEN = 'BOTTOKEN';
  process.env.SHARED_KEY = 'kunci-rahasia';
  delete process.env.DISCORD_PUBLIC_KEY;
  try {
    const res = makeRes();
    await botHandler(
      { method: 'POST', headers: {}, body: setteksBody({ teks: 'Teks baru buat id 9 dari Discord' }) },
      res
    );
    assert.equal(res.payload.type, 4);
    assert.equal(res.payload.data.flags, 64);
    assert.match(res.payload.data.content, /Teks id 9 sudah diubah/);
    assert.match(res.payload.data.content, /Teks baru buat id 9 dari Discord/);

    const post = mockFetch.calls.find((c) => c.url.includes('/api/teks'));
    assert.ok(post, 'harus ada POST ke /api/teks');
    const sent = JSON.parse(post.body);
    assert.equal(sent.action, 'set');
    assert.equal(sent.id, 9);
    assert.equal(sent.teks, 'Teks baru buat id 9 dari Discord');
    assert.equal(sent.key, 'kunci-rahasia');
  } finally {
    globalThis.fetch = realFetch;
    process.env = savedEnv;
  }
});

test('bot.js: /setteks teks panjang -> pratinjau dipotong 200 karakter', async () => {
  const mockFetch = setteksMock();
  const realFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;
  const savedEnv = { ...process.env };
  process.env.DISCORD_BOT_TOKEN = 'BOTTOKEN';
  process.env.SHARED_KEY = 'kunci-rahasia';
  delete process.env.DISCORD_PUBLIC_KEY;
  try {
    const panjang = 'A'.repeat(250);
    const res = makeRes();
    await botHandler(
      { method: 'POST', headers: {}, body: setteksBody({ teks: panjang }) },
      res
    );
    assert.match(res.payload.data.content, /pratinjau 200 karakter pertama/);
    assert.ok(res.payload.data.content.includes('A'.repeat(200)), 'pratinjau berisi 200 karakter pertama');
    assert.ok(!res.payload.data.content.includes('A'.repeat(201)), 'pratinjau tidak berisi lebih dari 200 karakter');
  } finally {
    globalThis.fetch = realFetch;
    process.env = savedEnv;
  }
});

test('bot.js: /setteks di DM -> tolak, tidak POST ke /api/teks', async () => {
  const mockFetch = setteksMock();
  const realFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;
  const savedEnv = { ...process.env };
  process.env.DISCORD_BOT_TOKEN = 'BOTTOKEN';
  process.env.SHARED_KEY = 'kunci-rahasia';
  delete process.env.DISCORD_PUBLIC_KEY;
  try {
    const body = setteksBody();
    delete body.guild_id;
    const res = makeRes();
    await botHandler({ method: 'POST', headers: {}, body }, res);
    assert.match(res.payload.data.content, /tidak bisa dipakai di DM/);
    assert.ok(!mockFetch.calls.some((c) => c.url.includes('/api/teks')), 'DM tidak boleh POST ke /api/teks');
  } finally {
    globalThis.fetch = realFetch;
    process.env = savedEnv;
  }
});

test('bot.js: fallback tetap sebut /setteks di daftar perintah', async () => {
  const res = makeRes();
  await botHandler(
    { method: 'POST', headers: {}, body: { type: 2, data: { name: 'ngawur' }, member: { user: { username: 'Krammz' } } } },
    res
  );
  assert.equal(res.payload.data.flags, 64);
  assert.match(res.payload.data.content, /\/setteks/);
});
