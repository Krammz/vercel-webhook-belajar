// api/jalur2.js
// LINK PERTAMA — Jalur 2, harus dibuka dulu.
// POST https://nama-project.vercel.app/api/jalur2
// Body: { "key": "belajar123" }
// Jawaban kalau berhasil: { "ok": true, "bukaJalur1": true }
// Kalau key salah, Jalur 1 tidak boleh dibuka.

export default function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Hanya POST' });
  }
  const key = String((req.body || {}).key || '');
  const sharedKey = process.env.SHARED_KEY || '';
  if (sharedKey && key !== sharedKey) {
    return res.status(401).json({ ok: false, error: 'Key salah' });
  }
  return res.status(200).json({
    ok: true,
    bukaJalur1: true,
    pesan: 'Jalur 2 berhasil dibuka. Sekarang boleh buka Jalur 1 di /api/jalur1.'
  });
}
