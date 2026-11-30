# Bypass Belajar - /adby + Nama Custom

Ini bukan lagi "webhook belajar". Ini Bypass 1, Bypass 2, dan seterusnya, dengan nama custom kamu sendiri.

## 1. Yang kamu mau

Ketik di Discord:
```
/adby <url webhook> <nama custom>
```

Contoh:
```
/adby https://discord.com/api/webhooks/... krammzku
```

Hasilnya:
```
Bypass 1 - krammzku sudah dibuat
https://vercel-webhook-belajar.vercel.app/api/bypass?id=1
```

Tambah lagi:
```
/adby https://discord.com/api/webhooks/... tokoku
```
Hasilnya:
```
Bypass 2 - tokoku sudah dibuat
https://vercel-webhook-belajar.vercel.app/api/bypass?id=2
```

Dan seterusnya: Bypass 3, Bypass 4, ...

## 2. Jalannya

```
User ketik /adby di Discord
-> Discord kirim POST ke Vercel: /api/bot
-> /api/bot teruskan ke /api/bypass dengan action add
-> /api/bypass simpan: id 1, nama "Bypass 1 - krammzku", webhook kamu
-> Vercel balas ke Discord: "Bypass 1 - krammzku sudah dibuat"
```

Buat kirim lewat Bypass itu:
```
POST /api/bypass
{ "key": "belajar123", "action": "kirim", "id": 1, "pesan": "Halo dari Bypass 1" }
-> Vercel kirim ke webhook Bypass 1
-> Discord tampilkan pesan itu
```

Lihat semua Bypass:
```
GET /api/bypass?list=1
```

## 3. File yang Ben buat

- `api/bypass.js` - API Bypass 1, 2, 3, ...
  - `POST action: add` - tambah Bypass baru
  - `POST action: kirim` - kirim pesan lewat Bypass tertentu
  - `GET ?list=1` - lihat daftar Bypass
  - `GET ?id=1` - lihat satu Bypass
- `api/bot.js` - sudah Ben tambah perintah `/adby` di dalamnya
  - `/adby` punya 2 option: `webhook` dan `nama`
  - Bot tidak tampilkan URL webhook kamu di chat, cuma tampilkan nama Bypass-nya

## 4. Cara daftarkan /adby di Discord

Di Discord Developer Portal, daftarkan slash command baru:
- Nama: `adby`
- Deskripsi: `Tambah Bypass baru dengan nama custom`
- Option 1: `webhook` - String - Required - `URL webhook Discord kamu`
- Option 2: `nama` - String - Required - `Nama custom, contoh: krammzku`

Di `api/bot.js`, perintah `/adby` akan:
1. Ambil `webhook` dan `nama` dari option
2. Panggil logika yang sama seperti `/api/bypass` action add
3. Balas: `Bypass 1 - krammzku sudah dibuat`

## 5. Penting buat belajar ke depan

- Penyimpanan Bypass di `api/bypass.js` sekarang PERMANEN pakai Vercel KV (Upstash Redis).
  Bypass 1, 2, 3 tetap ada walau Vercel redeploy atau cold start.
  Kalau KV belum dipasang di Vercel, otomatis balik ke memori (sementara).
  Buat KV-nya di Vercel dashboard: project vercel-webhook-belajar → Storage → Create Database → KV,
  lalu hubungkan ke project ini, dan redeploy.
- Kirim data rapi (embed) lewat Bypass, bukan cuma teks:
```
POST https://vercel-webhook-belajar.vercel.app/api/bypass
Content-Type: application/json

{ "key": "belajar123", "action": "kirim", "id": 1,
  "data": { "Nama": "Krammz", "Uang": "$5000", "Tempat": "Grove Street" } }
```
Discord tampilkan embed rapi berisi Nama / Uang / Tempat. File `kiriminfo.lua`
ngirim data kayak gini dari game pakai perintah `/kiriminfo`.
- Hapus satu Bypass:
```
POST https://vercel-webhook-belajar.vercel.app/api/bypass
Content-Type: application/json

{ "key": "belajar123", "action": "hapus", "id": 1 }
```
- Jangan kirim URL webhook di chat Discord yang ramai.
  Pakai DM ke bot, atau isi lewat form Vercel saja.
- Nama Vercel untuk belajar ini bisa kamu ganti ke depan, misal `bypass-belajar`, tapi untuk sekarang tetap pakai `vercel-webhook-belajar` supaya tidak bingung, dan penamaannya ada di dalam Bypass-nya: Bypass 1, Bypass 2, dst.

## 6. Cara tes cepat

Tambah Bypass 1:
```
POST https://vercel-webhook-belajar.vercel.app/api/bypass
Content-Type: application/json

{ "key": "belajar123", "action": "add", "nama": "krammzku", "webhook": "https://discord.com/api/webhooks/..." }
```

Lihat daftar:
```
GET https://vercel-webhook-belajar.vercel.app/api/bypass?list=1
```

Kirim lewat Bypass 1:
```
POST https://vercel-webhook-belajar.vercel.app/api/bypass
Content-Type: application/json

{ "key": "belajar123", "action": "kirim", "id": 1, "pesan": "Halo dari Bypass 1" }
```
