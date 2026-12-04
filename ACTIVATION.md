# ACTIVATION.md — /bypasswb

Command `/bypasswb` di krammzbot membuat **lapis (layer)** baru buat satu
webhook Discord di platform pilihan, otomatis lewat API platform itu.
Kirim POST JSON ke URL lapis, nanti diteruskan ke webhook Discord kamu.

```
/bypasswb webhook: https://discord.com/api/webhooks/... platform: cloudflare nama: wb-ku
```

Aturan main:

- **Khusus owner server** (dicek lewat `guild.owner_id`, seperti `/getwb`).
  Bukan owner -> ditolak. Di DM -> ditolak.
- **Semua balasan ephemeral** (flags 64). URL webhook **tidak pernah**
  muncul di balasan, log, atau file mana pun.
- URL webhook cuma dikirim ke API platform sebagai **secret/env binding**,
  tidak pernah ditulis di kode yang di-commit ke repo GitHub publik.
- Kalau env var token platform belum diisi, bot balas nama env var yang
  kurang (bukan nilainya).

## Batas waktu (penting)

- Discord minta balasan pertama dalam **3 detik** -> handler balas
  DEFERRED (type 5) dulu, baru deploy, lalu edit balasan lewat
  interaction webhook.
- Vercel Hobby mematikan function setelah **~10 detik** -> deploy
  dibatasi **8 detik** (`DEPLOY_DEADLINE_MS`). Kalau lewat, bot balas
  pesan timeout yang jelas.
- Yang muat di 8 detik: **Cloudflare** (1-2 detik), **Supabase**
  (2 panggilan cepat), **Netlify** (4-5 panggilan + poll singkat).
- **Deno**: build revision jalan async — kalau belum selesai saat
  budget habis, bot bilang build masih berjalan; revision lanjut di
  Deno sendiri, URL-nya bisa dilihat di dashboard Deno Deploy.
- **Firebase**: build gen 2 butuh **1-3 menit**, jadi hampir pasti belum
  selesai — bot mengembalikan URL prediksi + warning "build masih
  berjalan". URL baru aktif setelah build selesai.

## Per platform — akun/token yang dibutuhkan

Isi env var di Vercel (lib-auto -> Settings -> Environment Variables),
lalu **redeploy** (env var baru cuma kebaca setelah deploy ulang).
Jangan pernah tulis nilai token di chat, file, atau commit.

### Cloudflare Workers — PALING GAMPANG, paling cepat

- Akun: https://dash.cloudflare.com/sign-up (gratis, tanpa kartu).
- Token: Dashboard -> My Profile -> API Tokens -> Create Token ->
  pakai template **"Edit Cloudflare Workers"** (atau custom dengan
  izin Workers Scripts:Edit + Account Settings:Read). Salin token-nya.
- Account ID: Dashboard -> pilih akun di sidebar kiri, ID ada di
  halaman Overview (kanan bawah) atau di URL dashboard.
- Env var Vercel:
  - `CF_API_TOKEN`
  - `CF_ACCOUNT_ID`
- URL lapis: `https://<nama>.<subdomain>.workers.dev`
  (subdomain workers.dev harus sudah dipilih sekali di dashboard
  Cloudflare: Workers & Pages -> Change/Choose subdomain).
- Webhook disimpan sebagai secret binding `DISCORD_WEBHOOK_URL` di
  worker — tidak ada di kode.

### Netlify Functions

- Akun: https://app.netlify.com/signup (gratis, bisa login GitHub).
- Token: User settings (klik avatar) -> Applications ->
  Personal access tokens -> New access token (scope penuh).
- Env var Vercel:
  - `NETLIFY_TOKEN`
- URL lapis: `https://<nama-site>.netlify.app/.netlify/functions/forward`
- Webhook disimpan sebagai env var site-level dengan `is_secret: true`
  (tanpa `scopes` — granular scope cuma Pro+, di Free harus
  dihilangkan). Env var dibuat SEBELUM deploy, karena deploy memakai
  nilai env yang ada saat deploy dibuat.
- Deploy memakai file-digest flow resmi (bukan upload ZIP — ZIP tidak
  bisa membawa function): buat deploy dengan manifest hash, lalu
  upload index.html + zip function lewat endpoint upload terpisah.
