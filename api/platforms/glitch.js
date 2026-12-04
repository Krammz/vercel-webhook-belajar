// api/platforms/glitch.js
// Glitch: TIDAK BISA DIPAKAI — hosting Glitch sudah ditutup.
// Glitch mengumumkan penutupan hosting pada 22 Mei 2025 dan mematikan
// hosting project pada 8 Juli 2025 (blog.glitch.com "changes-are-coming-to-glitch"
// dan "goodbye-glitch"). *.glitch.me sekarang 410 Gone. Selain itu, Glitch
// TIDAK PERNAH punya API publik resmi buat membuat project (dikonfirmasi
// staf Glitch di forum resmi, 1 Apr 2024) — jadi tidak ada endpoint, tidak
// ada token yang bisa dibuat, dan tidak ada yang bisa di-deploy.
// Modul ini sengaja tetap ada supaya /bypasswb platform: glitch dibalas
// dengan penjelasan yang jelas, bukan error misterius.
// requiredEnv kosong: tidak ada token yang bisa mengaktifkan platform ini.
// Pengganti yang sudah terbukti di project ini: Vercel (api/bypass.js).

export const platformId = 'glitch';
export const label = 'Glitch';
export const requiredEnv = [];

export async function deploy() {
  return {
    ok: false,
    error: 'Glitch sudah tutup — hosting project dimatikan 8 Juli 2025 dan Glitch tidak pernah punya API buat membuat project. Pilih platform lain: cloudflare, netlify, deno, supabase, atau firebase.'
  };
}

export default function handler(req, res) {
  return res.status(405).json({ ok: false, error: 'File ini bukan endpoint HTTP, jangan dibuka langsung.' });
}
