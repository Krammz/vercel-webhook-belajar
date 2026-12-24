// api/webhook.js
// Starter belajar Vercel + Discord Webhook
// Alur: Jalur 2 dulu -> kalau OK baru Jalur 1
// AMAN: tidak ada ambil password, tidak ada kirim data pribadi.
// Hanya meneruskan teks tes yang kamu kirim sendiri.
//
// Cara pakai:
// 1. Deploy ke Vercel
// 2. Di Vercel Dashboard -> Settings -> Environment Variables, tambah:
//    DISCORD_WEBHOOK_URL = URL webhook dari server Discord kamu sendiri
//    SHARED_KEY = kata sandi rahasia buatanmu sendiri (contoh: belajar123)
//    - Kalau SHARED_KEY tidak diisi, mode belajar tetap jalan tapi tanpa cek kunci.
// 3. POST ke https://nama-project-kamu.vercel.app/api/webhook
//    Body JSON: { "step": "jalur2", "key": "belajar123" }
//    Kalau jawabannya { ok:true, bukaJalur1:true }, baru kirim:
//    Body JSON: { "step": "jalur1", "key": "belajar123", "pesan": "Halo dari Jalur 1" }

import healthHandler from '../lib/handlers/health.js';
import jalur1Handler from '../lib/handlers/jalur1.js';
import jalur2Handler from '../lib/handlers/jalur2.js';

export default async function handler(req, res) {
  const route = req.query?.route;
  if (route === 'health') return healthHandler(req, res);
  if (route === 'jalur1') return jalur1Handler(req, res);
  if (route === 'jalur2') return jalur2Handler(req, res);
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Hanya POST yang diizinkan' });
  }

  const body = req.body || {};
  const step = String(body.step || '');
  const pesan = String(body.pesan || 'Halo dari Jalur 1! Ini pesan tes belajar.').slice(0, 500);
  const key = String(body.key || '');

  // Cek kunci sederhana (belajar). Kalau SHARED_KEY diisi di Vercel, kunci harus cocok.
  const sharedKey = process.env.SHARED_KEY || '';
  if (sharedKey && key !== sharedKey) {
    return res.status(401).json({ ok: false, error: 'Key salah' });
  }

  // JALUR 2: dibuka / dicek dulu. Di sini cuma validasi, belum kirim ke Discord.
  if (step === 'jalur2') {
    return res.status(200).json({
      ok: true,
      bukaJalur1: true,
      pesan: 'Jalur 2 berhasil dibuka. Sekarang boleh buka Jalur 1.'
    });
  }

  // JALUR 1: baru jalan kalau Jalur 2 sudah berhasil.
  // Di sini baru diteruskan ke Discord pakai URL yang disimpan di Environment Variable.
  if (step === 'jalur1') {
    const webhookUrl = process.env.DISCORD_WEBHOOK_URL || '';
    if (!webhookUrl) {
      return res.status(500).json({ ok: false, error: 'DISCORD_WEBHOOK_URL belum diisi di Vercel' });
    }

    const discordRes = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: pesan })
    });

    if (!discordRes.ok) {
      return res.status(502).json({ ok: false, error: 'Gagal kirim ke Discord' });
    }

    return res.status(200).json({ ok: true, pesan: 'Jalur 1 berhasil terkirim ke Discord' });
  }

  return res.status(400).json({ ok: false, error: 'step harus jalur2 atau jalur1' });
}
