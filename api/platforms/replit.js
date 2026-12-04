// api/platforms/replit.js
// Replit TIDAK BISA dipakai /bypasswb — tidak ada API publik resmi.
// (Diverifikasi dari dokumentasi resmi Replit, 2026-12-04.)
// Yang tersedia cuma:
//   - Replit MCP server (OAuth, job async yang digerakkan agent — bukan
//     REST deploy sederhana yang bisa dipanggil dari Vercel function).
//   - Enterprise Admin API (read-mostly, Enterprise saja, tidak bisa
//     membuat project).
// Endpoint GraphQL replit.com/graphql itu internal/undocumented dan
// tidak boleh dipakai sebagai API.
// Selain itu Repl gratis TIDUR setelah tidak dipakai — URL lapisnya
// akan lambat di request pertama dan bisa gagal kalau Repl-nya mati.
// Jadi pilihan "replit" tetap ada di /bypasswb supaya daftarnya lengkap,
// tapi deploy() selalu menolak dengan penjelasan ini. Tidak ada token
// yang bisa mengaktifkan Replit.

export const platformId = 'replit';
export const label = 'Replit';
export const requiredEnv = [];

export async function deploy() {
  return {
    ok: false,
    error: 'Replit tidak bisa dipakai: tidak ada API publik resmi untuk membuat Repl atau deploy dari luar. Yang ada cuma Replit MCP (untuk agent) dan Enterprise Admin API (read-mostly, Enterprise saja). Pakai Cloudflare, Netlify, Deno, atau Supabase sebagai gantinya.'
  };
}

export default function handler(req, res) {
  return res.status(405).json({ ok: false, error: 'File ini bukan endpoint HTTP, jangan dibuka langsung.' });
}
