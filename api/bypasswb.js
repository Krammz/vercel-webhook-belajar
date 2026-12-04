// api/bypasswb.js
// Handler /bypasswb — buat lapis (layer) baru buat satu webhook Discord
// di platform pilihan, otomatis lewat API platform itu.
//   /bypasswb webhook: <url webhook Discord> platform: <cloudflare|netlify|deno|supabase|firebase|replit|glitch> nama: <nama lapis, boleh kosong>
// Contoh: /bypasswb webhook: https://discord.com/api/webhooks/... platform: cloudflare nama: wb-ku
// Hasil: URL lapis publik baru, misal https://wb-ku.<subdomain>.workers.dev.
// Kirim POST JSON ke URL itu, nanti diteruskan ke webhook Discord kamu.
//
// Aturan keamanan (jangan dilanggar):
// - KHUSUS OWNER server, seperti /getwb. Bukan owner -> tolak (ephemeral).
// - SEMUA balasan ephemeral (flags 64). URL webhook TIDAK PERNAH ditulis
//   di balasan, di log, atau di file mana pun.
// - URL webhook cuma dikirim ke API platform sebagai secret/env binding,
//   tidak pernah ditulis di kode yang di-commit ke repo GitHub publik.
// - Kalau env var token platform belum diisi, balas nama env var yang
//   kurang (bukan nilainya).
//
// Waktu (Discord + Vercel Hobby):
// - Discord minta balasan pertama dalam 3 detik, jadi handler ini langsung
//   balas DEFERRED (type 5, ephemeral), baru kerja, lalu EDIT balasan
//   lewat interaction webhook (PATCH .../messages/@original).
// - Vercel Hobby mematikan function setelah ~10 detik, jadi deploy dibatasi
//   DEPLOY_DEADLINE_MS (7 detik). Kalau lewat dari itu, balas pesan timeout
//   yang jelas — deploy-nya kemungkinan belum selesai, suruh ulangi.
// - PENTING (2026-12-04): Vercel membekukan function begitu response
//   dikirim — pekerjaan async setelah res.json() tidak pernah jalan
//   (terbukti: invocation selesai 0.34 detik, "No outgoing requests",
//   bot stuck "thinking..." lalu "The application did not respond").
//   Karena itu pekerjaan lanjutan dijalankan lewat waitUntil() dari
//   @vercel/functions, yang memberitahu Vercel untuk menjaga function
//   tetap hidup sampai pekerjaan latar selesai.

import { InteractionResponseType } from 'discord-interactions';
import { waitUntil } from '@vercel/functions';
import { deploy as deployCloudflare, requiredEnv as cfEnv, label as cfLabel } from '../lib/platforms/cloudflare.js';
import { deploy as deployNetlify, requiredEnv as netlifyEnv, label as netlifyLabel } from '../lib/platforms/netlify.js';
import { deploy as deployDeno, requiredEnv as denoEnv, label as denoLabel } from '../lib/platforms/deno.js';
import { deploy as deploySupabase, requiredEnv as supabaseEnv, label as supabaseLabel } from '../lib/platforms/supabase.js';
import { deploy as deployFirebase, requiredEnv as firebaseEnv, label as firebaseLabel } from '../lib/platforms/firebase.js';
import { deploy as deployReplit, requiredEnv as replitEnv, label as replitLabel } from '../lib/platforms/replit.js';
import { deploy as deployGlitch, requiredEnv as glitchEnv, label as glitchLabel } from '../lib/platforms/glitch.js';

export const DEPLOY_DEADLINE_MS = 7000;

export const PLATFORMS = {
  cloudflare: { label: cfLabel, envVars: cfEnv, deploy: deployCloudflare },
  netlify: { label: netlifyLabel, envVars: netlifyEnv, deploy: deployNetlify },
  deno: { label: denoLabel, envVars: denoEnv, deploy: deployDeno },
  supabase: { label: supabaseLabel, envVars: supabaseEnv, deploy: deploySupabase },
  firebase: { label: firebaseLabel, envVars: firebaseEnv, deploy: deployFirebase },
  replit: { label: replitLabel, envVars: replitEnv, deploy: deployReplit },
  glitch: { label: glitchLabel, envVars: glitchEnv, deploy: deployGlitch }
};

export const PLATFORM_CHOICES = Object.keys(PLATFORMS);

// URL webhook Discord yang valid:
// https://discord.com/api/webhooks/<id angka>/<token>
// https://discordapp.com/api/webhooks/<id angka>/<token>
export function validateWebhookUrl(url) {
  return /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[\w-]+$/.test(url || '');
}

