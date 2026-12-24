// Purge total channel chatting KRAMMZDEVLUA sampai 0 pesan.
// Sekali pakai: endpoint ini dihapus lagi setelah chatting bersih.
export const maxDuration = 60;
const GUILD_ID = process.env.KRAMMZ_GUILD_ID || '1529466671801045064';
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function discord(path, opts = {}) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const r = await fetch(`https://discord.com/api/v10${path}`, {
      ...opts,
      headers: { 'Content-Type': 'application/json', Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN || ''}` },
    });
    if (r.status === 429) {
      const body = await r.json().catch(() => ({}));
      await sleep(Math.ceil((body.retry_after || 1) * 1000) + 250);
      continue;
    }
    return r;
  }
  throw new Error(`Discord 429 terus ${path}`);
}
async function dj(path, opts = {}) {
  const r = await discord(path, opts);
  if (!r.ok) throw new Error(`Discord ${r.status} ${path}: ${(await r.text()).slice(0, 200)}`);
  return r.status === 204 ? null : r.json();
}

export default async function handler(req, res) {
  if (!process.env.DISCORD_BOT_TOKEN) return res.status(500).json({ ok: false, error: 'DISCORD_BOT_TOKEN belum diisi' });
  const started = Date.now();
  try {
    const chans = await dj(`/guilds/${GUILD_ID}/channels`);
    const chan = chans.find(c => (c.type === 0 || c.type === 5) && (c.name.toLowerCase().includes('ngober') || c.name.toLowerCase().includes('chatan') || c.name.toLowerCase().includes('chatting')));
    if (!chan) return res.status(404).json({ ok: false, error: 'channel chatting tidak ketemu', channels: chans.map(c => c.name) });
    let deleted = 0, bulkRounds = 0, singleRounds = 0;
    while (Date.now() - started < 50000) {
      const msgs = await dj(`/channels/${chan.id}/messages?limit=100`);
      if (!msgs || msgs.length === 0) break;
      const cutoff = Date.now() - 13.5 * 24 * 3600 * 1000;
      const young = msgs.filter(m => Date.parse(m.timestamp) > cutoff);
      const old = msgs.filter(m => Date.parse(m.timestamp) <= cutoff);
      let progressed = false;
      if (young.length >= 2) {
        const r = await discord(`/channels/${chan.id}/messages/bulk-delete`, {
          method: 'POST', body: JSON.stringify({ messages: young.map(m => m.id) }),
        });
        if (r.ok) { deleted += young.length; bulkRounds++; progressed = true; }
        else { old.push(...young); }
      } else if (young.length === 1) {
        old.push(...young);
      }
      for (const m of old) {
        if (Date.now() - started >= 50000) break;
        const r = await discord(`/channels/${chan.id}/messages/${m.id}`, { method: 'DELETE' });
        if (r.ok || r.status === 404) { deleted++; progressed = true; }
        singleRounds++;
        await sleep(350);
      }
      if (!progressed) break;
    }
    const left = await dj(`/channels/${chan.id}/messages?limit=100`);
    return res.status(200).json({
      ok: true, channel: chan.name, channelId: chan.id, deleted,
      bulkRounds, singleRounds, remainingSample: (left || []).length,
      done: !left || left.length === 0, ms: Date.now() - started,
    });
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e.message || e) });
  }
}
