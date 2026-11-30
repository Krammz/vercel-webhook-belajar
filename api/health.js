// api/health.js
// Cek cepat: buka https://nama-project-kamu.vercel.app/api/health
// Harusnya muncul {"ok":true}
export default function handler(req, res) {
  return res.status(200).json({ ok: true, pesan: 'API Vercel belajar aktif' });
}
