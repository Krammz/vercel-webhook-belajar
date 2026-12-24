// POST /api/buat-sfl  { "url": "https://...", "alias": "opsional" }
// GET  /api/buat-sfl?url=https://...&alias=opsional
// Token: Vercel Environment Variables SAFELINKU_API_TOKEN
// (dashboard Safelinku > Tools / Developer API). Jangan taruh token di file/chat.

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST" && req.method !== "GET") {
    return res.status(405).json({ ok: false, error: "Pakai GET ?url=... atau POST JSON { url }." });
  }

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  const longUrl = String(body?.url || req.query?.url || "").trim();
  const alias = String(body?.alias || req.query?.alias || "").trim();
  if (!longUrl || !/^https?:\/\/\S+$/i.test(longUrl)) {
    return res.status(400).json({ ok: false, error: "URL tidak valid. Tempel link lengkap, contoh https://www.mediafire.com/..." });
  }
  if (alias && !/^[A-Za-z0-9_-]{1,64}$/.test(alias)) {
    return res.status(400).json({ ok: false, error: "Alias cuma boleh huruf, angka, - dan _." });
  }

  const token = process.env.SAFELINKU_API_TOKEN;
  if (!token) {
    return res.status(500).json({
      ok: false,
      error: "SAFELINKU_API_TOKEN belum dipasang di Vercel Environment Variables. Pasang dulu, lalu Redeploy.",
      cara: "Vercel > lib-auto > Settings > Environment Variables > SAFELINKU_API_TOKEN = token dari dashboard Safelinku > Tools / Developer API"
    });
  }

  const hosts = ["https://safelinku.com/api", "https://sfl.gl/api"];
  let lastError = null;

  for (const base of hosts) {
    try {
      const u = new URL(base);
      u.searchParams.set("api", token);
      u.searchParams.set("url", longUrl);
      u.searchParams.set("format", "json");
      if (alias) u.searchParams.set("alias", alias);

      const r = await fetch(u.toString(), {
        headers: { "User-Agent": "lib-auto/1.0", Accept: "application/json,text/plain,*/*" },
        signal: AbortSignal.timeout(10000)
      });
      const text = await r.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = null; }

      if (data && String(data.status || "").toLowerCase() === "error") {
        lastError = { host: base, http: r.status, error: data.message || data.error || "Safelinku balas error" };
        continue;
      }
      const sfl = data?.shortenedUrl || data?.short_url || data?.shortUrl
        || (typeof data === "string" ? data : null)
        || (/^https?:\/\/\S+$/.test(text.trim()) ? text.trim() : null);

      if (sfl && /^https?:\/\/\S+$/.test(sfl) && sfl !== longUrl) {
        return res.status(200).json({ ok: true, sfl, long_url: longUrl, host: base });
      }
      lastError = { host: base, http: r.status, body: text.slice(0, 300) };
    } catch (e) {
      lastError = { host: base, error: e?.name === "TimeoutError" ? "timeout 10 detik" : String(e?.message || e) };
    }
  }

  return res.status(502).json({
    ok: false,
    error: "Safelinku tidak mengembalikan link pendek. Cek token masih aktif dan akun tidak kena tahan/pelanggaran.",
    last: lastError
  });
}
