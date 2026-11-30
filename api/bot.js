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
// Perintah baru:
// /biyapas webhook: <url webhook> nama: <nama custom>
// /adby webhook: <url webhook> nama: <nama custom>
// /getwb nama: <nama webhook> — buat webhook baru di channel tempat perintah diketik
// Contoh: /biyapas webhook: https://discord.com/api/webhooks/... nama: krammzku
// Hasil: Bypass 1 - krammzku
// /getwb butuh DISCORD_BOT_TOKEN di Vercel Environment Variables,
// karena membuat webhook harus lewat API Discord dengan Bot Token.
// Balasannya ephemeral (cuma yang ketik yang lihat), supaya URL webhook
// yang baru dibuat tidak kelihatan semua orang di channel.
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
        data: { content: `Halo ${user}! Ini bot Vercel kamu.` }
      });
    }

    if (command === 'biyapas' || command === 'adby') {
      const webhookOption = body.data?.options?.find((o) => o.name === 'webhook');
      const namaOption = body.data?.options?.find((o) => o.name === 'nama');
      const webhookUrl = String(webhookOption?.value || '').trim();
      const nama = String(namaOption?.value || 'tanpa nama').trim().slice(0, 80) || 'tanpa nama';
      if (!webhookUrl) {
        return res.status(200).json({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: { content: 'Kasih URL webhook-nya dulu, contoh: /biyapas webhook: https://discord.com/api/webhooks/... nama: krammzku' }
        });
      }
      const sharedKey = process.env.SHARED_KEY || '';
      const webhookRes = await fetch('https://vercel-webhook-belajar.vercel.app/api/bypass', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-shared-key': sharedKey },
        body: JSON.stringify({ webhookUrl })
      });
      if (!webhookRes.ok) {
        return res.status(200).json({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: { content: 'Gagal mengambil data bypass, coba lagi nanti.' }
        });
      }
      const bypass = await webhookRes.json();
      const balasan = bypass.ok
        ? `${bypass.jumlah ?? 0} Data Bypass\n${(bypass.data || []).map((item, i) => `${i + 1}. ${item}`).join('\n')}`
        : 'Data bypass kosong.';
      return res.status(200).json({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: { content: `Bypass ${command === 'adby' ? '2' : '1'} - ${nama}\n${balasan}` }
      });
    }

    if (command === 'getwb') {
      // /getwb KHUSUS OWNER server — user lain tidak bisa pakai.
      // Ben cek ke Discord API: owner server itu user yang id-nya sama
      // dengan owner_id guild tempat perintah diketik.
      const namaOption = body.data?.options?.find((o) => o.name === 'nama');
      const namaWebhook = String(namaOption?.value || 'Bypass Webhook').trim().slice(0, 80) || 'Bypass Webhook';
      const channelId = body.channel_id || '';
      const guildId = body.guild_id || '';
      const userId = body.member?.user?.id || body.user?.id || '';
      const botToken = process.env.DISCORD_BOT_TOKEN || '';
      const reply = (content) => res.status(200).json({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: { content, flags: 64 }
      });
      if (!guildId) {
        return reply('/getwb khusus owner server, tidak bisa dipakai di DM.');
      }
      if (!channelId) {
        return reply('Tidak bisa tahu channel-nya, coba ketik /getwb di dalam channel.');
      }
      if (!botToken) {
        return reply('DISCORD_BOT_TOKEN belum diisi di Vercel Environment Variables, jadi bot belum bisa membuat webhook.');
      }
      const guildRes = await fetch(`https://discord.com/api/v10/guilds/${guildId}`, {
        headers: { 'Authorization': `Bot ${botToken}` }
      });
      if (!guildRes.ok) {
        return reply('Tidak bisa verifikasi owner server, coba lagi nanti.');
      }
      const guild = await guildRes.json();
      if (!userId || userId !== guild.owner_id) {
        return reply('Perintah /getwb khusus owner server saja, kamu bukan owner server ini.');
      }
      // /getwb itu GET webhook yang sudah ada, bukan buat baru.
      // Ben ambil daftar webhook channel ini dari Discord API,
      // lalu tampilkan yang pertama (atau yang namanya cocok, kalau diisi).
      const listRes = await fetch(`https://discord.com/api/v10/channels/${channelId}/webhooks`, {
        headers: { 'Authorization': `Bot ${botToken}` }
      });
      if (!listRes.ok) {
        if (listRes.status === 403) {
          return reply('Bot tidak punya izin Manage Webhooks di channel ini, jadi tidak bisa mengambil daftar webhook. Minta owner server kasih izin itu ke bot deprau, atau pakai channel lain.');
        }
        return reply(`Gagal mengambil webhook (Discord balas ${listRes.status}). Coba lagi nanti.`);
      }
      const webhooks = await listRes.json();
      if (!webhooks.length) {
        return reply('Di channel ini belum ada webhook sama sekali. Buat dulu webhook di pengaturan channel, baru pakai /getwb lagi.');
      }
      const picked = webhooks.find((w) => w.name === namaWebhook) || webhooks[0];
      return reply(`Webhook di channel ini sudah ada.\nNama: ${picked.name}\nURL webhook kamu (jangan disebar): ${picked.url}`);
    }

    return res.status(200).json({
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: { content: `Perintah /${command} belum dikenal.` }
    });
  }

  return res.status(200).json({ ok: true });
}
