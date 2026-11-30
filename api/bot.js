// api/bot.js
// BOT DISCORD AUTO lewat Vercel - belajar
// Bedanya dengan webhook:
// - Webhook = cuma kirim 1 arah ke channel, tidak bisa balas perintah
// - Bot = bisa baca perintah dari user, lalu balas otomatis
// Alur bot di Vercel (Serverless, tanpa server 24 jam):
// User ketik /ping di Discord
// -> Discord kirim POST ke https://vercel-webhook-belajar.vercel.app/api/bot
// -> Vercel cek tanda tangan Discord, lalu balas JSON
// -> Discord tampilkan balasan itu di channel
//
// Cara pasang:
// 1. Buka https://discord.com/developers/applications -> New Application
// 2. Copy Application ID dan Public Key
// 3. Di Vercel project vercel-webhook-belajar -> Settings -> Environment Variables:
//    DISCORD_PUBLIC_KEY = Public Key dari Discord Developer Portal
//    DISCORD_WEBHOOK_URL = webhook kamu (sudah ada)
//    SHARED_KEY = belajar123
// 4. Di Discord Developer Portal -> General Information -> Interactions Endpoint URL:
//    https://vercel-webhook-belajar.vercel.app/api/bot
//    Klik Save, Discord akan tes kirim PING ke URL itu.
// 5. Daftarkan slash command /ping dan /halo di Discord Developer Portal,
//    atau pakai perintah register di bawah (lihat README_BOT.md)
// 6. Invite bot ke server kamu: OAuth2 -> URL Generator -> scope bot + applications.commands
//
// JANGAN taruh Bot Token / Public Key di chat atau di GitHub publik.
// Taruh di Vercel Environment Variables saja.

import { InteractionResponseType, InteractionType, verifyKey } from 'discord-interactions';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Hanya POST' });
  }

  // Verifikasi ini penting: memastikan request benar dari Discord, bukan dari orang lain.
  // Discord kirim header x-signature-ed25519 dan x-signature-timestamp.
  const signature = req.headers['x-signature-ed25519'];
  const timestamp = req.headers['x-signature-timestamp'];
  const publicKey = process.env.DISCORD_PUBLIC_KEY || '';

  // Untuk belajar di Postman, kalau DISCORD_PUBLIC_KEY belum diisi, lewati verifikasi.
  // Kalau sudah diisi, verifikasi wajib jalan.
  if (publicKey && signature && timestamp) {
    const rawBody = JSON.stringify(req.body);
    const isValid = await verifyKey(rawBody, signature, timestamp, publicKey);
    if (!isValid) {
      return res.status(401).json({ ok: false, error: 'Tanda tangan Discord tidak valid' });
    }
  }

  const body = req.body || {};

  // Discord PING - ini tes dari Discord saat kamu Save Interactions Endpoint URL
  if (body.type === InteractionType.PING) {
    return res.status(200).json({ type: InteractionResponseType.PONG });
  }

  // Perintah slash dari user
  if (body.type === InteractionType.APPLICATION_COMMAND) {
    const command = body.data?.name || '';
    const user = body.member?.user?.username || body.user?.username || 'kamu';

    if (command === 'ping') {
      return res.status(200).json({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: { content: `Pong! Halo ${user}, bot Vercel kamu hidup.` }
      });
    }

    if (command === 'halo') {
      return res.status(200).json({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: { content: `Halo ${user}! Ini balasan auto dari Vercel, bukan dari webhook biasa.` }
      });
    }

    if (command === 'kirim') {
      // Contoh AUTO seperti Jalur 1: bot terima perintah, lalu teruskan ke webhook
      // Ambil pesan dari option 'pesan' kalau ada, kalau tidak pakai teks default
      const pesanOption = body.data?.options?.find((o) => o.name === 'pesan');
      const pesan = String(pesanOption?.value || 'Halo dari bot lewat Jalur 1').slice(0, 500);
      const webhookUrl = process.env.DISCORD_WEBHOOK_URL || '';
      if (webhookUrl) {
        await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: pesan })
        });
      }
      return res.status(200).json({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: { content: `Sudah Ben teruskan ke channel: ${pesan}` }
      });
    }

    return res.status(200).json({
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: { content: `Perintah /${command} belum Ben ajarin. Coba /ping atau /halo.` }
    });
  }

  return res.status(400).json({ ok: false, error: 'Tipe interaction tidak dikenal' });
}
