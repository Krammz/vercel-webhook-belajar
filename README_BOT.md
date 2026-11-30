# Belajar Bot Discord AUTO lewat Vercel

Ini lanjutan dari webhook yang sudah kamu buat. Tujuannya biar kamu paham jalannya, bukan cuma hafal.

## 1. Webhook vs Bot - bedanya apa?

Webhook (yang sudah jadi):
```
Kamu / Lua / Vercel -> POST ke Discord Webhook URL -> pesan muncul di channel
```
- Cuma 1 arah, kirim saja
- Tidak bisa baca perintah user
- Tidak bisa balas kalau ada yang ketik sesuatu

Bot (yang mau kamu belajar sekarang):
```
User ketik /ping di Discord
-> Discord kirim POST ke Vercel kamu: /api/bot
-> Vercel cek: ini benar dari Discord? (verifikasi tanda tangan)
-> Vercel balas JSON: "Pong!"
-> Discord tampilkan balasan itu
```
- 2 arah, bisa baca perintah dan balas otomatis
- Jalan di Vercel, tanpa server 24 jam
- Cocok buat belajar, karena alurnya sama seperti webhook: terima POST, proses, balas / teruskan

## 2. Jalannya AUTO itu bagaimana?

Yang sudah kamu paham:
```
Form / Lua -> /api/jalur2 (cek dulu)
-> /api/jalur1 (teruskan ke Discord)
-> Discord
```

Yang bot tambah:
```
User ketik /ping
-> Discord -> /api/bot (Vercel)
-> Vercel balas langsung ke Discord
-> Discord tampilkan
```

Kalau bot mau kirim ke channel lain, bot bisa pakai webhook yang sama:
```
User ketik /kirim pesan: Halo
-> Discord -> /api/bot
-> /api/bot -> POST ke DISCORD_WEBHOOK_URL
-> Discord tampilkan pesan itu
```

Jadi intinya sama: semua AUTO itu cuma POST dan balas JSON, yang beda cuma siapa yang mulai duluan.

## 3. File yang Ben buat

- `api/bot.js` - endpoint bot di Vercel
  - `PING` dari Discord dibalas `PONG`
  - `/ping` dibalas `Pong!`
  - `/halo` dibalas `Halo ...!`
  - `/kirim` ambil pesan, teruskan ke webhook, lalu balas konfirmasi
  - Verifikasi tanda tangan Discord pakai `DISCORD_PUBLIC_KEY`

- `package.json` - tambah ini di dependencies:
```json
"discord-interactions": "^4.0.0"
```

## 4. Cara pasang, langkah demi langkah

1. Buka https://discord.com/developers/applications
2. New Application, beri nama, misal `Bot Belajar Krammz`
3. Di halaman aplikasi, copy:
   - Application ID
   - Public Key
4. Di Vercel project `vercel-webhook-belajar`:
   Settings -> Environment Variables, tambah:
   - `DISCORD_PUBLIC_KEY` = Public Key tadi
   - `DISCORD_WEBHOOK_URL` = sudah ada dari sebelumnya
   - `SHARED_KEY` = `belajar123`
   Redeploy.
5. Di Discord Developer Portal, General Information:
   Interactions Endpoint URL = `https://vercel-webhook-belajar.vercel.app/api/bot`
   Klik Save. Discord akan kirim PING, Vercel harus balas PONG.
6. Daftarkan slash command. Cara paling gampang untuk belajar:
   Di Discord Developer Portal, buka bagian slash command di aplikasi kamu, atau pakai API Discord untuk register `/ping`, `/halo`, `/kirim`.
   Untuk `/kirim`, tambah option `pesan` tipe String.
7. Invite bot ke server kamu:
   OAuth2 -> URL Generator -> centang `bot` dan `applications.commands`, pilih server, Authorize.
8. Di server, ketik `/ping`, `/halo`, `/kirim pesan: Halo dari bot`.

## 5. Cara tes tanpa Discord dulu

Pakai curl / Postman, seperti tes webhook kemarin:
```
POST https://vercel-webhook-belajar.vercel.app/api/bot
Content-Type: application/json

{ "type": 1 }
```
Harusnya dibalas `{"type":1}` (PONG).

```
POST https://vercel-webhook-belajar.vercel.app/api/bot
Content-Type: application/json

{ "type": 2, "data": { "name": "ping" }, "member": { "user": { "username": "Krammz" } } }
```
Harusnya dibalas pesan Pong.

## 6. Yang TIDAK boleh

- Jangan taruh Bot Token, Public Key, atau webhook URL di chat
- Jangan taruh di GitHub publik
- Taruh semua rahasia di Vercel Environment Variables saja
- Kalau token bocor, reset di Discord Developer Portal, buat yang baru

## 7. Kalau mau lanjut belajar ke depan

- Tambah perintah baru di `api/bot.js`, misal `/jam` balas jam sekarang
- Tambah auto: kalau ada yang ketik `halo` di channel, bot balas otomatis (ini butuh Gateway, tidak bisa cuma di Vercel - butuh server yang selalu hidup, atau pakai layanan lain)
- Untuk sekarang, fokus dulu ke slash command di Vercel, karena itu yang paling gampang dan gratis, dan alurnya sama dengan webhook yang sudah kamu kuasai.