- Nama site harus unik — kalau sudah dipakai orang lain, bot minta nama
  lain (atau pakai site lama dengan nama yang sama kalau itu memang
  site kamu).

### Deno Deploy

- Akun: https://dash.deno.com (login GitHub, gratis).
- Token: **Deno Deploy API v2**, prefix `ddo_...` — Dashboard ->
  pilih organization -> Access Tokens -> New Token (org token).
  Token lama (v1) sudah tidak berlaku: API v1 mati 2026-07-20.
- Env var Vercel:
  - `DENO_DEPLOY_TOKEN`
- URL lapis: `https://<app-slug>.<org-slug>.deno.net` (diambil dari
  hostname timeline revision yang berhasil, bukan ditebak).
- **PERINGATAN: Deno Deploy akan TUTUP April 2027** (diumumkan
  2026-10-09, Deno gabung Cloudflare). Lapis Deno yang dibuat sekarang
  umurnya cuma ~4 bulan — untuk jangka panjang pakai Cloudflare atau
  Netlify sebagai gantinya.
- Slug app: 3-32 karakter, huruf kecil/angka/strip. Nama yang lebih
  panjang dipotong otomatis.
- Webhook disimpan sebagai env var app dengan `secret: true`.

### Supabase Edge Functions

- Akun: https://supabase.com/dashboard/sign-up (gratis).
- Project: buat project baru (gratis, 2 project). Project ref ada di
  Project Settings -> General -> Reference ID.
- Token: Dashboard (ikon akun, kiri bawah) -> Access Tokens ->
  Generate new token.
- Env var Vercel:
  - `SUPABASE_ACCESS_TOKEN`
  - `SUPABASE_PROJECT_REF`
- URL lapis: `https://<ref>.supabase.co/functions/v1/<nama>`
- Function dibuat dengan `verify_jwt: false` (bisa dipanggil tanpa
  token Supabase — yang manggil cuma yang pegang URL lapis).
  Catatan: `verify_jwt` di metadata deploy belum tentu diterima API
  resmi, jadi modul memverifikasi lewat GET setelah deploy dan PATCH
  kalau masih true. Kalau PATCH gagal, bot balas warning (penelepon
  harus kirim anon key).
- Webhook disimpan sebagai secret project-wide `DISCORD_WEBHOOK_URL`.

### Firebase Cloud Functions — PALING RIBET

- Akun: https://console.firebase.google.com (login Google).
- **WAJIB billing aktif** di project GCP-nya (Cloud Functions gen 2
  tidak jalan tanpa billing). Perlu kartu pembayaran.
- API yang harus di-enable di project: Cloud Functions API, Cloud
  Build API, Artifact Registry API.
- Token: `FIREBASE_TOKEN` harus **OAuth2 access token GCP** (Bearer),
  BUKAN Firebase CI token dari `firebase login:ci` (itu refresh token,
  tidak bisa langsung dipakai). Cara dapat: buat service account dengan
  role Cloud Functions Admin lalu tukar jadi access token, atau
  `gcloud auth print-access-token` (umur pendek, cuma buat tes).
- Env var Vercel:
  - `FIREBASE_TOKEN`
  - `FIREBASE_PROJECT_ID`
  - `FIREBASE_LOCATION` (opsional, default `us-central1`)
- URL lapis: `https://<region>-<project>.cloudfunctions.net/<nama>`
- Build 1-3 menit — baca bagian "Batas waktu" di atas.
- Akses publik diatur otomatis oleh modul (Cloud Run `setIamPolicy`
  `roles/run.invoker` ke `allUsers`) begitu build selesai. Kalau
  langkah itu gagal, bot balas warning — aktifkan "Allow
  unauthenticated invocations" manual di Google Cloud Console.
- Runtime yang dipakai `nodejs22` (nodejs20 sudah decommissioned
  sejak 2026-10-30).

### Replit — TIDAK BISA

Replit **tidak punya API publik resmi** untuk membuat Repl atau deploy
dari luar. Yang ada cuma Replit MCP (untuk agent) dan Enterprise Admin
API (read-mostly, Enterprise saja). Pilihan `replit` tetap ada di
command supaya daftarnya lengkap, tapi deploy selalu ditolak dengan
penjelasan ini. **Tidak ada token yang bisa mengaktifkan Replit.**
Selain itu Repl gratis tidur setelah tidak dipakai.

