// scripts/register-bypasswb.js
// Daftarkan SATU command baru /bypasswb ke aplikasi bot krammzbot
// lewat Discord REST API. TIDAK mengubah 7 command yang sudah ada,
// karena pakai POST create (bukan PUT bulk overwrite yang menimpa semua).
//
// Cara pakai (JANGAN tulis token di file ini — isi lewat env):
//   DISCORD_BOT_TOKEN=<token bot krammzbot> \
//   DISCORD_APPLICATION_ID=1518200361880391702 \
//   node scripts/register-bypasswb.js
// Token bot ada di Vercel Environment Variables (DISCORD_BOT_TOKEN).
// Kalau sukses, Discord balas JSON command yang baru dibuat (termasuk id-nya).
// Alternatif tanpa script: buat manual di Discord Developer Portal ->
// Applications -> krammzbot -> Commands, dengan option yang sama seperti
// di bawah (webhook, platform, nama).

const APPLICATION_ID = process.env.DISCORD_APPLICATION_ID || '';
const BOT_TOKEN = process.env.DISCORD_BOT_TOKEN || '';

const COMMAND = {
  name: 'bypasswb',
  description: 'Buat lapis baru buat webhook Discord di platform pilihan (khusus owner server)',
  options: [
    {
      name: 'webhook',
      description: 'URL webhook Discord (https://discord.com/api/webhooks/...)',
      type: 3,
      required: true
    },
    {
      name: 'platform',
      description: 'Platform lapisnya',
      type: 3,
      required: true,
      choices: [
        { name: 'Cloudflare Workers', value: 'cloudflare' },
        { name: 'Netlify Functions', value: 'netlify' },
        { name: 'Deno Deploy', value: 'deno' },
        { name: 'Supabase Edge Functions', value: 'supabase' },
        { name: 'Firebase Cloud Functions', value: 'firebase' },
        { name: 'Replit', value: 'replit' },
        { name: 'Glitch', value: 'glitch' }
      ]
    },
    {
      name: 'nama',
      description: 'Nama lapis (boleh kosong, nanti dibuat otomatis wb-xxxx)',
      type: 3,
      required: false
    }
  ]
};

if (!APPLICATION_ID || !BOT_TOKEN) {
  console.error('Isi dulu DISCORD_APPLICATION_ID dan DISCORD_BOT_TOKEN lewat environment variables.');
  process.exit(1);
}

const res = await fetch(`https://discord.com/api/v10/applications/${APPLICATION_ID}/commands`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bot ${BOT_TOKEN}` },
  body: JSON.stringify(COMMAND)
});
const body = await res.json();
if (!res.ok) {
  console.error(`Gagal daftar command (Discord balas ${res.status}):`, JSON.stringify(body));
  process.exit(1);
}
console.log('Command /bypasswb terdaftar:', JSON.stringify({ id: body.id, name: body.name }));
