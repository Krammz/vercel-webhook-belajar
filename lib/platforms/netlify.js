// api/platforms/netlify.js
// Deploy lapis ke Netlify Functions lewat Netlify REST API.
// (Diverifikasi dari OpenAPI spec resmi Netlify v2.65.0 + riset lanjutan
//  2026-12-04. KOREKSI PENTING: TIDAK ADA cara resmi deploy function
//  lewat upload ZIP (POST /deploys dengan application/zip tidak membawa
//  function). Yang resmi adalah FILE-DIGEST flow: buat deploy dengan
//  manifest hash (files SHA1 + functions SHA256), lalu upload tiap file
//  dan function zip-nya lewat endpoint upload terpisah.)
// Env yang dibutuhkan (di Vercel Environment Variables):
//   NETLIFY_TOKEN — Personal access token Netlify (User settings ->
//                   Applications -> Personal access tokens), scope penuh.
// Alur deploy:
//   1) POST /api/v1/sites — buat site baru (nama = slug lapis).
//      Kalau nama sudah dipakai (422), cari site itu lewat
//      GET /api/v1/sites?name=<slug> dan pakai lagi.
//   2) POST /api/v1/accounts/{account_id}/env?site_id=<site_id> —
//      set DISCORD_WEBHOOK_URL sebagai secret (is_secret: true).
//      PENTING (2026-12-04): `scopes` HARUS diisi
//      ['builds','functions','runtime'] TANPA 'post_processing' —
//      kalau scopes dihilangkan, Netlify menaruh secret di semua scope
//      termasuk post_processing dan menolak dengan HTTP 422
//      "Secrets are not allowed to run in 'post_processing' scopes."
//      Env var HARUS dibuat SEBELUM deploy (nilai env yang dipakai
//      deploy = nilai saat deploy dibuat). Kalau var sudah ada, update
//      lewat PATCH setEnvVarValue (body {context: 'production', value, scopes}).
//      context HARUS 'production', bukan 'all' — Netlify menolak 'all'
//      kalau scopes diisi (HTTP 422 "context can't be set to all", 2026-12-04).
//   3) POST /api/v1/sites/{site_id}/deploys — manifest
//      {files: {'/index.html': sha1}, functions: {forward: sha256}}.
//   4) PUT /api/v1/deploys/{deploy_id}/files/index.html — upload file.
//      PUT /api/v1/deploys/{deploy_id}/functions/forward?runtime=js —
//      upload zip berisi forward.js (function).
//   5) Poll GET /api/v1/deploys/{deploy_id} sampai state = 'ready'
//      (dibatasi budgetMs).
// URL publik function: https://<nama-site>.netlify.app/.netlify/functions/forward

import { createZip, sha1Hex, sha256Hex } from './_zip.js';

const API_BASE = 'https://api.netlify.com/api/v1';

export const platformId = 'netlify';
export const label = 'Netlify Functions';
export const requiredEnv = ['NETLIFY_TOKEN'];

// Kode function yang di-deploy (CommonJS, Netlify Functions v1).
// Terima POST, teruskan body JSON ke webhook Discord dari env var,
// balas dengan status Discord. TIDAK ada URL webhook di sini.
export const FUNCTION_SOURCE = `'use strict';
exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }
  const res = await fetch(process.env.DISCORD_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: event.body
  });
  return { statusCode: res.status, body: '' };
};
`;

const INDEX_HTML = '<!doctype html><html><body>OK</body></html>\n';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function api(fetchImpl, token, path, init = {}) {
  const res = await fetchImpl(API_BASE + path, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.headers || {})
    }
  });
  let data = null;
  try {
    data = await res.json();
  } catch (_) {
    data = null;
  }
  return { res, data };
}

