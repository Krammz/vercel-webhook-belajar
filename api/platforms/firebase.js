// api/platforms/firebase.js
// Deploy lapis ke Firebase Cloud Functions (Google Cloud Functions gen 2)
// lewat Cloud Functions REST API.
// (Diverifikasi dari dokumentasi proto/API resmi Google Cloud Functions
//  v2, 2026-12-04.)
// Env yang dibutuhkan (di Vercel Environment Variables):
//   FIREBASE_TOKEN — token OAuth2 GCP (Bearer) yang punya izin deploy
//                    Cloud Functions di project itu. BUKAN Firebase CI token
//                    dari `firebase login:ci` (itu refresh token, tidak bisa
//                    langsung dipakai sebagai Bearer). Cara dapat: buat
//                    service account dengan role Cloud Functions Admin lalu
//                    tukar jadi access token, atau `gcloud auth print-access-token`
//                    (token itu pendek umurnya — cuma buat tes, bukan produksi).
//   FIREBASE_PROJECT_ID — ID project GCP/Firebase.
//   FIREBASE_LOCATION — lokasi function, default us-central1.
// PENTING: Cloud Functions gen 2 WAJIB billing aktif di project GCP-nya.
// Tanpa billing, deploy ditolak. Runtime nodejs20 sudah DECOMMISSIONED
// sejak 2026-10-30 — dipakai nodejs22. Build function gen 2 butuh 1-3
// menit, jadi deploy ini TIDAK akan selesai di dalam batas 10 detik
// Vercel Hobby — handler mengembalikan URL prediksi + peringatan kalau
// build masih berjalan.
// PENTING 2: function gen 2 TIDAK otomatis bisa dipanggil publik —
// setelah build selesai, modul ini memberi izin `roles/run.invoker`
// ke `allUsers` di Cloud Run service-nya (GET + POST setIamPolicy).
// Tanpa langkah ini, POST tanpa auth dibalas 403.
// Alur deploy:
//   1) POST .../functions:generateUploadUrl — minta URL upload source.
//   2) PUT uploadUrl — upload zip (package.json + index.js). TANPA
//      header Authorization (URL upload sudah ditandatangani).
//   3) POST .../functions?functionId=<nama> — buat function (buildConfig
//      + serviceConfig, env var DISCORD_WEBHOOK_URL, ingress ALLOW_ALL).
//      Kalau function sudah ada (409), PATCH dengan updateMask.
//   4) Poll operasi sampai done (dibatasi budgetMs); kalau belum selesai,
//      kembalikan URL prediksi + warning.
//   5) Kalau build selesai: Cloud Run setIamPolicy (roles/run.invoker
//      ke allUsers) supaya URL-nya bisa dipanggil tanpa auth.
// URL publik: https://<region>-<project>.cloudfunctions.net/<nama>

import { createZip } from './_zip.js';

const API_BASE = 'https://cloudfunctions.googleapis.com/v2';
const RUN_API_BASE = 'https://run.googleapis.com/v2';

export const platformId = 'firebase';
export const label = 'Firebase Cloud Functions';
export const requiredEnv = ['FIREBASE_TOKEN', 'FIREBASE_PROJECT_ID'];

// Kode function yang di-deploy (Node.js, Cloud Functions gen 2).
// Terima POST, teruskan body JSON ke webhook Discord dari env var,
// balas dengan status Discord. TIDAK ada URL webhook di sini.
export const FUNCTION_SOURCE = `const { onRequest } = require('firebase-functions/v2/https');

exports.forward = onRequest(async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).send('Method Not Allowed');
  }
  const r = await fetch(process.env.DISCORD_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req.body)
  });
  res.status(r.status).send();
});
`;

export const FUNCTION_PACKAGE_JSON = JSON.stringify(
  {
    name: 'bypasswb-layer',
    version: '1.0.0',
    main: 'index.js',
    dependencies: { 'firebase-functions': '^6.0.0' }
  },
  null,
  2
);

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

// Beri izin publik ke Cloud Run service di balik function gen 2:
// roles/run.invoker ke allUsers. Tanpa ini, POST tanpa auth dibalas 403.
// setIamPolicy menimpa seluruh policy — jadi GET dulu lalu gabung.
async function makePublic(fetchImpl, token, serviceName) {
  const getRes = await fetchImpl(`${RUN_API_BASE}/${serviceName}:getIamPolicy`, {
    headers: { Authorization: `Bearer ${token}` }
  }).catch(() => null);
  let policy = { bindings: [] };
  if (getRes?.ok) {
    try {
      policy = (await getRes.json()) || policy;
    } catch (_) {}
  }
  const bindings = Array.isArray(policy.bindings) ? [...policy.bindings] : [];
  const invoker = bindings.find((b) => b.role === 'roles/run.invoker');
  if (invoker) {
    if (!Array.isArray(invoker.members)) invoker.members = [];
    if (!invoker.members.includes('allUsers')) invoker.members.push('allUsers');
  } else {
    bindings.push({ role: 'roles/run.invoker', members: ['allUsers'] });
  }
  const setRes = await fetchImpl(`${RUN_API_BASE}/${serviceName}:setIamPolicy`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ policy: { ...policy, bindings } })
  }).catch(() => null);
  return Boolean(setRes?.ok);
}

