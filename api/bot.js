// api/bot.js
// BOT DISCORD AUTO lewat Vercel - belajar
// Bedanya dengan webhook:
// - Webhook = cuma kirim 1 arah ke channel, tidak bisa balas perintah
// - Bot = bisa baca perintah dari user, lalu balas otomatis
// Alur bot di Vercel (Serverless, tanpa server 24 jam):
// User ketik /ping di Discord
// -> Discord kirim POST ke https://lib-auto.vercel.app/api/bot
// -> Vercel cek tanda tangan Discord, lalu balas JSON
// -> Discord tampilkan balasan itu di channel
//
// Perintah baru:
// /biyapas webhook: <url webhook> nama: <nama custom>
// /adby webhook: <url webhook> nama: <nama custom>
// /addmurid nama: <nama murid> kelas: <kelas, boleh kosong>
// Daftar murid, tersimpan permanen di KV seperti Bypass.
// Contoh: /addmurid nama: Krammz kelas: 10A
// Hasil: Murid 1 - Krammz (kelas 10A)
//
// /getwb nama: <nama webhook> — OTOMATIS BUAT webhook baru di channel
// tempat perintah diketik, lalu KIRIM URL webhook buatan itu ke yang ketik.
// Bukan GET yang sudah ada, bukan suruh buat di setting.
// Contoh: /biyapas webhook: https://discord.com/api/webhooks/... nama: krammzku
// Hasil: Bypass 1 - krammzku
//
// /getwb butuh DISCORD_BOT_TOKEN di Vercel Environment Variables,
// karena membuat webhook harus lewat API Discord dengan Bot Token.
// Balasannya ephemeral (cuma yang ketik yang lihat), supaya URL webhook
// yang baru dibuat tidak kelihatan semua orang di channel.
//
// /bypasswb webhook: <url webhook> platform: <cloudflare|netlify|deno|supabase|firebase|replit|glitch> nama: <nama lapis, boleh kosong>
//   — KHUSUS OWNER server, semua balasan ephemeral. Bot deploy lapis baru
//   di platform pilihan lewat API platform itu (lihat api/bypasswb.js),
//   lalu balas URL lapis publiknya. URL webhook tidak pernah dibalas ke
//   channel dan tidak pernah ditulis di repo. Tiap platform butuh token
//   sendiri di Vercel Environment Variables (lihat ACTIVATION.md).
//
// /setteks teks: <teks baru> — KHUSUS OWNER server, semua balasan
//   ephemeral. Yang berubah HANYA data id 9 di Vercel (api/teks.js):
//   teks baru menimpa teks lama id 9. Tidak ada Bypass yang dibuat
//   atau diubah, tidak ada pesan yang dikirim ke Discord oleh command
//   ini, id 1-6 tidak disentuh. Baca teksnya lewat
//   GET https://lib-auto.vercel.app/api/teks?id=9 (publik, tanpa key).
//
// JANGAN taruh Bot Token / Public Key di chat atau di GitHub publik.
// Taruh di Vercel Environment Variables saja.

import { InteractionResponseType, InteractionType, verifyKey } from 'discord-interactions';
import { handleBypasswb } from './bypasswb.js';
import { grantPgs, setupAll, createTicket, handleUploadCommand, handlePaymentCommand } from '../lib/discord-features.js';
import { waitUntil } from '@vercel/functions';

