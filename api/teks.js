// api/teks.js
// TEKS BEBAS di Vercel — simpan satu teks per id, permanen pakai Vercel KV
// (Upstash Redis), pola yang sama seperti api/bypass.js (bypass:{id}).
// Dipakai command Discord /setteks (khusus owner) yang menyimpan teks
// ke id 9. Tidak ada hubungannya dengan Bypass 1-6, tidak ada pesan
// yang dikirim ke Discord dari endpoint ini.
//
// POST https://lib-auto.vercel.app/api/teks
// Body: { "key": "belajar123", "action": "set", "id": 9, "teks": "Halo dunia" }
// Jawaban: { "ok": true, "id": 9, "panjang": 10 }
//
// GET https://lib-auto.vercel.app/api/teks?id=9
// -> { "ok": true, "id": 9, "teks": "Halo dunia", "ada": true }
// Kalau id itu belum pernah diset:
// -> { "ok": false, "error": "Teks id 9 belum diset" }
//
// PERHATIAN: GET di sini publik (tanpa key), sama seperti
// GET /api/bypass?list=1 — siapa pun yang tahu URL-nya bisa MEMBACA
// teks id 9. Jangan simpan rahasia (token, password, webhook) di sini.
// POST tetap butuh key yang sama dengan SHARED_KEY.

import { kv } from '@vercel/kv';

// Kalau KV belum dipasang (belum ada KV_REST_API_URL / KV_REST_API_TOKEN),
// pakai memori dulu supaya API tetap jalan buat belajar.
const KV_ON = Boolean(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN);

const mem = globalThis.__teksStore || (globalThis.__teksStore = new Map());

const TEKS_MAX = 10000;

function teksKey(id) {
  return `teks:${id}`;
}

async function saveTeks(id, teks) {
  if (KV_ON) {
    await kv.set(teksKey(id), teks);
    return;
  }
  mem.set(id, teks);
}

async function getTeks(id) {
  if (KV_ON) {
    const t = await kv.get(teksKey(id));
    return typeof t === 'string' ? t : null;
  }
  const t = mem.get(id);
  return typeof t === 'string' ? t : null;
}

export default async function handler(req, res) {
  // BACA - GET ?id=9 (publik, tanpa key)
  if (req.method === 'GET') {
    const id = req.query?.id ? Number(req.query.id) : NaN;
    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({ ok: false, error: 'id harus angka 1 atau lebih, contoh: /api/teks?id=9' });
    }
    const teks = await getTeks(id);
    if (teks === null) {
      return res.status(404).json({ ok: false, error: `Teks id ${id} belum diset` });
    }
    return res.status(200).json({ ok: true, id, teks, ada: true });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Hanya GET dan POST' });
  }

  const body = req.body || {};
  const key = String(body.key || '');
  const sharedKey = process.env.SHARED_KEY || '';
  if (sharedKey && key !== sharedKey) {
    return res.status(401).json({ ok: false, error: 'Key salah' });
  }

  const action = String(body.action || 'set');

  // SET - simpan / timpa teks untuk satu id
  if (action === 'set') {
    const id = Number(body.id);
    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({ ok: false, error: 'id harus angka 1 atau lebih' });
    }
    const teks = String(body.teks ?? '').trim();
    if (!teks) {
      return res.status(400).json({ ok: false, error: 'teks wajib diisi' });
    }
    const simpan = teks.slice(0, TEKS_MAX);
    await saveTeks(id, simpan);
    return res.status(200).json({ ok: true, id, panjang: simpan.length });
  }

  return res.status(400).json({ ok: false, error: 'action harus set' });
}
