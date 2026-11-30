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
// Perintah baru:
// /biyapas webhook: <url webhook> nama: <nama custom>
// /adby webhook: <url webhook> nama: <nama custom>
// Contoh: /biyapas webhook: https://discord.com/api/webhooks/... nama: krammzku
// Hasil: Bypass 1 - krammzku
//
// JANGAN taruh Bot Token / Public Key di chat atau di GitHub publik.
// Taruh di Vercel Environment Variables saja.

import { InteractionResponseType, InteractionType, verifyKey } from 'discord-interactions';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Hanya POST' });
  }

  const signature = req.headers['x-signature-ed25519'];
  const timestamp = req.headers['x-signature-timestamp'];
  const publicKey = process.env.DISCORD_PUBLIC_KEY || '';

  if (publicKey && signature && timestamp) {
    const rawBody = JSON.stringify(req.body);
    const isValid = await verifyKey(rawBody, signature, timestamp, publicKey);
    if (!isValid) {
      return res.status(401).json({ ok: false, error: 'Tanda tangan Discord tidak valid' });
    }
  }

  const body = req.body || {};

  if (body.type === InteractionType.PING) {
    return res.status(200).json({ type: InteractionResponseType.PONG });
  }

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

    if (command === 'adby' || command === 'biyapas') {
      const webhookOption = body.data?.options?.find((o) => o.name === 'webhook');
      const namaOption = body.data?.options?.find((o) => o.name === 'nama');
      const webhook = String(webhookOption?.value || '').trim();
      const namaInput = String(namaOption?.value || '').trim().slice(0, 50);
      if (!webhook.startsWith('https://discord.com/api/webhooks/')) {
        return res.status(200).json({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: { content: 'Webhook-nya harus URL Discord webhook yang valid. Contoh: /biyapas webhook: https://discord.com/api/webhooks/... nama: krammzku' }
        });
      }
      // Untuk belajar, nomor Bypass di versi bot ini pakai waktu.
      // Versi lengkap dengan nomor urut 1, 2, 3 ada di /api/bypass.js
      const id = Math.floor(Date.now() / 1000) % 100000;
      const nama = `Bypass ${id} - ${namaInput || 'tanpa-nama'}`;
      return res.status(200).json({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: { content: `${nama} sudah dibuat. Untuk nomor urut Bypass 1, 2, 3, pakai /api/bypass di Vercel. Lihat README_BYPASS.md.` }
      });
    }

    return res.status(200).json({
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: { content: `Perintah /${command} belum Ben ajarin. Coba /ping, /halo, /biyapas, atau /adby.` }
    });
  }

  return res.status(400).json({ ok: false, error: 'Tipe interaction tidak dikenal' });
}