### Glitch — TIDAK BISA (sudah tutup)

Glitch **menutup hosting** 2025-07-08; `*.glitch.me` mengembalikan
410 Gone. Tidak pernah ada API publik resmi Glitch. Pilihan `glitch`
tetap ada di command supaya daftarnya lengkap, tapi deploy selalu
ditolak. **Tidak ada token yang bisa mengaktifkan Glitch.**

## Registrasi command /bypasswb di krammzbot

Command ini belum terdaftar — 7 command lama tidak disentuh.
Daftarkan `/bypasswb` dengan salah satu cara ini (butuh
DISCORD_BOT_TOKEN krammzbot — token itu ada di Vercel env, bukan di
repo ini):

### Cara 1 — script (disarankan)

```bash
DISCORD_BOT_TOKEN=<token bot krammzbot> \
DISCORD_APPLICATION_ID=1518200361880391702 \
node scripts/register-bypasswb.js
```

Script ini POST **satu command** ke
`https://discord.com/api/v10/applications/{APPLICATION_ID}/commands`
(bukan PUT bulk), jadi 7 command yang sudah ada tidak ikut tertimpa.
Payload command ada di `scripts/register-bypasswb.js`:
opsi `webhook` (string, wajib), `platform` (string, wajib, 7 pilihan),
`nama` (string, opsional).

### Cara 2 — Developer Portal (manual)

1. https://discord.com/developers/applications -> pilih krammzbot
   (1518200361880391702).
2. Kiri: **Slash Commands** (atau Installation -> Guild Install ->
   Commands).
3. **New Command** -> Name: `bypasswb`, Description: isi bebas,
   misal "Buat lapis webhook Discord di platform pilihan".
4. Tambah opsi:
   - `webhook` — Type: String, Required: ON, Description: "URL webhook Discord".
   - `platform` — Type: String, Required: ON, Choices:
     `cloudflare`, `netlify`, `deno`, `supabase`, `firebase`,
     `replit`, `glitch`.
   - `nama` — Type: String, Required: OFF, Description: "Nama lapis (boleh kosong, nanti acak wb-xxxx)".
5. **Save**. Command muncul di server setelah beberapa menit
   (kadang perlu 1 jam untuk sinkronisasi global).

Setelah terdaftar, tes di #krammzlua (atau channel lain di Drakweblua)
dengan platform yang token-nya sudah diisi, misal:
`/bypasswb webhook: <url webhook> platform: cloudflare`

## File yang dibuat/diubah

- `api/bot.js` — ditambah routing `/bypasswb` (7 command lama tidak diubah).
- `api/bypasswb.js` — handler: deferred reply, cek owner, validasi
  webhook, cek env var, deploy dengan batas 8 detik, edit balasan.
- `api/platforms/cloudflare.js` — deploy Workers (PUT script + secret
  binding + enable workers.dev).
- `api/platforms/netlify.js` — deploy Netlify (buat site + set secret
  + file-digest deploy + poll ready).
- `api/platforms/deno.js` — deploy Deno v2 (buat app + deploy revision
  + poll + URL dari timeline).
- `api/platforms/supabase.js` — deploy Supabase (set secret + deploy
  multipart, verify_jwt false, verifikasi + PATCH fallback).
- `api/platforms/firebase.js` — deploy Firebase gen 2 (generateUploadUrl
  + upload zip + create/update + poll operasi + Cloud Run setIamPolicy).
- `api/platforms/replit.js` — stub "tidak bisa" (tidak ada API publik).
- `api/platforms/glitch.js` — stub "tidak bisa" (hosting sudah tutup).
- `api/platforms/_zip.js` — helper ZIP tanpa dependensi (dipakai
  Netlify + Firebase).
- `scripts/register-bypasswb.js` — script registrasi command.
- `test/bypasswb.test.js` — harness lokal (mock fetch, tanpa token
  asli, webhook placeholder saja).

## Tes lokal

Dari copy repo (jangan di folder repo asli, supaya `node_modules`
tidak ikut ke-commit):

```bash
npm install --no-save discord-interactions@^4.0.0
node --test test/bypasswb.test.js
```

Hasil terakhir: **32/32 tes lolos** (2026-12-04, setelah koreksi riset:
Netlify file-digest, Firebase nodejs22 + setIamPolicy, Supabase
verifikasi verify_jwt, Deno production: true).
