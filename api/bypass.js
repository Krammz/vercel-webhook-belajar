// api/bypass.js
// BYPASS BELAJAR - bukan "webhook belajar" lagi
// Konsep: kamu tambah webhook dengan nama custom, Ben beri nomor Bypass 1, Bypass 2, dst.
// Contoh yang kamu mau:
//   /adby <url webhook> <nama custom>
//   -> Bypass 1 - nama custom kamu
//   -> Bypass 2 - nama custom berikutnya
//   -> dst.
//
// Cara pakai lewat API (belajar):
// POST https://vercel-webhook-belajar.vercel.app/api/bypass
// Body: { "key": "belajar123", "action": "add", "nama": "krammzku", "webhook": "https://discord.com/api/webhooks/..." }
// Jawaban: { "ok": true, "id": 1, "nama": "Bypass 1 - krammzku", "url": "https://vercel-webhook-belajar.vercel.app/api/bypass?id=1" }
//
// GET https://vercel-webhook-belajar.vercel.app/api/bypass?list=1
// -> lihat semua Bypass yang sudah ditambah
//
// POST https://vercel-webhook-belajar.vercel.app/api/bypass
// Body: { "key": "belajar123", "action": "kirim", "id": 1, "pesan": "Halo dari Bypass 1" }
// -> Vercel kirim pesan itu lewat webhook Bypass 1 ke Discord
//
// PENTING BUAT BELAJAR:
// - Penyimpanan di bawah ini cuma di memori (Map). Kalau Vercel cold start / redeploy, datanya hilang.
//   Itu sengaja buat belajar dulu. Kalau mau permanen, pakai Vercel KV / Upstash Redis / database.
// - Jangan taruh webhook URL asli di GitHub publik atau di chat.
//   Di contoh ini, webhook disimpan di server saja, dan GET list tidak menampilkan URL lengkapnya.

const store = globalThis.__bypassStore || (globalThis.__bypassStore = new Map());
let nextId = globalThis.__bypassNextId || (globalThis.__bypassNextId = 1);

function safeNama(nama, id) {
  const clean = String(nama || '').trim().slice(0, 50) || `tanpa-nama`;
  return `Bypass ${id} - ${clean}`;
}

export default async function handler(req, res) {
  // LIST - GET ?list=1
  if (req.method === 'GET') {
    const id = req.query?.id ? Number(req.query.id) : null;
    if (req.query?.list) {
      const list = [...store.values()].map((e) => ({
        id: e.id,
        nama: e.nama,
        url: `https://vercel-webhook-belajar.vercel.app/api/bypass?id=${e.id}`
      }));
      return res.status(200).json({ ok: true, jumlah: list.length, list });
    }
    if (id && store.has(id)) {
      const e = store.get(id);
      return res.status(200).json({ ok: true, id: e.id, nama: e.nama, url: `https://vercel-webhook-belajar.vercel.app/api/bypass?id=${e.id}` });
    }
    return res.status(404).json({ ok: false, error: 'Bypass tidak ketemu, coba ?list=1' });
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

  const action = String(body.action || 'add');

  // ADD - tambah Bypass baru dengan nama custom
  if (action === 'add') {
    const namaInput = String(body.nama || '').trim();
    const webhook = String(body.webhook || '').trim();
    if (!webhook.startsWith('https://discord.com/api/webhooks/')) {
      return res.status(400).json({ ok: false, error: 'webhook harus URL Discord webhook yang valid' });
    }
    const id = nextId++;
    globalThis.__bypassNextId = nextId;
    const nama = safeNama(namaInput, id);
    store.set(id, { id, nama, webhook, dibuat: new Date().toISOString() });
    return res.status(200).json({
      ok: true,
      id,
      nama,
      url: `https://vercel-webhook-belajar.vercel.app/api/bypass?id=${id}`,
      pesan: `${nama} sudah dibuat. Pakai /adby di Discord atau POST kirim dengan id ${id}.`
    });
  }

  // KIRIM - kirim pesan lewat Bypass tertentu
  if (action === 'kirim') {
    const id = Number(body.id);
    const pesan = String(body.pesan || 'Halo dari Bypass').slice(0, 500);
    if (!store.has(id)) {
      return res.status(404).json({ ok: false, error: `Bypass ${id} tidak ketemu` });
    }
    const entry = store.get(id);
    const discordRes = await fetch(entry.webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: pesan })
    });
    if (!discordRes.ok) {
      return res.status(502).json({ ok: false, error: 'Gagal kirim ke Discord lewat Bypass ini' });
    }
    return res.status(200).json({ ok: true, id, nama: entry.nama, pesan: `${entry.nama} berhasil kirim ke Discord` });
  }

  return res.status(400).json({ ok: false, error: 'action harus add atau kirim' });
}
