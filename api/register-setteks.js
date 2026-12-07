// api/register-setteks.js
// ONE-TIME helper: register /setteks on krammzbot using the bot token
// already in Vercel env vars (DISCORD_BOT_TOKEN). DELETE THIS FILE
// from the repo right after it is used once.
// (Named without underscore because Vercel does not expose api/_*.js
// as endpoints.)
// Gate: ?key must equal process.env.SHARED_KEY.
// Dedup: GET the app's commands first; only POST if no command
// named setteks exists yet, so calling twice cannot create a duplicate.
// Cara pakai (setelah deploy): buka sekali
//   https://lib-auto.vercel.app/api/register-setteks?key=<SHARED_KEY>
// lalu hapus file ini dari repo.

const APPLICATION_ID = '1518200361880391702';

const COMMAND = {
  name: 'setteks',
  description: 'Set teks id 9 di Vercel (khusus owner)',
  options: [
    {
      name: 'teks',
      description: 'Teks baru untuk id 9',
      type: 3,
      required: true
    }
  ]
};

export default async function handler(req, res) {
  if (req.query.key !== process.env.SHARED_KEY) {
    return res.status(403).json({ ok: false, error: 'bad key' });
  }
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) {
    return res.status(500).json({ ok: false, error: 'no bot token configured' });
  }
  const headers = { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' };
  const base = `https://discord.com/api/v10/applications/${APPLICATION_ID}/commands`;
  const listRes = await fetch(base, { headers });
  const listed = await listRes.json();
  if (Array.isArray(listed)) {
    const existing = listed.find((c) => c.name === 'setteks');
    if (existing) {
      return res.status(200).json({ ok: true, already: true, id: existing.id, name: existing.name });
    }
  }
  const createdRes = await fetch(base, { method: 'POST', headers, body: JSON.stringify(COMMAND) });
  const created = await createdRes.json();
  if (!createdRes.ok) {
    return res.status(502).json({ ok: false, status: createdRes.status, body: created });
  }
  return res.status(200).json({ ok: true, already: false, id: created.id, name: created.name });
}
