// api/murid.js
// Daftar murid - belajar, tersimpan permanen di Vercel KV (seperti Bypass).
//
// Tambah murid:
// POST https://vercel-webhook-belajar.vercel.app/api/murid
// Body: { "key": "belajar123", "action": "add", "nama": "Krammz", "kelas": "10A" }
// Jawaban: { "ok": true, "id": 1, "nama": "Murid 1 - Krammz", "kelas": "10A" }
//
// Lihat semua murid:
// GET https://vercel-webhook-belajar.vercel.app/api/murid?list=1

import { kv } from '@vercel/kv';

const KV_ON = Boolean(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN);

const mem = globalThis.__muridStore || (globalThis.__muridStore = new Map());
let memNext = globalThis.__muridNextId || (globalThis.__muridNextId = 1);

async function nextId() {
  if (KV_ON) {
    return await kv.incr('murid:counter');
  }
  const id = memNext++;
  globalThis.__muridNextId = memNext;
  return id;
}

async function saveEntry(entry) {
  if (KV_ON) {
    await kv.set(`murid:${entry.id}`, entry);
    await kv.sadd('murid:ids', entry.id);
  } else {
    mem.set(entry.id, entry);
  }
}

async function listEntries() {
  if (KV_ON) {
    const ids = (await kv.smembers('murid:ids')) || [];
    const out = [];
    for (const id of ids) {
      const e = await kv.get(`murid:${id}`);
      if (e) out.push(e);
    }
    return out.sort((a, b) => a.id - b.id);
  }
  return [...mem.values()].sort((a, b) => a.id - b.id);
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    if (req.query.list) {
      const list = await listEntries();
      return res.status(200).json({
        ok: true,
        jumlah: list.length,
        list: list.map((e) => ({ id: e.id, nama: e.nama, kelas: e.kelas || '-' })),
        penyimpanan: KV_ON ? 'kv' : 'memory'
      });
    }
    return res.status(200).json({ ok: true, pesan: 'API murid aktif. POST action add untuk tambah murid, GET ?list=1 untuk lihat daftar.' });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Hanya GET atau POST' });
  }

  const body = req.body || {};
  const key = String(body.key || '');
  const sharedKey = process.env.SHARED_KEY || '';
  if (sharedKey && key !== sharedKey) {
    return res.status(401).json({ ok: false, error: 'Key salah' });
  }

  const action = String(body.action || 'add');

  if (action === 'add') {
    const namaInput = String(body.nama || '').trim();
    const kelas = String(body.kelas || '').trim().slice(0, 50);
    if (!namaInput) {
      return res.status(400).json({ ok: false, error: 'nama murid wajib diisi' });
    }
    const id = await nextId();
    const nama = `Murid ${id} - ${namaInput.slice(0, 50)}`;
    const entry = { id, nama, namaMurid: namaInput.slice(0, 50), kelas, dibuat: new Date().toISOString() };
    await saveEntry(entry);
    return res.status(200).json({ ok: true, id, nama, kelas: kelas || '-', pesan: `${nama} sudah ditambahkan${kelas ? ` (kelas ${kelas})` : ''}.` });
  }

  if (action === 'list') {
    const list = await listEntries();
    return res.status(200).json({
      ok: true,
      jumlah: list.length,
      list: list.map((e) => ({ id: e.id, nama: e.nama, kelas: e.kelas || '-' })),
      penyimpanan: KV_ON ? 'kv' : 'memory'
    });
  }

  return res.status(400).json({ ok: false, error: 'action harus add atau list' });
}
