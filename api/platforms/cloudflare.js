// api/platforms/cloudflare.js
// Deploy lapis ke Cloudflare Workers lewat Workers REST API.
// Env yang dibutuhkan (di Vercel Environment Variables):
//   CF_API_TOKEN  — API token Cloudflare, izin "Workers Scripts Write"
//                   (atau "Workers Admin"). Buat di My Profile -> API Tokens.
//   CF_ACCOUNT_ID — ID akun Cloudflare (dashboard, kanan halaman Workers).
// Alur deploy:
//   1) PUT upload script (multipart: metadata JSON + kode worker).
//      URL webhook disimpan sebagai secret_text binding di metadata,
//      jadi TIDAK PERNAH ditulis di kode yang di-commit ke repo publik,
//      dan tidak pernah masuk log.
//   2) POST aktifkan workers.dev buat script itu.
//   3) GET subdomain akun -> URL publik https://<nama>.<subdomain>.workers.dev
// Sumber: Cloudflare API docs "Upload Worker" + "Get a Workers Subdomain"
// (developers.cloudflare.com/api/resources/workers/...), dicek 2026-12-04.
// Catatan: nama script harus diawali huruf, diakhiri huruf/angka, hanya
// huruf, angka, underscore, hyphen, maksimal 63 karakter.

const API_BASE = 'https://api.cloudflare.com/client/v4';

export const platformId = 'cloudflare';
export const label = 'Cloudflare Workers';
export const requiredEnv = ['CF_API_TOKEN', 'CF_ACCOUNT_ID'];

// Kode worker yang di-deploy. Minimal: terima POST, teruskan body JSON
// ke webhook Discord dari secret binding, balas dengan status Discord.
// TIDAK ada URL webhook di sini — dibaca dari env.DISCORD_WEBHOOK_URL.
export const WORKER_SOURCE = `export default {
  async fetch(request, env) {
    if (request.method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405 });
    }
    const body = await request.text();
    const res = await fetch(env.DISCORD_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body
    });
    return new Response(null, { status: res.status });
  }
};
`;

function cfError(status, payload) {
  const msg = payload?.errors?.[0]?.message || payload?.message || '';
  return `Cloudflare balas ${status}${msg ? `: ${msg}` : ''}`;
}

async function cfCall(fetchImpl, token, path, options = {}) {
  const res = await fetchImpl(`${API_BASE}${path}`, {
    ...options,
    signal: options.signal || AbortSignal.timeout(7000),
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.headers || {})
    }
  });
  return res;
}

export async function deploy({ name, webhookUrl, env, fetchImpl = globalThis.fetch }) {
  const token = env.CF_API_TOKEN || '';
  const accountId = env.CF_ACCOUNT_ID || '';
  if (!token || !accountId) {
    return { ok: false, error: 'CF_API_TOKEN atau CF_ACCOUNT_ID belum diisi.' };
  }
  if (!/^[A-Za-z][A-Za-z0-9_-]{0,62}$/.test(name) || !/[A-Za-z0-9]$/.test(name)) {
    return { ok: false, error: `Nama "${name}" tidak valid buat Cloudflare (harus diawali huruf, hanya huruf/angka/_/-, maks 63 karakter).` };
  }

  // 1) Upload script + secret binding (satu panggilan).
  const metadata = {
    main_module: 'worker.mjs',
    compatibility_date: '2024-01-01',
    bindings: [
      { type: 'secret_text', name: 'DISCORD_WEBHOOK_URL', text: webhookUrl }
    ]
  };
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('worker.mjs', new Blob([WORKER_SOURCE], { type: 'application/javascript+module' }));
  let uploadRes;
  try {
    uploadRes = await cfCall(fetchImpl, token, `/accounts/${accountId}/workers/scripts/${name}`, {
      method: 'PUT',
      body: form
    });
  } catch (err) {
    return { ok: false, error: `Tidak bisa hubungi Cloudflare: ${err?.message || 'network error'}` };
  }
  let uploadBody = null;
  try { uploadBody = await uploadRes.json(); } catch (_) { /* abaikan */ }
  if (!uploadRes.ok || uploadBody?.success === false) {
    return { ok: false, error: cfError(uploadRes.status, uploadBody) };
  }

  // 2) Aktifkan workers.dev buat script ini. Kalau gagal, jangan langsung
  // menyerah — lanjut cek subdomain; URL mungkin tetap jalan kalau akun
  // sudah mengaktifkan workers.dev secara global.
  let subdomainWarning = '';
  try {
    const subRes = await cfCall(fetchImpl, token, `/accounts/${accountId}/workers/scripts/${name}/subdomain`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: true })
    });
    if (!subRes.ok) {
      subdomainWarning = `Catatan: mengaktifkan workers.dev gagal (Cloudflare balas ${subRes.status}). Kalau URL lapisnya 404, aktifkan manual di dashboard Cloudflare (Workers & Pages -> worker ini -> Settings -> Domains).`;
    }
  } catch (_) {
    subdomainWarning = 'Catatan: mengaktifkan workers.dev gagal (network error). Kalau URL lapisnya 404, aktifkan manual di dashboard Cloudflare.';
  }

  // 3) Ambil subdomain akun buat bangun URL publik.
  let subRes2;
  try {
    subRes2 = await cfCall(fetchImpl, token, `/accounts/${accountId}/workers/subdomain`, { method: 'GET' });
  } catch (err) {
    return { ok: false, error: `Worker sudah di-upload, tapi tidak bisa ambil subdomain Cloudflare: ${err?.message || 'network error'}` };
  }
  let subBody = null;
  try { subBody = await subRes2.json(); } catch (_) { /* abaikan */ }
  const subdomain = subBody?.result?.subdomain || '';
  if (!subRes2.ok || !subdomain) {
    return { ok: false, error: 'Worker sudah di-upload, tapi akun Cloudflare ini belum punya subdomain workers.dev. Pilih subdomain dulu di dashboard Cloudflare (Workers & Pages), lalu ulangi perintah ini.' };
  }

  const result = { ok: true, url: `https://${name}.${subdomain}.workers.dev` };
  if (subdomainWarning) result.warning = subdomainWarning;
  return result;
}

export default function handler(req, res) {
  return res.status(405).json({ ok: false, error: 'File ini bukan endpoint HTTP, jangan dibuka langsung.' });
}
