# Vercel Webhook Belajar — Jalur 2 dulu baru Jalur 1

Starter belajar untuk memahami Vercel + Discord Webhook dengan aman.

## Yang dipelajari di sini
- Vercel itu hosting gratis untuk website + API (Serverless Functions)
- Lua / game tidak lagi kirim langsung ke Discord, tapi kirim ke Vercel dulu
- Vercel yang menyimpan URL webhook Discord di Environment Variable, jadi URL itu tidak ada di file Lua
- Logika 2 jalur ada di server: Jalur 2 dicek dulu, kalau OK baru Jalur 1 diteruskan ke Discord

## Isi folder
- `api/ifbqigtgrx.js` — API utama. Terima `step: jalur2` atau `step: jalur1`
- `api/health.js` — Cek cepat kalau API hidup: buka `/api/health` di browser
- `vercel.json` — Setting Vercel
- `package.json` — Info project Node.js
- `webhook_belajar_vercel.lua` — Contoh Lua (MoonLoader) yang ngobrol ke Vercel, bukan ke Discord langsung

## Cara deploy (5 menit)
1. Buat akun di vercel.com, hubungkan ke GitHub
2. Buat repo baru di GitHub, upload semua file di folder ini
3. Di Vercel: Add New -> Project -> pilih repo itu -> Deploy
4. Setelah deploy, buka Settings -> Environment Variables, tambah:
   - `DISCORD_WEBHOOK_URL` = URL webhook dari server Discord kamu sendiri
     Cara buat: Server Discord kamu -> Edit Channel -> Integrations -> Webhooks -> New Webhook -> Copy Webhook URL
   - `SHARED_KEY` = kata sandi rahasia buatanmu, contoh: `belajar123`
     Ini dipakai Lua untuk membuktikan request itu dari kamu, bukan dari orang lain.
5. Redeploy (Vercel -> Deployments -> Redeploy) supaya Environment Variable kebaca

## Cara tes
Buka di browser:
`https://nama-project-kamu.vercel.app/api/health`
Harusnya muncul `{"ok":true}`.

Tes Jalur 2 dengan curl / Postman:
```
POST https://nama-project-kamu.vercel.app/api/ifbqigtgrx
Content-Type: application/json

{ "step": "jalur2", "key": "belajar123" }
```
Jawaban:
```
{ "ok": true, "bukaJalur1": true, "pesan": "Jalur 2 berhasil dibuka..." }
```

Tes Jalur 1:
```
POST https://nama-project-kamu.vercel.app/api/ifbqigtgrx
Content-Type: application/json

{ "step": "jalur1", "key": "belajar123", "pesan": "Halo dari Jalur 1" }
```
Kalau berhasil, pesan muncul di channel Discord kamu.

## Cara pakai dari Lua
1. Buka `webhook_belajar_vercel.lua`
2. Ganti `VERCEL_URL` dengan URL Vercel kamu
3. Ganti `SHARED_KEY` dengan yang sama seperti di Vercel
4. Taruh file di folder MoonLoader, masuk game, ketik `/tesvercel`
5. Alurnya: Lua kirim Jalur 2 ke Vercel -> Vercel jawab OK -> Lua kirim Jalur 1 -> Vercel teruskan ke Discord

## Yang TIDAK ada di starter ini (sengaja)
- Tidak ada ambil password / input dialog
- Tidak ada ambil chat / command orang lain
- Tidak ada kirim uang, lokasi, IP, atau data pribadi
- Hanya kirim teks tes yang kamu tulis sendiri

## Penting
- Jangan pernah share `DISCORD_WEBHOOK_URL` dan `SHARED_KEY` ke orang lain
- Jangan taruh URL webhook asli di file Lua atau di GitHub publik
- Kalau URL webhook bocor, hapus webhook itu di Discord dan buat yang baru
