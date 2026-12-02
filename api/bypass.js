// api/bypass.js
// BYPASS BELAJAR - sekarang penyimpanan PERMANEN pakai Vercel KV (Upstash Redis).
// Bypass 1, 2, 3 tidak hilang lagi walau Vercel cold start / redeploy.
// Kalau KV belum dipasang di Vercel, otomatis pakai memori (sementara) supaya tetap jalan buat belajar.
//
// Cara pakai lewat API (belajar):
// POST https://lib-auto.vercel.app/api/bypass
// Body: { "key": "belajar123", "action": "add", "nama": "krammzku", "webhook": "https://discord.com/api/webhooks/..." }
// Jawaban: { "ok": true, "id": 1, "nama": "Bypass 1 - krammzku", "url": "https://lib-auto.vercel.app/api/bypass?id=1" }
//
// GET https://lib-auto.vercel.app/api/bypass?list=1
// -> lihat semua Bypass yang sudah ditambah
//
// Kirim TEKS lewat Bypass 1:
// POST https://lib-auto.vercel.app/api/bypass
// Body: { "key": "belajar123", "action": "kirim", "id": 1, "pesan": "Halo dari Bypass 1" }
//
// Kirim DATA RAPI (embed) lewat Bypass 1 - ini yang dipakai Lua:
// POST https://lib-auto.vercel.app/api/bypass
// Body: { "key": "belajar123", "action": "kirim", "id": 1,
//         "data": { "Nama": "Krammz", "Uang": "$5000", "Tempat": "Grove Street" } }
// -> Discord tampilkan embed rapi berisi Nama / Uang / Tempat, bukan teks acak.
//
// FOTO SKIN: kalau "data" berisi "Skin" dengan ID model (0-312),
// foto skin itu tampil sebagai gambar BESAR di bawah embed
// (dari cermin SA-MP Wiki sampwiki.blast.hk — wiki aslinya sedang
// mati DNS). URL-nya dihitung dari MD5 nama file Skin_<ID>.png,
// jadi tidak perlu tabel lookup. Kalau "data" juga berisi "Darah"
// dan "Armour", keduanya tampil sebagai footer tepat di bawah foto,
// bukan sebagai field.
//
// Hapus Bypass 1:
// POST https://lib-auto.vercel.app/api/bypass
// Body: { "key": "belajar123", "action": "hapus", "id": 1 }
//
// PENTING BUAT BELAJAR:
// - Jangan taruh webhook URL asli di GitHub publik atau di chat.
//   Di contoh ini, webhook disimpan di server saja, dan GET list tidak menampilkan URL lengkapnya.

import { kv } from '@vercel/kv';
import crypto from 'node:crypto';

// Kalau KV belum dipasang (belum ada KV_REST_API_URL / KV_REST_API_TOKEN),
// pakai memori dulu supaya API tetap jalan buat belajar.
const KV_ON = Boolean(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN);

const mem = globalThis.__bypassStore || (globalThis.__bypassStore = new Map());
let memNext = globalThis.__bypassNextId || (globalThis.__bypassNextId = 1);

function safeNama(nama, id) {
  const clean = String(nama || '').trim().slice(0, 50) || `tanpa-nama`;
  return `Bypass ${id} - ${clean}`;
}

function bypassUrl(id) {
  return `https://lib-auto.vercel.app/api/bypass?id=${id}`;
}

// Foto skin dari cermin SA-MP Wiki (sampwiki.blast.hk) — wiki aslinya
// (wiki.sa-mp.com) sedang tidak bisa dijangkau (DNS mati).
// URL file langsung di cermin itu mengikuti pola MediaWiki:
// /wroot/images2/<huruf-1-md5>/<2-huruf-md5>/Skin_<ID>.png
// Terverifikasi: Skin_0.png -> md5 cc2f... -> /c/cc/Skin_0.png,
// Skin_217.png -> md5 c4d9... -> /c/c4/Skin_217.png.
// Kalau ID skin tidak valid (bukan 0-312), kembalikan null (tanpa foto).
//
// Gambar aslinya kecil (55x100), dan Discord tidak mau membesarkan
// gambar kecil di embed — jadi URL-nya dilewatkan images.weserv.nl
// supaya disajikan dengan lebar 400 px, baru tampil besar di Discord.
function skinImageUrl(skinId) {
  const id = Number.parseInt(skinId, 10);
  if (!Number.isInteger(id) || id < 0 || id > 312) return null;
  const name = `Skin_${id}.png`;
  const hash = crypto.createHash('md5').update(name).digest('hex');
  const direct = `sampwiki.blast.hk/wroot/images2/${hash[0]}/${hash.slice(0, 2)}/${name}`;
  return `https://images.weserv.nl/?url=${direct}&w=400`;
}

async function nextId() {
  if (KV_ON) {
    return await kv.incr('bypass:counter');
  }
  const id = memNext++;
  globalThis.__bypassNextId = memNext;
  return id;
}

async function saveEntry(entry) {
  if (KV_ON) {
    await kv.hset(`bypass:${entry.id}`, entry);
    await kv.sadd('bypass:ids', entry.id);
    return;
  }
  mem.set(entry.id, entry);
}