// Nama lapis -> slug yang aman dipakai semua platform:
// huruf kecil, hanya huruf/angka/hyphen, diawali huruf, maks 50 karakter.
export function slugifyName(input) {
  const slug = String(input || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
  if (!slug) return '';
  return /^[a-z]/.test(slug) ? slug : `wb-${slug}`;
}

export function randomSlug() {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < 4; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return `wb-${out}`;
}

export async function handleBypasswb({ body, res, env, fetchImpl = globalThis.fetch, deadlineMs = DEPLOY_DEADLINE_MS }) {
  const applicationId = body.application_id || '';
  const token = body.token || '';

  // Balasan pertama: DEFERRED (type 5, ephemeral) — harus keluar dalam
  // 3 detik setelah Discord kirim interaction, jadi dikirim dulu sebelum
  // cek apa pun. Hasil akhirnya dikirim lewat edit balasan ini.
  res.status(200).json({
    type: InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
    data: { flags: 64 }
  });
  console.log('[bypasswb] deferred sent, handler continues');

  // Pekerjaan lanjutan (cek owner, validasi, deploy, edit balasan)
  // dijalankan lewat waitUntil supaya Vercel tidak membekukan function
  // setelah balasan deferred dikirim. Tanpa waitUntil, invocation
  // selesai ~0.3 detik setelah response dan followup tidak pernah
  // terkirim (terbukti 2026-12-04). Di luar Vercel (misal harness tes),
  // waitUntil tidak ada — ditangkap dan lanjut dengan await biasa.
  const work = runBypasswbWork();
  try { waitUntil(work); } catch (_) { /* bukan di Vercel, lanjut saja */ }
  await work;

  async function runBypasswbWork() {
    // Edit balasan deferred tadi (PATCH interaction webhook, tanpa
    // Authorization — token interaction di URL sudah jadi kuncinya).
    const followup = async (content) => {
      try {
        const r = await fetchImpl(`https://discord.com/api/v10/webhooks/${applicationId}/${token}/messages/@original`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content, flags: 64 })
        });
        console.log('[bypasswb] followup status', r.status);
      } catch (err) {
        console.log('[bypasswb] followup error', String(err?.message || err));
      }
    };

    const guildId = body.guild_id || '';
    const userId = body.member?.user?.id || body.user?.id || '';
    const botToken = env.DISCORD_BOT_TOKEN || '';

    if (!guildId) {
      await followup('/bypasswb khusus owner server, tidak bisa dipakai di DM.');
      return;
    }
    if (!botToken) {
      await followup('DISCORD_BOT_TOKEN belum diisi di Vercel Environment Variables, jadi bot belum bisa verifikasi owner server.');
      return;
    }

    // Verifikasi owner server, seperti /getwb.
    let guildRes;
    try {
      guildRes = await fetchImpl(`https://discord.com/api/v10/guilds/${guildId}`, {
        headers: { Authorization: `Bot ${botToken}` },
        signal: AbortSignal.timeout(5000)
      });
    } catch (_) {
      await followup('Tidak bisa verifikasi owner server, coba lagi nanti.');
      return;
    }
    if (!guildRes.ok) {
      await followup('Tidak bisa verifikasi owner server, coba lagi nanti.');
      return;
    }
    const guild = await guildRes.json();
    if (!userId || userId !== guild.owner_id) {
      await followup('Perintah /bypasswb khusus owner server saja, kamu bukan owner server ini.');
      return;
    }

    const webhook = String(body.data?.options?.find((o) => o.name === 'webhook')?.value || '').trim();
    const platform = String(body.data?.options?.find((o) => o.name === 'platform')?.value || '').trim().toLowerCase();
    const namaInput = String(body.data?.options?.find((o) => o.name === 'nama')?.value || '').trim();

    if (!validateWebhookUrl(webhook)) {
      await followup('Webhook-nya harus URL Discord webhook yang valid. Contoh: /bypasswb webhook: https://discord.com/api/webhooks/... platform: cloudflare');
      return;
    }
    const platformDef = PLATFORMS[platform];
    if (!platformDef) {
      await followup(`Platform-nya tidak dikenal. Pilih: ${PLATFORM_CHOICES.join(', ')}.`);
      return;
    }
    const missing = platformDef.envVars.filter((v) => !env[v]);
    if (missing.length > 0) {
      await followup(`Platform ${platformDef.label} belum diaktifkan. Isi dulu di Vercel Environment Variables: ${missing.join(', ')}.`);
      return;
    }

    const slug = slugifyName(namaInput) || randomSlug();
    console.log('[bypasswb] deploy start', platform, slug);

    // Deploy dengan batas waktu — Vercel Hobby mematikan function ~10 detik.
    const timeout = new Promise((resolve) => setTimeout(() => resolve({ ok: false, error: 'TIMEOUT' }), deadlineMs));
    let result;
    try {
      result = await Promise.race([
        platformDef.deploy({ name: slug, webhookUrl: webhook, env, fetchImpl, budgetMs: deadlineMs }),
        timeout
      ]);
    } catch (err) {
      result = { ok: false, error: String(err?.message || err) };
    }
    console.log('[bypasswb] deploy result', result.ok, result.error || result.url || '');

    if (result.ok) {
      let content = `Lapis ${platformDef.label} sudah dibuat.\nNama: ${slug}\nURL lapis: ${result.url}\nKirim POST JSON ke URL itu, nanti diteruskan ke webhook Discord kamu.`;
      if (result.warning) content += `\n${result.warning}`;
      await followup(content);
      return;
    }
    if (result.error === 'TIMEOUT') {
      await followup(`Waktu habis — deploy ke ${platformDef.label} belum selesai dalam ${Math.round(deadlineMs / 1000)} detik (batas Vercel Hobby). Layer kemungkinan belum dibuat. Coba lagi nanti dengan nama yang sama.`);
      return;
    }
    await followup(`Gagal membuat lapis di ${platformDef.label}: ${result.error || 'tidak diketahui'}. Coba lagi nanti.`);
  }
}

export default function handler(req, res) {
  return res.status(405).json({ ok: false, error: 'File ini bukan endpoint HTTP, jangan dibuka langsung.' });
}
