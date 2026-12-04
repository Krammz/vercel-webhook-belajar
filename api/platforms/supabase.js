// api/platforms/supabase.js
// Deploy lapis ke Supabase Edge Functions lewat Supabase Management API.
// (Diverifikasi dari dokumentasi + Management API reference resmi
//  Supabase, 2026-12-04. Endpoint lama POST /v1/projects/{ref}/functions
//  sudah deprecated — yang dipakai sekarang
//  POST /v1/projects/{ref}/functions/deploy?slug={slug} multipart.)
// Env yang dibutuhkan (di Vercel Environment Variables):
//   SUPABASE_ACCESS_TOKEN — Personal access token Supabase (dashboard ->
//                           Account -> Access Tokens).
//   SUPABASE_PROJECT_REF  — Project ref Supabase (dashboard -> Project
//                           Settings -> General -> Reference ID).
// Alur deploy:
//   1) POST /v1/projects/{ref}/secrets — set secret
//      DISCORD_WEBHOOK_URL (project-wide, langsung aktif, tanpa redeploy).
//   2) POST /v1/projects/{ref}/functions/deploy?slug=<slug> — upload
//      function (multipart: part 'file' = index.ts, part 'metadata' =
//      JSON {entrypoint_path, verify_jwt: false, name}).
// URL publik: https://<ref>.supabase.co/functions/v1/<slug>
// Catatan: function dibuat dengan verify_jwt: false supaya bisa dipanggil
// tanpa token Supabase (yang manggil cuma Lua / siapa pun yang pegang URL).
// PERINGATAN: `verify_jwt` di dalam metadata deploy BELUM tentu diterima
// API resmi (tidak ada di dokumentasi referensi resmi — cuma dari sumber
// komunitas). Karena itu modul ini VERIFIKASI setelah deploy: GET function,
// kalau verify_jwt masih true, coba PATCH jadi false. Kalau PATCH gagal,
// kembalikan URL + warning (penelepon harus kirim anon key).

const API_BASE = 'https://api.supabase.com/v1';

export const platformId = 'supabase';
export const label = 'Supabase Edge Functions';
export const requiredEnv = ['SUPABASE_ACCESS_TOKEN', 'SUPABASE_PROJECT_REF'];

// Kode function yang di-deploy (Deno, Supabase Edge Functions).
// Terima POST, teruskan body JSON ke webhook Discord dari secret,
// balas dengan status Discord. TIDAK ada URL webhook di sini.
export const FUNCTION_SOURCE = `Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 });
  }
  const body = await req.text();
  const res = await fetch(Deno.env.get('DISCORD_WEBHOOK_URL'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body
  });
  return new Response(null, { status: res.status });
});
`;

export async function deploy({ name, webhookUrl, env, fetchImpl = fetch } = {}) {
  const token = env?.SUPABASE_ACCESS_TOKEN;
  const projectRef = env?.SUPABASE_PROJECT_REF;
  if (!token || !projectRef) {
    return { ok: false, error: 'Platform Supabase belum dikonfigurasi: isi env var SUPABASE_ACCESS_TOKEN dan SUPABASE_PROJECT_REF di Vercel dulu.' };
  }

  // 1) Set secret DISCORD_WEBHOOK_URL (project-wide).
  {
    const res = await fetchImpl(`${API_BASE}/projects/${projectRef}/secrets`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify([{ name: 'DISCORD_WEBHOOK_URL', value: webhookUrl }])
    });
    if (!res.ok && res.status !== 201) {
      let msg = 'tanpa pesan';
      try {
        msg = (await res.json())?.message || msg;
      } catch (_) {}
      return { ok: false, error: `Supabase: gagal menyimpan secret DISCORD_WEBHOOK_URL (HTTP ${res.status}: ${msg}).` };
    }
  }

  // 2) Deploy function (multipart: file + metadata).
  {
    const form = new FormData();
    form.append('file', new Blob([FUNCTION_SOURCE], { type: 'application/octet-stream' }), 'index.ts');
    form.append(
      'metadata',
      new Blob([JSON.stringify({ entrypoint_path: 'index.ts', verify_jwt: false, name })], { type: 'application/json' })
    );
    const res = await fetchImpl(`${API_BASE}/projects/${projectRef}/functions/deploy?slug=${encodeURIComponent(name)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form
    });
    if (!res.ok && res.status !== 201) {
      let msg = 'tanpa pesan';
      try {
        msg = (await res.json())?.message || msg;
      } catch (_) {}
      return { ok: false, error: `Supabase: gagal deploy function (HTTP ${res.status}: ${msg}).` };
    }
  }

  // 3) Verifikasi verify_jwt (metadata di atas belum tentu diterima API).
  //    GET function; kalau masih true, coba PATCH jadi false.
  let jwtWarning = null;
  {
    const res = await fetchImpl(`${API_BASE}/projects/${projectRef}/functions/${encodeURIComponent(name)}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    let fn = null;
    try {
      fn = await res.json();
    } catch (_) {}
    if (res.ok && fn && fn.verify_jwt === true) {
      const patch = await fetchImpl(`${API_BASE}/projects/${projectRef}/functions/${encodeURIComponent(name)}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ verify_jwt: false })
      });
      let patched = null;
      try {
        patched = await patch.json();
      } catch (_) {}
      if (!patch.ok || (patched && patched.verify_jwt === true)) {
        jwtWarning = 'Supabase: verify_jwt masih aktif — URL lapis butuh header Authorization Bearer <anon key> Supabase saat dipanggil. Set verify_jwt=false lewat Dashboard/CLI kalau mau tanpa token.';
      }
    } else if (!res.ok) {
      jwtWarning = 'Supabase: tidak bisa memverifikasi verify_jwt lewat API — kalau POST ke URL ini dibalas 401, set verify_jwt=false lewat Dashboard/CLI.';
    }
  }

  const result = { ok: true, url: `https://${projectRef}.supabase.co/functions/v1/${name}` };
  if (jwtWarning) result.warning = jwtWarning;
  return result;
}

export default function handler(req, res) {
  return res.status(405).json({ ok: false, error: 'File ini bukan endpoint HTTP, jangan dibuka langsung.' });
}
