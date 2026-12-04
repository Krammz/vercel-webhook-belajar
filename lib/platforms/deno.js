// api/platforms/deno.js
// Deploy lapis ke Deno Deploy lewat Deno Deploy REST API v2.
// (Diverifikasi dari migration guide + OpenAPI spec resmi Deno Deploy v2,
//  2026-12-04. PENTING: API v1 di api.deno.com/v1 sudah MATI sejak
//  2026-07-20 — yang dipakai sekarang v2 di https://api.deno.com/v2,
//  token prefix "ddo_...". URL publik bentuknya
//  https://<app-slug>.<org-slug>.deno.net — org slug diambil dari
//  hostname timeline revision yang berhasil, JANGAN ditebak.
//  PERINGATAN: Deno Deploy akan TUTUP April 2027 (diumumkan 2026-10-09,
//  Deno gabung Cloudflare). Lapis Deno yang dibuat sekarang umurnya
//  cuma ~4 bulan — untuk jangka panjang pakai Cloudflare/Netlify.)
// Env yang dibutuhkan (di Vercel Environment Variables):
//   DENO_DEPLOY_TOKEN — Deno Deploy v2 org token (prefix ddo_...,
//                       dashboard -> organization -> Access Tokens).
// Alur deploy:
//   1) POST /v2/apps — buat app (slug, config runtime dynamic,
//      entrypoint main.ts, env var DISCORD_WEBHOOK_URL secret).
//      Kalau slug sudah dipakai (409), lanjut pakai app itu.
//   2) POST /v2/apps/{slug}/deploy — deploy revision (assets main.ts
//      + config + env var). Build jalan async, balasan 202.
//   3) Poll GET /v2/revisions/{id} sampai status succeeded/failed
//      (dibatasi budgetMs), lalu ambil hostname dari timelines.
// URL publik: https://<app-slug>.<org-slug>.deno.net

const API_BASE = 'https://api.deno.com/v2';

export const platformId = 'deno';
export const label = 'Deno Deploy';
export const requiredEnv = ['DENO_DEPLOY_TOKEN'];

// Kode function yang di-deploy (Deno).
// Terima POST, teruskan body JSON ke webhook Discord dari env var,
// balas dengan status Discord. TIDAK ada URL webhook di sini.
export const FUNCTION_SOURCE = `export default {
  async fetch(request) {
    if (request.method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405 });
    }
    const body = await request.text();
    const res = await fetch(Deno.env.get('DISCORD_WEBHOOK_URL'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body
    });
    return new Response(null, { status: res.status });
  }
};
`;

// Slug Deno: 3-32 karakter, huruf kecil/angka/strip, tidak boleh
// diawali/diakhiri strip, tidak boleh ada strip ganda di posisi 3-4.
export function denoSlug(name) {
  let s = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '')
    .slice(0, 32)
    .replace(/-+$/, '');
  if (s.length < 3) s = `wb-${s || 'layer'}`.slice(0, 32);
  return s;
}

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

const APP_CONFIG = {
  install: 'deno install',
  runtime: { type: 'dynamic', entrypoint: 'main.ts' }
};

export async function deploy({ name, webhookUrl, env, fetchImpl = fetch, budgetMs = 5000 } = {}) {
  const token = env?.DENO_DEPLOY_TOKEN;
  if (!token) return { ok: false, error: 'Platform Deno Deploy belum dikonfigurasi: isi env var DENO_DEPLOY_TOKEN di Vercel dulu.' };
  const slug = denoSlug(name);
  const deadline = Date.now() + budgetMs;

  // 1) Buat app (atau pakai lagi kalau slug sudah ada).
  {
    const { res, data } = await api(fetchImpl, token, '/apps', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug,
        config: APP_CONFIG,
        env_vars: [{ key: 'DISCORD_WEBHOOK_URL', value: webhookUrl, secret: true }]
      })
    });
    if (res.status === 409) {
      const check = await api(fetchImpl, token, `/apps/${slug}`);
      if (!check.res.ok) {
        return { ok: false, error: `Deno Deploy: slug "${slug}" sudah dipakai tapi tidak bisa dibuka (HTTP ${check.res.status}). Coba nama lain lewat opsi nama.` };
      }
    } else if (!res.ok && res.status !== 201) {
      return { ok: false, error: `Deno Deploy: gagal membuat app (HTTP ${res.status}: ${data?.message || 'tanpa pesan'}).` };
    }
  }

  // 2) Deploy revision baru.
  let revisionId = null;
  {
    const { res, data } = await api(fetchImpl, token, `/apps/${slug}/deploy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assets: { 'main.ts': { kind: 'file', content: FUNCTION_SOURCE, encoding: 'utf-8' } },
        config: APP_CONFIG,
        env_vars: [{ key: 'DISCORD_WEBHOOK_URL', value: webhookUrl }],
        production: true
      })
    });
    if (!res.ok && res.status !== 202) {
      return { ok: false, error: `Deno Deploy: gagal deploy revision (HTTP ${res.status}: ${data?.message || 'tanpa pesan'}).` };
    }
    revisionId = data?.id || null;
  }
  if (!revisionId) {
    return { ok: false, error: 'Deno Deploy: API tidak mengembalikan revision id — cek dashboard Deno Deploy.' };
  }

  // 3) Poll revision sampai succeeded/failed (build async).
  let revision = null;
  while (Date.now() < deadline) {
    const { res, data } = await api(fetchImpl, token, `/revisions/${revisionId}`);
    if (!res.ok) {
      return { ok: false, error: `Deno Deploy: gagal mengecek status revision (HTTP ${res.status}).` };
    }
    revision = data;
    if (data?.status === 'succeeded' || data?.status === 'failed' || data?.status === 'skipped') break;
    await sleep(1000);
  }
  if (!revision || revision.status !== 'succeeded') {
    if (revision?.status === 'failed') {
      return { ok: false, error: `Deno Deploy: build gagal (${revision.failure_reason || 'tanpa alasan'}). Cek dashboard Deno Deploy.` };
    }
    return { ok: false, error: 'Deno Deploy: build masih berjalan saat batas waktu habis. Cek dashboard Deno Deploy — revision akan aktif sendiri begitu selesai.' };
  }

  // 4) URL publik dari hostname timeline revision (Production dulu).
  const timelines = Array.isArray(revision.timelines) ? revision.timelines : [];
  const production = timelines.find((t) => t.name === 'Production') || timelines[0];
  const hostname = production?.hostnames?.[0] || null;
  if (!hostname) {
    return { ok: false, error: 'Deno Deploy: build berhasil tapi API tidak mengembalikan hostname — cek dashboard Deno Deploy untuk URL app-nya.' };
  }
  return { ok: true, url: `https://${hostname}` };
}

export default function handler(req, res) {
  return res.status(405).json({ ok: false, error: 'File ini bukan endpoint HTTP, jangan dibuka langsung.' });
}
