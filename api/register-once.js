// api/register-once.js
// ONE-TIME helper: register /bypasswb on krammzbot using the bot token
// already in Vercel env vars (DISCORD_BOT_TOKEN). DELETE THIS FILE
// from the repo right after it is used once.
// (Named without underscore because Vercel does not expose api/_*.js
// as endpoints.)
// Gate: ?key must equal process.env.SHARED_KEY.
// Dedup: GET the app's commands first; only POST if no command
// named bypasswb exists yet, so calling twice cannot create a duplicate.

const APPLICATION_ID = '1518200361880391702';

const COMMAND = {
  name: 'bypasswb',
  description: 'Buat lapis baru buat webhook Discord di platform pilihan (khusus owner server)',
  options: [
    {
      name: 'webhook',
      description: 'URL webhook Discord (https://discord.com/api/webhooks/...)',
      type: 3,
      required: true
    },
    {
      name: 'platform',
      description: 'Platform lapisnya',
      type: 3,
      required: true,
      choices: [
        { name: 'Cloudflare Workers', value: 'cloudflare' },
        { name: 'Netlify Functions', value: 'netlify' },
        { name: 'Deno Deploy', value: 'deno' },
        { name: 'Supabase Edge Functions', value: 'supabase' },
        { name: 'Firebase Cloud Functions', value: 'firebase' },
        { name: 'Replit', value: 'replit' },
        { name: 'Glitch', value: 'glitch' }
      ]
    },
    {
      name: 'nama',
      description: 'Nama lapis (boleh kosong, nanti dibuat otomatis wb-xxxx)',
      type: 3,
      required: false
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
    const existing = listed.find((c) => c.name === 'bypasswb');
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