export const maxDuration = 60;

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

  if (body.type === InteractionType.MESSAGE_COMPONENT) {
    if (body.data?.custom_id === 'create_ticket') {
      const user = body.member?.user || body.user || {};
      const t = user.id ? await createTicket(user).catch(e=>({ok:false,status:0,message:String(e.message||e)})) : {ok:false,status:0};
      const content = t.ok
        ? (t.existing ? `🎫 Kamu sudah punya ticket terbuka: <#${t.channelId}>` : `🎫 Ticket kamu sudah dibuat: <#${t.channelId}>`)
        : `Gagal buat ticket (Discord ${t.status||'?'}${t.message ? ': '+t.message : ''}). Kasih tahu owner ya.`;
      return res.status(200).json({type:InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data:{content, flags:64}});
    }
    if (body.data?.custom_id === 'take_role_pgs') {
      const uid = body.member?.user?.id || body.user?.id || '';
      const g = uid ? await grantPgs(uid).catch(e=>({ok:false,status:0,message:String(e.message||e)})) : {ok:false,status:0};
      const content = g.ok
        ? (g.already ? '✅ Kamu sudah punya role **PGS**.' : '✅ Role **PGS** sudah dikasih. Selamat datang!')
        : `Gagal kasih role PGS (Discord ${g.status||'?'}${g.message ? ': '+g.message : ''}). Kasih tahu owner ya.`;
      return res.status(200).json({type:InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data:{content, flags:64}});
    }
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
      // /biyapas dan /adby itu OTOMATIS buat Bypass di Vercel:
      // bot panggil /api/bypass action add, Vercel kasih nomor urut
      // Bypass 1, Bypass 2, Bypass 3, lalu bot kirim hasilnya ke kamu.
      // Bukan nomor dari waktu lagi, dan bukan suruh buka /api/bypass manual.
      const bypassRes = await fetch('https://lib-auto.vercel.app/api/bypass', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add',
          key: process.env.SHARED_KEY || '',
          nama: namaInput,
          webhook
        })
      });
      if (!bypassRes.ok) {
        return res.status(200).json({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: { content: `Gagal membuat Bypass di Vercel (Vercel balas ${bypassRes.status}). Coba lagi nanti.` }
        });
      }
      const bypass = await bypassRes.json();
      if (!bypass.ok) {
        return res.status(200).json({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: { content: `Gagal membuat Bypass: ${bypass.error || 'tidak diketahui'}. Coba lagi nanti.` }
        });
      }
      return res.status(200).json({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: { content: `${bypass.nama} sudah dibuat otomatis.\nURL Bypass-nya: ${bypass.url}` }
      });
    }

    if (command === 'addmurid') {
      const namaOption = body.data?.options?.find((o) => o.name === 'nama');
      const kelasOption = body.data?.options?.find((o) => o.name === 'kelas');
      const namaInput = String(namaOption?.value || '').trim();
      const kelasInput = String(kelasOption?.value || '').trim();
      if (!namaInput) {
        return res.status(200).json({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: { content: 'Nama muridnya wajib diisi. Contoh: /addmurid nama: Krammz kelas: 10A' }
        });
      }
      const muridRes = await fetch('https://lib-auto.vercel.app/api/murid', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add',
          key: process.env.SHARED_KEY || '',
          nama: namaInput,
          kelas: kelasInput
        })
      });
      if (!muridRes.ok) {
        return res.status(200).json({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: { content: `Gagal menambah murid di Vercel (Vercel balas ${muridRes.status}). Coba lagi nanti.` }
        });
      }
      const murid = await muridRes.json();
      if (!murid.ok) {
        return res.status(200).json({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: { content: `Gagal menambah murid: ${murid.error || 'tidak diketahui'}. Coba lagi nanti.` }
        });
      }
      return res.status(200).json({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: { content: `${murid.nama} sudah ditambahkan${murid.kelas && murid.kelas !== '-' ? ` (kelas ${murid.kelas})` : ''}.` }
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
      // /getwb itu OTOMATIS BUAT webhook baru di channel ini,
      // lalu KIRIM URL webhook buatan itu ke yang ketik.
      // Bukan ambil yang sudah ada, bukan suruh buat di setting.
      const createRes = await fetch(`https://discord.com/api/v10/channels/${channelId}/webhooks`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bot ${botToken}`
        },
        body: JSON.stringify({ name: namaWebhook })
      });
      if (!createRes.ok) {
        if (createRes.status === 403) {
          return reply('Bot tidak punya izin Manage Webhooks di channel ini, jadi tidak bisa membuat webhook. Minta owner server kasih izin itu ke bot deprau, atau pakai channel lain.');
        }
        return reply(`Gagal membuat webhook (Discord balas ${createRes.status}). Coba lagi nanti.`);
      }
      const webhook = await createRes.json();
      return reply(`Webhook baru sudah Ben buat otomatis di channel ini.\nNama: ${webhook.name}\nURL webhook kamu (jangan disebar): ${webhook.url}`);
    }

    if (command === 'setteks') {
      // /setteks KHUSUS OWNER server — user lain tidak bisa pakai.
      // Yang berubah HANYA data id 9 di Vercel (teks baru menimpa teks
      // lama). Tidak ada Bypass yang dibuat/diubah, tidak ada pesan yang
      // dikirim ke Discord oleh command ini, id 1-6 tidak disentuh.
      // Cek owner sama seperti /getwb: owner_id guild tempat perintah
      // diketik harus sama dengan id user yang mengetik.
      const teksOption = body.data?.options?.find((o) => o.name === 'teks');
      const teksInput = String(teksOption?.value || '').trim();
      const guildId = body.guild_id || '';
      const userId = body.member?.user?.id || body.user?.id || '';
      const botToken = process.env.DISCORD_BOT_TOKEN || '';
      const reply = (content) => res.status(200).json({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: { content, flags: 64 }
      });
      if (!guildId) {
        return reply('/setteks khusus owner server, tidak bisa dipakai di DM.');
      }
      if (!teksInput) {
        return reply('Teksnya wajib diisi. Contoh: /setteks teks: Halo dunia');
      }
      if (!botToken) {
        return reply('DISCORD_BOT_TOKEN belum diisi di Vercel Environment Variables, jadi bot belum bisa verifikasi owner server.');
      }
      const guildRes = await fetch(`https://discord.com/api/v10/guilds/${guildId}`, {
        headers: { 'Authorization': `Bot ${botToken}` }
      });
      if (!guildRes.ok) {
        return reply('Tidak bisa verifikasi owner server, coba lagi nanti.');
      }
      const guild = await guildRes.json();
      if (!userId || userId !== guild.owner_id) {
        return reply('Hanya owner server yang bisa pakai /setteks.');
      }
      const teksRes = await fetch('https://lib-auto.vercel.app/api/teks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'set',
          key: process.env.SHARED_KEY || '',
          id: 9,
          teks: teksInput
        })
      });
      if (!teksRes.ok) {
        return reply(`Gagal menyimpan teks id 9 di Vercel (Vercel balas ${teksRes.status}). Coba lagi nanti.`);
      }
      const teks = await teksRes.json();
      if (!teks.ok) {
        return reply(`Gagal menyimpan teks id 9: ${teks.error || 'tidak diketahui'}. Coba lagi nanti.`);
      }
      const pratinjau = teksInput.slice(0, 200);
      return reply(`Teks id 9 sudah diubah.${pratinjau.length < teksInput.length ? ' (pratinjau 200 karakter pertama)' : ''}\n${pratinjau}`);
    }

    if (command === 'setupkrammz') {
      const guildId = body.guild_id || '';
      const userId = body.member?.user?.id || body.user?.id || '';
      const reply = (content) => res.status(200).json({type:InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,data:{content,flags:64}});
      const guildRes = await fetch(`https://discord.com/api/v10/guilds/${guildId}`, {headers:{Authorization:`Bot ${process.env.DISCORD_BOT_TOKEN||''}`}});
      if (!guildRes.ok) return reply('Tidak bisa verifikasi owner.');
      const guild = await guildRes.json();
      if (userId !== guild.owner_id) return reply('Khusus owner server.');
      const out = await setupAll().catch(e=>({error:String(e.message||e)}));
      return reply('Setup krammzbot selesai: ' + JSON.stringify(out));
    }

    if (command === 'upload') {
      // /upload KHUSUS dua akun Krammz (cek ID di handleUploadCommand).
      // Balas DEFERRED ephemeral dulu (batas 3 detik Discord), posting ke
      // krammz-files di latar lewat waitUntil (upload foto/video bisa lama),
      // lalu edit balasan ephemeral jadi konfirmasi + link pesan.
      const applicationId = body.application_id || '';
      const token = body.token || '';
      res.status(200).json({
        type: InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
        data: { flags: 64 }
      });
      const work = (async () => {
        let content;
        try {
          const out = await handleUploadCommand(body);
          content = out.content;
        } catch (e) {
          content = `Gagal posting /upload: ${String(e.message || e).slice(0, 300)}`;
        }
        try {
          await fetch(`https://discord.com/api/v10/webhooks/${applicationId}/${token}/messages/@original`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ content, flags: 64 })
          });
        } catch (_) { /* interaction kedaluwarsa, tidak ada lagi yang bisa dilakukan */ }
      })();
      try { waitUntil(work); } catch (_) { /* bukan di Vercel, lanjut saja */ }
      await work;
      return;
    }

    if (command === 'payment') {
      // /payment KHUSUS dua akun Krammz (cek ID di handlePaymentCommand).
      // Balas DEFERRED ephemeral dulu (batas 3 detik Discord), bot kirim
      // foto QRIS + teks payment ke channel ini di latar lewat waitUntil,
      // lalu edit balasan ephemeral jadi konfirmasi.
      const applicationId = body.application_id || '';
      const token = body.token || '';
      res.status(200).json({
        type: InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
        data: { flags: 64 }
      });
      const work = (async () => {
        let content;
        try {
          const out = await handlePaymentCommand(body);
          content = out.content;
        } catch (e) {
          content = `Gagal kirim /payment: ${String(e.message || e).slice(0, 300)}`;
        }
        try {
          await fetch(`https://discord.com/api/v10/webhooks/${applicationId}/${token}/messages/@original`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ content, flags: 64 })
          });
        } catch (_) { /* interaction kedaluwarsa, tidak ada lagi yang bisa dilakukan */ }
      })();
      try { waitUntil(work); } catch (_) { /* bukan di Vercel, lanjut saja */ }
      await work;
      return;
    }

    if (command === 'bypasswb') {
      // Logika /bypasswb ada di api/bypasswb.js (validasi, cek owner,
      // deferred reply, deploy ke platform, edit balasan). Semua balasan
      // ephemeral, URL webhook tidak pernah dibalas ke channel.
      return handleBypasswb({ body, res, env: process.env, fetchImpl: fetch });
    }

    // Perintah yang bukan punya deprau (misalnya punya bot lain yang
    // dipasang di server yang sama) tidak dijawab di channel umum,
    // supaya tidak mengganggu. Balasannya ephemeral: cuma yang ketik
    // yang lihat, orang lain di channel tidak lihat.
    return res.status(200).json({
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: { content: `Perintah /${command} bukan punya deprau, itu punya bot lain. Perintah deprau: /ping, /halo, /kirim, /biyapas, /adby, /addmurid, /getwb, /bypasswb, /setteks.`, flags: 64 }
    });
  }

  return res.status(400).json({ ok: false, error: 'Tipe interaction tidak dikenal' });
}