export async function deploy({ name, webhookUrl, env, fetchImpl = fetch, budgetMs = 5000 } = {}) {
  const token = env?.FIREBASE_TOKEN;
  const projectId = env?.FIREBASE_PROJECT_ID;
  const location = env?.FIREBASE_LOCATION || 'us-central1';
  if (!token || !projectId) {
    return { ok: false, error: 'Platform Firebase belum dikonfigurasi: isi env var FIREBASE_TOKEN dan FIREBASE_PROJECT_ID di Vercel dulu.' };
  }
  const deadline = Date.now() + budgetMs;
  const parent = `/projects/${projectId}/locations/${location}`;
  const predictedUrl = `https://${location}-${projectId}.cloudfunctions.net/${name}`;

  // 1) Minta URL upload source.
  let storageSource = null;
  let uploadUrl = null;
  {
    const { res, data } = await api(fetchImpl, token, `${parent}/functions:generateUploadUrl`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    if (!res.ok) {
      return { ok: false, error: `Firebase: gagal minta upload URL (HTTP ${res.status}: ${data?.error?.message || 'tanpa pesan'}). Pastikan billing aktif dan API Cloud Functions/Cloud Build/Artifact Registry sudah di-enable.` };
    }
    storageSource = data?.storageSource || null;
    uploadUrl = data?.uploadUrl || null;
  }
  if (!storageSource?.bucket || !storageSource?.object || !uploadUrl) {
    return { ok: false, error: 'Firebase: generateUploadUrl tidak mengembalikan uploadUrl/storageSource — cek konfigurasi project GCP.' };
  }

  // 2) Upload zip source (TANPA Authorization).
  {
    const zip = createZip([
      { path: 'package.json', content: FUNCTION_PACKAGE_JSON },
      { path: 'index.js', content: FUNCTION_SOURCE }
    ]);
    const res = await fetchImpl(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/zip' },
      body: zip
    }).catch(() => null);
    if (!res || !res.ok) {
      return { ok: false, error: `Firebase: gagal upload source zip (HTTP ${res?.status || 'tanpa respons'}).` };
    }
  }

  // 3) Buat function (atau update kalau sudah ada).
  const functionBody = {
    environment: 'GEN_2',
    buildConfig: {
      runtime: 'nodejs22',
      entryPoint: 'forward',
      source: { storageSource }
    },
    serviceConfig: {
      environmentVariables: { DISCORD_WEBHOOK_URL: webhookUrl },
      ingressSettings: 'ALLOW_ALL'
    }
  };
  let operationName = null;
  {
    const { res, data } = await api(fetchImpl, token, `${parent}/functions?functionId=${encodeURIComponent(name)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(functionBody)
    });
    if (res.ok) {
      operationName = data?.name || null;
    } else if (res.status === 409) {
      const upd = await api(fetchImpl, token, `${parent}/functions/${encodeURIComponent(name)}?updateMask=buildConfig,serviceConfig`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(functionBody)
      });
      if (!upd.res.ok) {
        return { ok: false, error: `Firebase: function sudah ada tapi gagal di-update (HTTP ${upd.res.status}: ${upd.data?.error?.message || 'tanpa pesan'}).` };
      }
      operationName = upd.data?.name || null;
    } else {
      return { ok: false, error: `Firebase: gagal membuat function (HTTP ${res.status}: ${data?.error?.message || 'tanpa pesan'}). Pastikan billing aktif di project GCP.` };
    }
  }
  if (!operationName) {
    return { ok: false, error: 'Firebase: API tidak mengembalikan nama operasi — cek dashboard Google Cloud.' };
  }

  // 4) Poll operasi sampai done (build gen 2 butuh 1-3 menit — hampir
  //    pasti belum selesai di dalam budget Vercel Hobby).
  let operation = null;
  while (Date.now() < deadline) {
    const { res, data } = await api(fetchImpl, token, `/${operationName}`);
    if (!res.ok) {
      return { ok: false, error: `Firebase: gagal mengecek status build (HTTP ${res.status}).` };
    }
    operation = data;
    if (data?.done) break;
    await sleep(2000);
  }
  if (operation?.done) {
    if (operation.error) {
      return { ok: false, error: `Firebase: build function gagal (${operation.error.message || 'tanpa pesan'}). Cek log di Google Cloud Console.` };
    }
    const uri = operation.response?.serviceConfig?.uri || null;
    const serviceName = operation.response?.serviceConfig?.service || null;
    let warning = null;
    if (serviceName) {
      let ok = false;
      try {
        ok = await makePublic(fetchImpl, token, serviceName);
      } catch (_) {
        ok = false;
      }
      if (!ok) {
        warning = 'Function dibuat, tapi gagal mengatur akses publik (Cloud Run IAM). Kalau POST ke URL ini dibalas 403, aktifkan "Allow unauthenticated invocations" di Google Cloud Console.';
      }
    } else {
      warning = 'Function dibuat, tapi akses publiknya belum bisa dipastikan — kalau POST ke URL ini dibalas 403, aktifkan "Allow unauthenticated invocations" di Google Cloud Console.';
    }
    const result = { ok: true, url: uri || predictedUrl };
    if (warning) result.warning = warning;
    return result;
  }
  return {
    ok: true,
    url: predictedUrl,
    warning: 'Build Firebase masih berjalan di Google Cloud (biasanya 1-3 menit). URL di atas baru aktif setelah build selesai — coba POST ke URL itu sebentar lagi. Kalau nanti dibalas 403, aktifkan "Allow unauthenticated invocations" di Google Cloud Console.'
  };
}

export default function handler(req, res) {
  return res.status(405).json({ ok: false, error: 'File ini bukan endpoint HTTP, jangan dibuka langsung.' });
}
