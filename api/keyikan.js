// api/keyikan.js
// KEY SCRIPT KIKAN — server key buat script Lua /kikan (Krammz).
// Key dibuat lewat bot Telegram krammzkeybor (.keyikan <hari>), disimpan
// permanen di Vercel KV (Upstash Redis), pola yang sama seperti
// api/teks.js (teks:{id}) dan api/bypass.js (bypass:{id}).
//
// BUAT KEY (khusus bot, ditandatangani kunci privat bot):
// POST https://lib-auto.vercel.app/api/keyikan
// Body: { "action": "create", "hari": 7, "ts": 1735689600, "sig": "<base64>" }
// -> { "ok": true, "key": "KIKAN-7F3K9Q", "hari": 7, "exp": 1735689600000 }
//
// CABUT KEY (khusus bot, ditandatangani kunci privat bot):
// Body: { "action": "revoke", "key": "KIKAN-7F3K9Q", "ts": ..., "sig": "..." }
// -> { "ok": true, "dicabut": true }
//
// CEK KEY (dipakai script Lua, publik):
// GET https://lib-auto.vercel.app/api/keyikan?key=KIKAN-7F3K9Q&nama=Krammz
// -> { "ok": true, "sisa_hari": 6, "exp": 1735689600000 }
// Key pertama kali dipakai langsung terkunci ke nama itu; nama lain
// yang pakai key yang sama ditolak.
//
// POST hanya diterima kalau tanda tangan RSA-nya cocok dengan kunci
// publik di bawah ini. Kunci privatnya cuma ada di mesin bot Telegram,
// jadi cuma bot Krammz yang bisa buat/cabut key. Kunci publik ini aman
// ditaruh di kode (memang buat disebar).

import { kv } from '@vercel/kv';
import { randomInt, verify } from 'node:crypto';

const KV_ON = Boolean(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN);

const mem = globalThis.__keyikanStore || (globalThis.__keyikanStore = new Map());

const HARI_MS = 24 * 60 * 60 * 1000;

const KUNCI_PUBLIK = `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAt4faycrcnWUu7mTw3J7R
k6dw+ScPTVRXc5bsVqKBxQPgvRvXX6K12RuuZzk2TwNFtQXeOKvQEX7awPU02pBf
8xVmixzDAB07Q5aNdnd21gWfoMdm0bzUzIkmrJPHkguIzGX2lF8GEl+Ugp0/T4l6
9oDfkTPjZ/ZDKKF1oxfc/1pP4Lea8jz3n9df2+WrFtToetcy4YA2yKzsACLb0pkA
GeDxvFLO0pfPg+sR2hekBa1jJaDTeAg48R+Uz6y/Qk3zpeXiX3Px2HaYXM8b6eVC
wUhBqthW+YhDzYMWhqgRt8lyDR4MjMTKI5esEAoh+mcM6EmuCK27v/Ht8nkDMxHr
YwIDAQAB
-----END PUBLIC KEY-----`;

// Cek tanda tangan bot: payload "create:<hari>:<ts>" atau
// "revoke:<key>:<ts>", ts = detik epoch, berlaku 5 menit.
function tandaTanganValid(payload, sigBase64) {
  try {
    return verify('sha256', Buffer.from(payload), KUNCI_PUBLIK,
                  Buffer.from(String(sigBase64 || ''), 'base64'));
  } catch {
    return false;
  }
}
// Huruf/angka yang tidak membingungkan (tanpa 0/O, 1/I/L).
const ABJAD = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function storeKey(key) {
  return `keyikan:${key}`;
}

async function saveKey(key, data) {
  if (KV_ON) {
    await kv.set(storeKey(key), JSON.stringify(data));
    return;
  }
  mem.set(key, data);
}

async function getKey(key) {
  if (KV_ON) {
    const raw = await kv.get(storeKey(key));
    if (!raw) return null;
    if (typeof raw === 'string') {
      try { return JSON.parse(raw); } catch { return null; }
    }
    return raw;
  }
  return mem.get(key) || null;
}

async function deleteKey(key) {
  if (KV_ON) {
    await kv.del(storeKey(key));
    return;
  }
  mem.delete(key);
}

function buatKeyAcak() {
  let kode = '';
  for (let i = 0; i < 6; i++) kode += ABJAD[randomInt(ABJAD.length)];
  return `KIKAN-${kode}`;
}

export default async function handler(req, res) {
  // CEK KEY - GET ?key=...&nama=... (publik, dipakai script Lua)
  if (req.method === 'GET') {
    const key = String(req.query?.key || '').trim().toUpperCase();
    const nama = String(req.query?.nama || '').trim().slice(0, 32);
    if (!key) {
      return res.status(400).json({ ok: false, error: 'key wajib diisi, contoh: /api/keyikan?key=KIKAN-XXXXXX&nama=Krammz' });
    }
    const data = await getKey(key);
    if (!data) {
      return res.status(404).json({ ok: false, error: 'Key tidak ditemukan' });
    }
    if (Date.now() > data.exp) {
      return res.status(200).json({ ok: false, error: 'Key sudah habis masa aktifnya', exp: data.exp });
    }
    if (nama) {
      if (!data.nama) {
        // Pemakaian pertama: kunci key ke nama ini.
        data.nama = nama;
        await saveKey(key, data);
      } else if (data.nama.toLowerCase() !== nama.toLowerCase()) {
        return res.status(200).json({ ok: false, error: 'Key ini sudah dipakai nama lain' });
      }
    }
    const sisaHari = Math.ceil((data.exp - Date.now()) / HARI_MS);
    return res.status(200).json({ ok: true, sisa_hari: sisaHari, exp: data.exp });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Hanya GET dan POST' });
  }

  const body = req.body || {};
  const action = String(body.action || '');
  const ts = Number(body.ts);
  if (!Number.isInteger(ts) || Math.abs(Date.now() / 1000 - ts) > 300) {
    return res.status(401).json({ ok: false, error: 'Tanda tangan kedaluwarsa' });
  }
  const payload = action === 'create'
    ? `create:${Number(body.hari)}:${ts}`
    : `revoke:${String(body.key || '').trim().toUpperCase()}:${ts}`;
  if (!tandaTanganValid(payload, body.sig)) {
    return res.status(401).json({ ok: false, error: 'Tanda tangan salah' });
  }

  // CREATE - buat key baru, masa aktif dalam hari
  if (action === 'create') {
    const hari = Number(body.hari);
    if (!Number.isInteger(hari) || hari < 1 || hari > 365) {
      return res.status(400).json({ ok: false, error: 'hari harus angka 1 sampai 365' });
    }
    let key = buatKeyAcak();
    for (let coba = 0; coba < 5 && (await getKey(key)); coba++) {
      key = buatKeyAcak();
    }
    const exp = Date.now() + hari * HARI_MS;
    await saveKey(key, { exp, hari, nama: null, dibuat: Date.now() });
    return res.status(200).json({ ok: true, key, hari, exp });
  }

  // REVOKE - cabut key
  if (action === 'revoke') {
    const key = String(body.key || '').trim().toUpperCase();
    if (!key) {
      return res.status(400).json({ ok: false, error: 'key wajib diisi' });
    }
    const ada = Boolean(await getKey(key));
    await deleteKey(key);
    return res.status(200).json({ ok: true, dicabut: ada });
  }

  return res.status(400).json({ ok: false, error: 'action harus create atau revoke' });
}