async function getEntry(id) {
  if (KV_ON) {
    const e = await kv.hgetall(`bypass:${id}`);
    if (!e || !e.id) return null;
    return { id: Number(e.id), nama: e.nama, webhook: e.webhook, dibuat: e.dibuat };
  }
  return mem.get(id) || null;
}

async function listEntries() {
  if (KV_ON) {
    const ids = await kv.smembers('bypass:ids');
    const entries = [];
    for (const id of ids) {
      const e = await getEntry(Number(id));
      if (e) entries.push(e);
    }
    entries.sort((a, b) => a.id - b.id);
    return entries;
  }
  return [...mem.values()].sort((a, b) => a.id - b.id);
}

async function deleteEntry(id) {
  if (KV_ON) {
    await kv.del(`bypass:${id}`);
    await kv.srem('bypass:ids', id);
    return;
  }
  mem.delete(id);
}

export default async function handler(req, res) {
  // LIST - GET ?list=1
  if (req.method === 'GET') {
    const id = req.query?.id ? Number(req.query.id) : null;
    if (req.query?.list) {
      const entries = await listEntries();
      const list = entries.map((e) => ({ id: e.id, nama: e.nama, url: bypassUrl(e.id) }));
      return res.status(200).json({ ok: true, jumlah: list.length, list, penyimpanan: KV_ON ? 'kv' : 'memori' });
    }
    if (id) {
      const e = await getEntry(id);
      if (e) {
        return res.status(200).json({ ok: true, id: e.id, nama: e.nama, url: bypassUrl(e.id) });
      }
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
    const id = await nextId();
    const nama = safeNama(namaInput, id);
    const entry = { id, nama, webhook, dibuat: new Date().toISOString() };
    await saveEntry(entry);
    return res.status(200).json({
      ok: true,
      id,
      nama,
      url: bypassUrl(id),
      pesan: `${nama} sudah dibuat. Pakai /adby di Discord atau POST kirim dengan id ${id}.`
    });
  }

  // KIRIM - kirim pesan / data rapi lewat Bypass tertentu
  if (action === 'kirim') {
    const id = Number(body.id);
    const pesan = String(body.pesan || '').slice(0, 500);
    const data = body.data && typeof body.data === 'object' ? body.data : null;
    const entry = await getEntry(id);
    if (!entry) {
      return res.status(404).json({ ok: false, error: `Bypass ${id} tidak ketemu` });
    }
    // Payload ke Discord: teks biasa, atau embed rapi kalau ada "data".
    const discordPayload = {};
    if (pesan) discordPayload.content = pesan;
    if (data) {
      // Darah & Armour tidak ikut jadi field — mereka tampil di footer,
      // tepat di bawah foto skin.
      const fields = Object.entries(data)
        .filter(([name]) => name !== 'Darah' && name !== 'Armour')
        .map(([name, value]) => ({
          name: String(name).slice(0, 256),
          value: String(value).slice(0, 1024) || '-',
          inline: true
        }));
      const embed = {
        title: entry.nama,
        color: 0x00aaff,
        fields
      };
      // Foto skin sebagai gambar BESAR di bawah embed (bukan thumbnail kecil),
      // dan Darah + Armour sebagai footer tepat di bawah foto.
      // data.Darah / data.Armour dikeluarkan dari fields supaya tidak dobel.
      const fotoSkin = skinImageUrl(data.Skin);
      if (fotoSkin) embed.image = { url: fotoSkin };
      const darah = data.Darah !== undefined ? String(data.Darah) : null;
      const armour = data.Armour !== undefined ? String(data.Armour) : null;
      if (darah !== null || armour !== null) {
        embed.footer = { text: `Darah: ${darah ?? '-'} | Armour: ${armour ?? '-'}` };
      }
      discordPayload.embeds = [embed];
    }
    if (!discordPayload.content && !discordPayload.embeds) {
      discordPayload.content = 'Halo dari Bypass';
    }
    const discordRes = await fetch(entry.webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(discordPayload)
    });
    if (!discordRes.ok) {
      return res.status(502).json({ ok: false, error: 'Gagal kirim ke Discord lewat Bypass ini' });
    }
    return res.status(200).json({ ok: true, id, nama: entry.nama, pesan: `${entry.nama} berhasil kirim ke Discord` });
  }

  // HAPUS - hapus satu Bypass
  if (action === 'hapus') {
    const id = Number(body.id);
    const entry = await getEntry(id);
    if (!entry) {
      return res.status(404).json({ ok: false, error: `Bypass ${id} tidak ketemu` });
    }
    await deleteEntry(id);
    return res.status(200).json({ ok: true, id, pesan: `${entry.nama} sudah dihapus` });
  }

  // RESET - hapus SEMUA Bypass dan kembalikan nomor ke 0,
  // supaya Bypass berikutnya jadi Bypass 1 lagi.
  // Body: { "key": "belajar123", "action": "reset" }
  if (action === 'reset') {
    const entries = await listEntries();
    for (const e of entries) {
      await deleteEntry(e.id);
    }
    if (KV_ON) {
      await kv.del('bypass:counter');
    } else {
      memNext = 1;
      globalThis.__bypassNextId = 1;
    }
    return res.status(200).json({ ok: true, pesan: `Reset selesai, ${entries.length} Bypass dihapus, nomor kembali ke 1.` });
  }

  return res.status(400).json({ ok: false, error: 'action harus add, kirim, hapus, atau reset' });
}