export async function deploy({ name, webhookUrl, env, fetchImpl = fetch, budgetMs = 5000 } = {}) {
  const token = env?.NETLIFY_TOKEN;
  if (!token) return { ok: false, error: 'Platform Netlify belum dikonfigurasi: isi env var NETLIFY_TOKEN di Vercel dulu.' };
  const deadline = Date.now() + budgetMs;

  // 1) Buat site baru (atau pakai lagi kalau nama sudah dipakai).
  let site = null;
  {
    const { res, data } = await api(fetchImpl, token, '/sites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    });
    if (res.status === 201 || res.ok) {
      site = data;
    } else if (res.status === 422) {
      const found = await api(fetchImpl, token, `/sites?name=${encodeURIComponent(name)}`);
      const match = Array.isArray(found.data) ? found.data.find((s) => s.name === name) : null;
      if (match) {
        site = match;
      } else {
        return { ok: false, error: `Netlify: nama site "${name}" sudah dipakai orang lain. Coba nama lain lewat opsi nama.` };
      }
    } else {
      return { ok: false, error: `Netlify: gagal membuat site (HTTP ${res.status}: ${data?.message || 'tanpa pesan'}).` };
    }
  }
  const siteId = site.id;
  const siteName = site.name;
  const siteBase = (site.ssl_url || site.url || `https://${siteName}.netlify.app`).replace(/\/$/, '');

  // 2) Cari account id (dari site, kalau tidak ada lewat daftar akun).
  let accountId = site.account_id || null;
  if (!accountId) {
    const { res, data } = await api(fetchImpl, token, '/accounts');
    if (res.ok && Array.isArray(data) && data.length > 0) accountId = data[0].id;
  }
  if (!accountId) {
    return { ok: false, error: 'Netlify: tidak bisa menentukan account id (site tidak mengembalikan account_id dan daftar akun kosong).' };
  }

  // 3) Set secret DISCORD_WEBHOOK_URL di site itu (site-level, secret).
  //    scopes tanpa 'post_processing' — secret dilarang di scope itu
  //    (HTTP 422 kalau scopes dihilangkan, 2026-12-04).
  {
    const { res, data } = await api(fetchImpl, token, `/accounts/${accountId}/env?site_id=${siteId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([
        {
          key: 'DISCORD_WEBHOOK_URL',
          values: [{ context: 'production', value: webhookUrl }],
          scopes: ['builds', 'functions', 'runtime'],
          is_secret: true
        }
      ])
    });
    if (!res.ok && res.status !== 201) {
      // Var mungkin sudah ada dari deploy sebelumnya — update nilainya.
      const upd = await api(fetchImpl, token, `/accounts/${accountId}/env/DISCORD_WEBHOOK_URL?site_id=${siteId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ context: 'production', value: webhookUrl, scopes: ['builds', 'functions', 'runtime'] })
      });
      if (!upd.res.ok) {
        return { ok: false, error: `Netlify: gagal menyimpan secret DISCORD_WEBHOOK_URL (HTTP ${upd.res.status}: ${upd.data?.message || data?.message || 'tanpa pesan'}).` };
      }
    }
  }

  // 4) File-digest deploy: manifest hash, lalu upload yang diminta.
  const functionZip = createZip([{ path: 'forward.js', content: FUNCTION_SOURCE }]);
  const indexSha = sha1Hex(INDEX_HTML);
  const functionSha = sha256Hex(functionZip);
  let deployId = null;
  {
    const { res, data } = await api(fetchImpl, token, `/sites/${siteId}/deploys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        files: { '/index.html': indexSha },
        functions: { forward: functionSha }
      })
    });
    if (!res.ok && res.status !== 201) {
      return { ok: false, error: `Netlify: gagal membuat deploy (HTTP ${res.status}: ${data?.message || 'tanpa pesan'}).` };
    }
    deployId = data?.id || null;
    const required = Array.isArray(data?.required) ? data.required : [indexSha];
    const requiredFunctions = Array.isArray(data?.required_functions) ? data.required_functions : [functionSha];

    if (deployId && required.includes(indexSha)) {
      const up = await api(fetchImpl, token, `/deploys/${deployId}/files/index.html`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: Buffer.from(INDEX_HTML, 'utf8')
      });
      if (!up.res.ok) {
        return { ok: false, error: `Netlify: gagal upload index.html (HTTP ${up.res.status}).` };
      }
    }
    if (deployId && requiredFunctions.includes(functionSha)) {
      const up = await api(fetchImpl, token, `/deploys/${deployId}/functions/forward?runtime=js`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: functionZip
      });
      if (!up.res.ok) {
        return { ok: false, error: `Netlify: gagal upload function forward (HTTP ${up.res.status}).` };
      }
    }
  }
  if (!deployId) {
    return { ok: false, error: 'Netlify: API tidak mengembalikan deploy id — cek dashboard Netlify.' };
  }

  // 5) Poll sampai deploy siap (state 'ready'), dibatasi budget.
  let ready = false;
  while (Date.now() < deadline) {
    const { res, data } = await api(fetchImpl, token, `/deploys/${deployId}`);
    if (res.ok && data?.state === 'ready') {
      ready = true;
      break;
    }
    if (res.ok && data?.state === 'error') {
      return { ok: false, error: `Netlify: deploy gagal diproses (state error). Cek dashboard Netlify untuk site ${siteName}.` };
    }
    await sleep(1000);
  }

  const url = `${siteBase}/.netlify/functions/forward`;
  if (!ready) {
    return {
      ok: true,
      url,
      warning: 'Deploy Netlify belum sempat dikonfirmasi siap sebelum batas waktu — URL di atas biasanya aktif dalam beberapa detik, coba lagi sebentar lagi kalau belum merespons.'
    };
  }
  return { ok: true, url };
}

export default function handler(req, res) {
  return res.status(405).json({ ok: false, error: 'File ini bukan endpoint HTTP, jangan dibuka langsung.' });
}
