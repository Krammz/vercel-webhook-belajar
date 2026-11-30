// api/jalur1.js
// LINK KEDUA — Jalur 1, baru jalan kalau Jalur 2 sudah berhasil.
// Ini link yang melapiskan webhook pertama menjadi 2 lapis:
// Lua / Form -> /api/jalur2 -> /api/jalur1 -> Discord Webhook
// POST https://nama-project.vercel.app/api/jalur1
// Body: { "key": "belajar123", "pesan": "Halo dari Jalur 1" }
// Webhook Discord diambil dari Environment Variable di Vercel,
// bukan dari body, supaya URL webhook tidak bocor di file atau di chat.
// Set di Vercel: Settings -> Environment Variables -> DISCORD_WEBHOOK_URL

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Hanya POST' });
  }
  const body = req.body || {};
  const key = String(body.key || '');
  const pesan = String(body.pesan || 'Halo dari Jalur 1 lewat Vercel!').slice(0, 500);

  const sharedKey = process.env.SHARED_KEY || '';
  if (sharedKey && key !== sharedKey) {
    return res.status(401).json({ ok: false, error: 'Key salah' });
  }

  const webhookUrl = process.env.DISCORD_WEBHOOK_URL || '';
  if (!webhookUrl) {
    return res.status(500).json({ ok: false, error: 'DISCORD_WEBHOOK_URL belum diisi di Vercel' });
  }

  const discordRes = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: pesan })
  });

  if (!discordRes.ok) {
    return res.status(502).json({ ok: false, error: 'Gagal kirim ke Discord' });
  }

  return res.status(200).json({ ok: true, pesan: 'Jalur 1 berhasil, pesan sudah diteruskan ke Discord' });
}
