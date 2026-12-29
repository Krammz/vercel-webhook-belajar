// krammzbot features: welcome, take-role (button + reaction), anti-thread.
// Vercel serverless has no Discord gateway, so join/reaction events are
// handled by polling Discord REST from /api/discord-poll (GitHub Actions
// cron every 5 minutes). Button clicks arrive instantly via interactions.
import { kv } from '@vercel/kv';
import { PAYMENT_QRIS_B64 } from './payment-qris.js';

export const GUILD_ID = process.env.KRAMMZ_GUILD_ID || '1529466671801045064';
const KV_ON = Boolean(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN);
const mem = globalThis.__krammzFeat || (globalThis.__krammzFeat = new Map());
async function storeGet(k){ if(KV_ON){ try{return await kv.get(k);}catch{return null;} } return mem.get(k) ?? null; }
async function storeSet(k,v){ if(KV_ON){ try{await kv.set(k,v);}catch{} } mem.set(k,v); }

export function discord(path, opts={}){
  return fetch(`https://discord.com/api/v10${path}`, {
    signal: AbortSignal.timeout(10000),
    ...opts,
    headers:{ 'Content-Type':'application/json', Authorization:`Bot ${process.env.DISCORD_BOT_TOKEN||''}`, ...(opts.headers||{}) }
  });
}
async function dj(path, opts={}){ const r=await discord(path,opts); if(!r.ok) throw new Error(`Discord ${r.status} ${path}`); return r.status===204?null:r.json(); }

export async function findChannels(){
  const chans = await dj(`/guilds/${GUILD_ID}/channels`);
  const text = chans.filter(c=>c.type===0||c.type===5);
  return {
    all: chans,
    welcome: text.find(c=>c.name.toLowerCase().includes('welcome')),
    takeRole: text.find(c=>c.name.toLowerCase().includes('take-role')),
    linkOfficial: text.find(c=>c.name.toLowerCase().includes('link') && c.name.toLowerCase().includes('official')),
  };
}
export async function pgsRole(){
  const roles = await dj(`/guilds/${GUILD_ID}/roles`);
  return roles.find(r=>r.name.toUpperCase()==='PGS');
}
export async function grantPgs(userId){
  const role = await pgsRole();
  if(!role) return {ok:false, status:0, message:'role PGS tidak ketemu'};
  // Sudah punya PGS = sukses, jangan PUT lagi (member role tinggi seperti
  // KING tidak bisa diubah bot, PUT-nya 403 walau role-nya sudah ada).
  const member = await discord(`/guilds/${GUILD_ID}/members/${userId}`);
  if(member.ok){
    const m = await member.json().catch(()=>null);
    if(m?.roles?.includes(role.id)) return {ok:true, already:true, status:200};
  }
  const r = await discord(`/guilds/${GUILD_ID}/members/${userId}/roles/${role.id}`, {method:'PUT'});
  if(r.ok) return {ok:true, already:false, status:r.status};
  const err = await r.json().catch(()=>({}));
  return {ok:false, status:r.status, code:err.code||null, message:err.message||''};
}
export async function diagRoles(){
  const roles = await dj(`/guilds/${GUILD_ID}/roles`);
  const me = await dj('/users/@me');
  const botMember = await dj(`/guilds/${GUILD_ID}/members/${me.id}`);
  const byId = new Map(roles.map(r=>[r.id,r]));
  const botRoles = (botMember.roles||[]).map(id=>byId.get(id)).filter(Boolean);
  const everyone = byId.get(GUILD_ID);
  const perms = [everyone, ...botRoles].reduce((acc,r)=>acc | BigInt(r?.permissions||'0'), 0n);
  const pgs = roles.find(r=>r.name.toUpperCase()==='PGS');
  const botHighest = botRoles.reduce((m,r)=>Math.max(m,r.position), 0);
  const manageRoles = (perms & (1n<<28n)) !== 0n || (perms & (1n<<3n)) !== 0n;
  return {
    bot: me.username,
    botRoles: botRoles.map(r=>({name:r.name, position:r.position})),
    botHighestPosition: botHighest,
    pgs: pgs ? {name:pgs.name, position:pgs.position} : null,
    manageRoles,
    canGrantPgs: Boolean(pgs && manageRoles && botHighest > pgs.position),
    roles: roles.slice().sort((a,b)=>b.position-a.position).map(r=>({name:r.name, position:r.position, managed:Boolean(r.managed)})),
  };
}
function avatarUrl(user){
  return user.avatar
    ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=256`
    : `https://cdn.discordapp.com/embed/avatars/${Number(BigInt(user.id)>>22n)%6}.png`;
}
export function welcomeText(member){
  const u = member.user;
  return `welcome **${u.global_name||u.username}** pasti butuh monetloader/mods lain kan? mudahan betah ya.`;
}
export function welcomeEmbed(member){
  const u = member.user;
  return {
    title:'👋 WELCOME',
    description:`${welcomeText(member)}\n<@${u.id}>`,
    color:0x00c2ff,
    thumbnail:{url:avatarUrl(u)},
    // Foto Mikey + WELCOME + @username Discord dia, dibuat dinamis per member.
    image:{url:`https://lib-auto.vercel.app/api/welcome-image?user=${encodeURIComponent(u.username)}`},
    footer:{text:'krammzbot • Mikey'},
    timestamp:new Date().toISOString(),
  };
}
export async function postWelcome(member, channelId){
  return dj(`/channels/${channelId}/messages`, {method:'POST', body:JSON.stringify({
    content:`<@${member.user.id}> ${welcomeText(member)}`, embeds:[welcomeEmbed(member)],
    allowed_mentions:{users:[member.user.id]},
  })});
}
export async function setupTakeRole(channelId){
  // Member baru harus bisa LIHAT channel ini buat ambil PGS (channel ini
  // lahir private). @everyone: View + Read History + Add Reactions, tanpa Send.
  const perm = await discord(`/channels/${channelId}/permissions/${GUILD_ID}`, {method:'PUT', body:JSON.stringify({
    type:0, allow:String(1024+65536+64), deny:String(2048),
  })}).catch(()=>null);
  const msgs = await dj(`/channels/${channelId}/messages?limit=50`);
  const mine = msgs.find(m=>m.author?.id===process.env.DISCORD_APPLICATION_ID || m.embeds?.some(e=>(e.title||'').includes('TAKE ROLE')));
  let msg = mine;
  if(!msg){
    msg = await dj(`/channels/${channelId}/messages`, {method:'POST', body:JSON.stringify({
      embeds:[{title:'✅ TAKE ROLE', description:'React 🇮🇩 atau ✅, atau pencet tombol di bawah, buat dapet role **PGS**.', color:0x00c2ff, footer:{text:'krammzbot'}}],
      components:[{type:1, components:[{type:2, style:3, label:'TAKE ROLE', emoji:{name:'✅'}, custom_id:'take_role_pgs'}]}],
    })});
  }
  for(const e of ['🇮🇩','✅']){
    await discord(`/channels/${channelId}/messages/${msg.id}/reactions/${encodeURIComponent(e)}/@me`, {method:'PUT'});
  }
  await storeSet('krammz:takerole', {channelId, messageId:msg.id});
  msg._permStatus = perm?.status || 0;
  return msg;
}
export async function setupWelcomeIntro(channelId){
  const msgs = await dj(`/channels/${channelId}/messages?limit=50`);
  if(msgs.some(m=>m.embeds?.some(e=>(e.title||'').includes('WELCOME')))) return null;
  return dj(`/channels/${channelId}/messages`, {method:'POST', body:JSON.stringify({
    embeds:[{title:'👋 WELCOME', description:'Selamat datang di **KRAMMZDEVLUA**\nMember yang baru masuk bakal disambut otomatis di sini sama krammzbot.', color:0x00c2ff, footer:{text:'krammzbot • Mikey'}}],
  })});
}
// Link official Krammz yang sudah pasti tercatat. TikTok belum pernah
// dikasih link-nya, jadi tombolnya baru muncul setelah diisi lewat
// ?linkofficial=1&tiktok=<url> (disimpan KV) atau env KRAMMZ_TIKTOK_URL.
export const OFFICIAL_LINKS = {
  saluran: 'https://whatsapp.com/channel/0029Vb1emh39Gv7QRTZwp02u',
  youtube: 'https://www.youtube.com/@KrammzCheat',
};
async function permanentInvite(channelId){
  const invites = await dj(`/guilds/${GUILD_ID}/invites`).catch(()=>[]);
  const old = (invites||[]).find(i=>i.max_age===0 && i.max_uses===0 && !i.temporary);
  if(old) return `https://discord.gg/${old.code}`;
  const inv = await dj(`/channels/${channelId}/invites`, {method:'POST',
    body:JSON.stringify({max_age:0, max_uses:0, unique:false})});
  return `https://discord.gg/${inv.code}`;
}
export async function setupLinkOfficial(tiktokUrl){
  const {welcome, linkOfficial} = await findChannels();
  if(!linkOfficial) throw new Error('channel link-official tidak ketemu');
  if(tiktokUrl) await storeSet('krammz:tiktok', tiktokUrl);
  const tiktok = tiktokUrl || process.env.KRAMMZ_TIKTOK_URL || await storeGet('krammz:tiktok');
  const discordInvite = await permanentInvite(welcome?.id || linkOfficial.id);
  const buttons = [
    {type:2, style:5, label:'Saluran WhatsApp', emoji:{name:'💬'}, url:OFFICIAL_LINKS.saluran},
    {type:2, style:5, label:'Discord', emoji:{name:'🎮'}, url:discordInvite},
  ];
  if(tiktok) buttons.push({type:2, style:5, label:'TikTok', emoji:{name:'🎵'}, url:tiktok});
  buttons.push({type:2, style:5, label:'YouTube', emoji:{name:'▶️'}, url:OFFICIAL_LINKS.youtube});
  const payload = {
    embeds:[{title:'🔗 LINK OFFICIAL',
      description:'Link resmi **krammzlua**, pencet tombol di bawah buat buka:' +
        (tiktok ? '' : '\n\n🎵 TikTok belum diisi, kirim link TikTok-nya biar tombolnya ditambahin.'),
      color:0x00c2ff, footer:{text:'krammzbot'}}],
    components:[{type:1, components:buttons}],
  };
  const msgs = await dj(`/channels/${linkOfficial.id}/messages?limit=50`);
  const mine = msgs.find(m=>m.embeds?.some(e=>(e.title||'').includes('LINK OFFICIAL')));
  const msg = mine
    ? await dj(`/channels/${linkOfficial.id}/messages/${mine.id}`, {method:'PATCH', body:JSON.stringify(payload)})
    : await dj(`/channels/${linkOfficial.id}/messages`, {method:'POST', body:JSON.stringify(payload)});
  return {channel:linkOfficial.name, messageId:msg.id, discordInvite, tiktok:tiktok||null,
    buttons:buttons.map(b=>b.label)};
}
const THREAD_BITS = (1n<<35n)|(1n<<36n); // CREATE_PUBLIC_THREADS | CREATE_PRIVATE_THREADS
export async function antiThreads(){
  const chans = await dj(`/guilds/${GUILD_ID}/channels`);
  let done=0;
  for(const c of chans.filter(c=>[0,5,15].includes(c.type))){
    const ow = (c.permission_overwrites||[]).find(o=>o.id===GUILD_ID);
    const allow = BigInt(ow?.allow||'0') & ~THREAD_BITS;
    const deny = BigInt(ow?.deny||'0') | THREAD_BITS;
    const r = await discord(`/channels/${c.id}/permissions/${GUILD_ID}`, {method:'PUT',
      body:JSON.stringify({type:0, allow:allow.toString(), deny:deny.toString()})});
    if(r.ok) done++;
  }
  return done;
}
export async function registerCommands(){
  const appId = process.env.DISCORD_APPLICATION_ID || '1518200361880391702';
  const cmds = [
    {name:'setupkrammz', description:'Setup welcome, take-role, anti-thread (khusus owner)'},
  ];
  for(const c of cmds){
    await discord(`/applications/${appId}/commands`, {method:'POST', body:JSON.stringify(c)});
  }
}
// Anti-sharelink: link invite/sosial di semua channel dihapus diam-diam
// oleh bot, tanpa pesan peringatan. Owner, bot, pesan pinned, dan channel
// link-official tidak disentuh. Hanya pesan setelah baseline (poll pertama
// sesudah fitur dipasang) yang dicek, riwayat lama tidak dihapus massal.
const SHARE_LINK_RE = /(discord\.gg|discord\.com\/invite|discordapp\.com\/invite|chat\.whatsapp\.com|whatsapp\.com|wa\.me|instagram\.com|tiktok\.com|youtube\.com|youtu\.be|facebook\.com|fb\.watch|fb\.com|t\.me|telegram\.me|twitter\.com|x\.com|threads\.net|snapchat\.com|twitch\.tv|reddit\.com|linktr\.ee)/i;
export function hasShareLink(msg){
  const parts = [msg.content||''];
  for(const e of msg.embeds||[]) parts.push(e.url||'', e.title||'', e.description||'');
  return SHARE_LINK_RE.test(parts.join(' '));
}
export async function antiShareLinks(deadlineMs=20000){
  const started=Date.now();
  const since = await storeGet('krammz:antishare:since');
  if(!since){ await storeSet('krammz:antishare:since', Date.now()); return {deleted:0, baseline:true}; }
  const guild = await dj(`/guilds/${GUILD_ID}`).catch(()=>null);
  const ownerId = guild?.owner_id;
  const chans = await dj(`/guilds/${GUILD_ID}/channels`);
  let deleted = 0;
  const targets = chans.filter(c=>[0,5].includes(c.type) && !((c.name||'').toLowerCase().includes('link') && (c.name||'').toLowerCase().includes('official')));
  for(let i=0;i<targets.length;i+=5){
    if(Date.now()-started > deadlineMs) return {deleted, baseline:false, partial:true};
    await Promise.all(targets.slice(i,i+5).map(async c=>{
      const msgs = await dj(`/channels/${c.id}/messages?limit=10`).catch(()=>[]);
      for(const m of msgs||[]){
        if(m.author?.bot || m.pinned) continue;
        if(ownerId && m.author?.id === ownerId) continue;
        if(Date.parse(m.timestamp||'') <= Number(since)) continue;
        if(!hasShareLink(m)) continue;
        const r = await discord(`/channels/${c.id}/messages/${m.id}`, {method:'DELETE'}).catch(()=>null);
        if(r?.ok) deleted++;
      }
    }));
  }
  return {deleted, baseline:false};
}
export async function poll(){
  const started = Date.now();
  const out = {welcome:0, granted:0, baseline:false};
  const {welcome, takeRole} = await findChannels();
  // --- welcome: members joined since last check ---
  // Dibatasi 5 per poll: kalau poll lama ga jalan, member baru numpuk dan
  // postWelcome satu-satu bikin function timeout 60 detik sebelum
  // reaction-role keproses. Sisa antrian dilanjut poll berikutnya.
  let membersCache = null;
  const t0 = Date.now();
  if(welcome){
    const members = await dj(`/guilds/${GUILD_ID}/members?limit=1000`);
    membersCache = members;
    const last = await storeGet('krammz:welcome:last');
    const now = Date.now();
    if(!last){ out.baseline=true; await storeSet('krammz:welcome:last', now); }
    else{
      const queue = members.filter(m=>!m.user.bot)
        .map(m=>({m, joined:Date.parse(m.joined_at||'')}))
        .filter(x=>x.joined > Number(last) && x.joined <= now)
        .sort((a,b)=>a.joined-b.joined);
      const batch = queue.slice(0,5);
      for(const x of batch){ await postWelcome(x.m, welcome.id); out.welcome++; }
      out.welcomeQueue = queue.length - batch.length;
      await storeSet('krammz:welcome:last', batch.length && queue.length>batch.length ? batch[batch.length-1].joined : now);
    }
  }
  out.welcomeMs = Date.now()-t0;
  const t1 = Date.now();
  // --- reaction role ---
  const cfg = await storeGet('krammz:takerole');
  const channelId = cfg?.channelId || takeRole?.id;
  let messageId = cfg?.messageId;
  if(channelId && !messageId){
    const msgs = await dj(`/channels/${channelId}/messages?limit=50`);
    messageId = msgs.find(m=>m.embeds?.some(e=>(e.title||'').includes('TAKE ROLE')))?.id;
  }
  if(channelId && messageId){
    const ids = new Set();
    for(const e of ['🇮🇩','✅']){
      const users = await dj(`/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(e)}?limit=100`).catch(()=>[]);
      for(const u of users||[]) if(!u.bot) ids.add(u.id);
    }
    // Yang sudah punya PGS jangan dicek satu-satu lagi (ratusan reactor =
    // rate limit 429). Pakai daftar member yang sudah diambil di atas.
    const role = await pgsRole().catch(()=>null);
    const byId = new Map((membersCache||[]).map(m=>[m.user.id, m]));
    const list = [...ids].filter(id=>{
      const m = byId.get(id);
      return !(m && role && (m.roles||[]).includes(role.id));
    });
    out.reactors = ids.size;
    for(let i=0;i<list.length;i+=5){
      if(Date.now()-started > 28000){ out.grantPartial = list.length-i; break; }
      const results = await Promise.all(list.slice(i,i+5).map(id=>grantPgs(id).catch(()=>null)));
      for(const g of results){ if(g?.ok && !g.already) out.granted++; else if(g && !g.ok) out.grantError = {status:g.status, code:g.code, message:g.message}; }
    }
  }
  out.reactionMs = Date.now()-t1;
  const t2 = Date.now();
  // --- !closeticket: pindai channel ticket terbuka, budget ketat ---
  out.closeTicket = (Date.now()-started < 20000)
    ? await scanCloseTicketCommands(membersCache, 12000).catch(e=>({error:String(e.message||e)}))
    : {skipped:'budget'};
  out.closeTicketMs = Date.now()-t2;
  const t3 = Date.now();
  // --- !payment: pindai ticket terbuka + chatan-ngober + open-ticket ---
  out.payment = (Date.now()-started < 24000)
    ? await scanPaymentCommands(10000).catch(e=>({error:String(e.message||e)}))
    : {skipped:'budget'};
  out.paymentMs = Date.now()-t3;
  // --- Promo Krammz Market: kirim ulang tiap 2 jam lewat poll 5 menitan ---
  const lastPromo = await storeGet('krammz:market-promo:last').catch(()=>null);
  out.marketPromo = ((!lastPromo || Date.now()-Number(lastPromo) >= 2*60*60*1000) && Date.now()-started < 30000)
    ? await postMarketPromo().catch(e=>({error:String(e.message||e)}))
    : {skipped:'belum 2 jam'};
  const remaining = 40000 - (Date.now()-started);
  out.antiShare = remaining > 3000
    ? await antiShareLinks(Math.min(8000, remaining)).catch(e=>({error:String(e.message||e)}))
    : {skipped:'budget'};
  out.ms = Date.now()-started;
  return out;
}
export async function testWelcome(username){
  const {welcome} = await findChannels();
  if(!welcome) throw new Error('channel welcome tidak ketemu');
  const members = await dj(`/guilds/${GUILD_ID}/members?limit=1000`);
  const m = members.find(x=>!x.user.bot && (!username || x.user.username===username || (x.nick||'')===username))
    || members.filter(x=>!x.user.bot).sort((a,b)=>Date.parse(b.joined_at)-Date.parse(a.joined_at))[0];
  if(!m) throw new Error('member tidak ketemu');
  const msg = await postWelcome(m, welcome.id);
  return {test:true, user:m.user.username, channel:welcome.name, messageId:msg.id};
}
export async function setupAll(){
  const {welcome, takeRole} = await findChannels();
  const out = {};
  if(takeRole) out.takeRoleMessage = (await setupTakeRole(takeRole.id))?.id;
  if(welcome) out.welcomeIntro = Boolean(await setupWelcomeIntro(welcome.id));
  out.linkOfficial = await setupLinkOfficial().catch(e=>({error:String(e.message||e)}));
  out.antiThreadChannels = await antiThreads();
  await registerCommands();
  out.poll = await poll();
  return out;
}

export async function postKrammzFiles(videoUrl){
  const chans = await dj(`/guilds/${GUILD_ID}/channels`);
  const chan = chans.find(c=>(c.type===0||c.type===5) && c.name.toLowerCase().includes('krammz-files'));
  if(!chan) throw new Error('channel krammz-files tidak ketemu');
  const recent = await dj(`/channels/${chan.id}/messages?limit=20`).catch(()=>[]);
  const dup = (recent||[]).find(m=>(m.content||'').includes('MONETLOANDER TROLL BRUTAL V1'));
  const pgs = await pgsRole().catch(()=>null);
  const mention = pgs ? `<@&${pgs.id}>` : '@PGS';
  if(dup){
    if(!(dup.content||'').includes('Cmd /gap')){
      await dj(`/channels/${chan.id}/messages/${dup.id}`, {method:'PATCH', body:JSON.stringify({content:`# *MONETLOANDER TROLL BRUTAL V1 WORK ALL SERVER*\nCmd /gap\n@everyone ${mention}`, allowed_mentions:{parse:['everyone','roles']}})});
      return {channel:chan.name, messageId:dup.id, duplicate:true, edited:true};
    }
    return {channel:chan.name, messageId:dup.id, duplicate:true};
  }
  const payload = {
    content:`# *MONETLOANDER TROLL BRUTAL V1 WORK ALL SERVER*\nCmd /gap\n@everyone ${mention}`,
    allowed_mentions:{parse:['everyone','roles']},
    components:[{type:1, components:[
      {type:2, style:5, label:'LINK', emoji:{name:'🔗'}, url:'https://bicolink.com/lua'},
      {type:2, style:5, label:'SOSMED', emoji:{name:'🌐'}, url:'https://link-officialkrammz.vercel.app'},
    ]}],
  };
  let msg;
  if(videoUrl){
    const vr = await fetch(videoUrl);
    if(!vr.ok) throw new Error(`video fetch ${vr.status}`);
    const buf = Buffer.from(await vr.arrayBuffer());
    const form = new FormData();
    form.append('payload_json', JSON.stringify({...payload, attachments:[{id:0, filename:'MONETLOANDER-TROLL-BRUTAL-V1.mp4'}]}));
    form.append('files[0]', new Blob([buf], {type:'video/mp4'}), 'MONETLOANDER-TROLL-BRUTAL-V1.mp4');
    const r = await fetch(`https://discord.com/api/v10/channels/${chan.id}/messages`, {
      method:'POST',
      headers:{Authorization:`Bot ${process.env.DISCORD_BOT_TOKEN||''}`},
      body:form,
    });
    if(!r.ok) throw new Error(`Discord ${r.status} post krammz-files: ${(await r.text()).slice(0,300)}`);
    msg = await r.json();
  } else {
    msg = await dj(`/channels/${chan.id}/messages`, {method:'POST', body:JSON.stringify(payload)});
  }
  return {channel:chan.name, messageId:msg.id, attachments:(msg.attachments||[]).length};
}

export async function postBakarKrammzFiles(videoUrl){
  const chans = await dj(`/guilds/${GUILD_ID}/channels`);
  const chan = chans.find(c=>(c.type===0||c.type===5) && c.name.toLowerCase().includes('krammz-files'));
  if(!chan) throw new Error('channel krammz-files tidak ketemu');
  const recent = await dj(`/channels/${chan.id}/messages?limit=20`).catch(()=>[]);
  const dup = (recent||[]).find(m=>(m.content||'').includes('BAKAR KENDARAAN PRABOWO'));
  const pgs = await pgsRole().catch(()=>null);
  const mention = pgs ? `<@&${pgs.id}>` : '@PGS';
  if(dup){
    if(!(dup.content||'').includes('Cmd /am id kendaraan')){
      await dj(`/channels/${chan.id}/messages/${dup.id}`, {method:'PATCH', body:JSON.stringify({content:`*BAKAR KENDARAAN PRABOWO*\nCmd /am id kendaraan\n@everyone ${mention}`, allowed_mentions:{parse:['everyone','roles']}})});
      return {channel:chan.name, messageId:dup.id, duplicate:true, edited:true};
    }
    return {channel:chan.name, messageId:dup.id, duplicate:true};
  }
  const payload = {
    content:`*BAKAR KENDARAAN PRABOWO*\nCmd /am id kendaraan\n@everyone ${mention}`,
    allowed_mentions:{parse:['everyone','roles']},
    components:[{type:1, components:[
      {type:2, style:5, label:'LINK', emoji:{name:'🔗'}, url:'https://lku.to/Ajrcb'},
      {type:2, style:5, label:'SOSMED', emoji:{name:'🌐'}, url:'https://link-officialkrammz.vercel.app'},
    ]}],
  };
  let msg;
  if(videoUrl){
    const vr = await fetch(videoUrl);
    if(!vr.ok) throw new Error(`video fetch ${vr.status}`);
    const buf = Buffer.from(await vr.arrayBuffer());
    const form = new FormData();
    form.append('payload_json', JSON.stringify({...payload, attachments:[{id:0, filename:'BAKAR-KENDARAAN-PRABOWO.mp4'}]}));
    form.append('files[0]', new Blob([buf], {type:'video/mp4'}), 'BAKAR-KENDARAAN-PRABOWO.mp4');
    const r = await fetch(`https://discord.com/api/v10/channels/${chan.id}/messages`, {
      method:'POST',
      headers:{Authorization:`Bot ${process.env.DISCORD_BOT_TOKEN||''}`},
      body:form,
    });
    if(!r.ok) throw new Error(`Discord ${r.status} post bakar krammz-files: ${(await r.text()).slice(0,300)}`);
    msg = await r.json();
  } else {
    msg = await dj(`/channels/${chan.id}/messages`, {method:'POST', body:JSON.stringify(payload)});
  }
  return {channel:chan.name, messageId:msg.id, attachments:(msg.attachments||[]).length};
}

export async function postIgnoreAmmoKrammzFiles(){
  const chans = await dj(`/guilds/${GUILD_ID}/channels`);
  const chan = chans.find(c=>(c.type===0||c.type===5) && c.name.toLowerCase().includes('krammz-files'));
  if(!chan) throw new Error('channel krammz-files tidak ketemu');
  const recent = await dj(`/channels/${chan.id}/messages?limit=20`).catch(()=>[]);
  const dup = (recent||[]).find(m=>(m.content||'').includes('MONET IGNORE AMMO'));
  if(dup) return {channel:chan.name, channelId:chan.id, messageId:dup.id, duplicate:true};
  const content = '# *MONET IGNORE AMMO*\nLINK DI BAWAH';
  const payload = {
    content,
    allowed_mentions:{parse:[]},
    components:[{type:1, components:[
      {type:2, style:5, label:'LINK', url:'https://lku.to/Tp8DKQ'},
      {type:2, style:5, label:'SOSMED', url:'https://link-officialkrammz.vercel.app/'},
    ]}],
  };
  const msg = await dj(`/channels/${chan.id}/messages`, {method:'POST', body:JSON.stringify(payload)});
  const fresh = await dj(`/channels/${chan.id}/messages/${msg.id}`).catch(()=>null);
  return {channel:chan.name, channelId:chan.id, messageId:msg.id, duplicate:false,
    buttons:(fresh?.components||[]).flatMap(r=>(r.components||[]).map(c=>({label:c.label, style:c.style, url:c.url||null}))),
    contentOk: fresh ? fresh.content===content : null};
}


// --- /upload: posting gampang ke krammz-files, khusus dua akun Krammz ---
// Gaya sama kayak postingan MONET IGNORE AMMO: "# *JUDUL*" + "LINK DI BAWAH"
// + tombol LINK (URL bebas dari opsi) + tombol SOSMED (tetap link official).
// Foto/video/file dari opsi attachment diteruskan sebagai lampiran asli
// pesan (diunduh dari CDN Discord lalu diunggah ulang oleh bot), jadi tampil
// persis kayak upload biasa. Batas unggah ulang bot 25 MB.
export const KRAMMZ_FILES_CHANNEL_ID = process.env.KRAMMZ_FILES_CHANNEL_ID || '1583539021135741059';
export const UPLOAD_ALLOWED_IDS = (process.env.KRAMMZ_UPLOAD_USER_IDS || '1152621179048296499,1380714420942147594')
  .split(',').map(x=>x.trim()).filter(Boolean);
const UPLOAD_MAX_BYTES = 25 * 1024 * 1024;
export const UPLOAD_COMMAND = {
  name:'upload',
  description:'Posting ke krammz-files: judul bebas + tombol LINK + SOSMED (khusus Krammz)',
  dm_permission:false,
  options:[
    {type:3, name:'judul', description:'Judul postingan, teks bebas', required:true, max_length:1000},
    {type:3, name:'link', description:'URL untuk tombol LINK', required:true, max_length:512},
    {type:11, name:'file', description:'Foto/video/file yang ikut terposting (opsional, maks 25 MB)', required:false},
  ],
};
export async function registerUploadCommand(){
  const appId = process.env.DISCORD_APPLICATION_ID || '1518200361880391702';
  const list = await dj(`/applications/${appId}/guilds/${GUILD_ID}/commands`);
  const existing = (list||[]).find(c=>c.name==='upload' && (c.type||1)===1);
  const cmd = existing
    ? await dj(`/applications/${appId}/guilds/${GUILD_ID}/commands/${existing.id}`, {method:'PATCH', body:JSON.stringify(UPLOAD_COMMAND)})
    : await dj(`/applications/${appId}/guilds/${GUILD_ID}/commands`, {method:'POST', body:JSON.stringify(UPLOAD_COMMAND)});
  const fresh = await dj(`/applications/${appId}/guilds/${GUILD_ID}/commands`);
  const found = (fresh||[]).find(c=>c.id===cmd.id) || cmd;
  return {commandId:found.id, name:found.name, guildId:GUILD_ID, updated:Boolean(existing),
    options:(found.options||[]).map(o=>({name:o.name, type:o.type, required:Boolean(o.required)}))};
}
export async function handleUploadCommand(body){
  const userId = body.member?.user?.id || body.user?.id || '';
  if(body.guild_id !== GUILD_ID) return {ok:false, content:'Perintah /upload cuma bisa dipakai di server KRAMMZDEVLUA.'};
  if(!UPLOAD_ALLOWED_IDS.includes(userId)) return {ok:false, content:'Maaf, /upload khusus Krammz saja.'};
  const opt = n => (body.data?.options||[]).find(o=>o.name===n);
  const judul = String(opt('judul')?.value||'').replace(/\s+/g,' ').trim().slice(0,1000);
  const link = String(opt('link')?.value||'').trim();
  if(!judul) return {ok:false, content:'Judulnya wajib diisi. Contoh: /upload judul: MONET BARU link: https://contoh.com/file'};
  let url;
  try{ url = new URL(link); }catch{ return {ok:false, content:'Link-nya bukan URL yang valid. Isi URL lengkap, contoh: https://lku.to/xxxx'}; }
  if(!['http:','https:'].includes(url.protocol) || link.length>512) return {ok:false, content:'Link harus URL http/https yang valid (maks 512 karakter).'};
  const content = `# *${judul.replace(/\\/g,'\\\\').replace(/\*/g,'\\*')}*\nLINK DI BAWAH`;
  const payload = {
    content,
    allowed_mentions:{parse:[]},
    components:[{type:1, components:[
      {type:2, style:5, label:'LINK', url:link},
      {type:2, style:5, label:'SOSMED', url:'https://link-officialkrammz.vercel.app/'},
    ]}],
  };
  const fileOpt = opt('file');
  const att = fileOpt ? body.data?.resolved?.attachments?.[fileOpt.value] : null;
  let msg;
  if(att){
    if(Number(att.size||0) > UPLOAD_MAX_BYTES) return {ok:false, content:'File-nya kegedean buat diunggah ulang bot (maks 25 MB). Kecilin dulu atau posting tanpa file.'};
    let attUrl;
    try{ attUrl = new URL(att.url); }catch{ return {ok:false, content:'Lampiran file-nya tidak bisa dibaca, coba upload ulang.'}; }
    if(!['cdn.discordapp.com','media.discordapp.net'].includes(attUrl.hostname)) return {ok:false, content:'Lampiran file-nya tidak bisa dibaca, coba upload ulang.'};
    const fr = await fetch(att.url, {signal:AbortSignal.timeout(30000)});
    if(!fr.ok) return {ok:false, content:`Gagal ambil file lampiran (Discord ${fr.status}), coba lagi.`};
    const buf = Buffer.from(await fr.arrayBuffer());
    if(buf.length > UPLOAD_MAX_BYTES) return {ok:false, content:'File-nya kegedean buat diunggah ulang bot (maks 25 MB). Kecilin dulu atau posting tanpa file.'};
    const filename = String(att.filename||'file').split(/[\\/]/).pop().replace(/[^\w.\- ]+/g,'_').slice(0,100) || 'file';
    const form = new FormData();
    form.append('payload_json', JSON.stringify({...payload, attachments:[{id:0, filename}]}));
    form.append('files[0]', new Blob([buf], {type:att.content_type||'application/octet-stream'}), filename);
    const r = await fetch(`https://discord.com/api/v10/channels/${KRAMMZ_FILES_CHANNEL_ID}/messages`, {
      method:'POST', signal:AbortSignal.timeout(45000),
      headers:{Authorization:`Bot ${process.env.DISCORD_BOT_TOKEN||''}`},
      body:form,
    });
    if(!r.ok) return {ok:false, content:`Gagal posting ke krammz-files (Discord ${r.status}). Coba lagi nanti.`};
    msg = await r.json();
  } else {
    const r = await discord(`/channels/${KRAMMZ_FILES_CHANNEL_ID}/messages`, {method:'POST', body:JSON.stringify(payload)});
    if(!r.ok) return {ok:false, content:`Gagal posting ke krammz-files (Discord ${r.status}). Coba lagi nanti.`};
    msg = await r.json();
  }
  return {ok:true, messageId:msg.id, channelId:KRAMMZ_FILES_CHANNEL_ID,
    content:`✅ Sudah terposting di <#${KRAMMZ_FILES_CHANNEL_ID}>: https://discord.com/channels/${GUILD_ID}/${KRAMMZ_FILES_CHANNEL_ID}/${msg.id}`};
}

export async function setupTakeRoleOnly(){
  const {takeRole} = await findChannels();
  if(!takeRole) throw new Error('channel take-role tidak ketemu');
  const msg = await setupTakeRole(takeRole.id);
  const fresh = await dj(`/channels/${takeRole.id}/messages/${msg.id}`).catch(()=>null);
  const chan = await dj(`/channels/${takeRole.id}`).catch(()=>null);
  const ow = (chan?.permission_overwrites||[]).find(o=>o.id===GUILD_ID);
  return {channel:takeRole.name, messageId:msg?.id, permStatus:msg._permStatus||0,
    everyoneAllow:ow?.allow||null, everyoneDeny:ow?.deny||null,
    buttons:(fresh?.components||[]).flatMap(r=>(r.components||[]).map(c=>c.custom_id||c.label)),
    reactions:(fresh?.reactions||[]).map(r=>({emoji:r.emoji?.name, count:r.count, me:r.me}))};
}

// --- Ticket orderan: tombol CREATE TICKET di #open-ticket ---
export const OPEN_TICKET_CHANNEL_ID = process.env.KRAMMZ_OPEN_TICKET_CHANNEL_ID || '1587469731819032627';
const TICKET_ALLOW = String(1024 + 2048 + 65536); // View + Send + Read History
function ticketPayload(){
  return {
    embeds:[{title:'🎫 OPEN TICKET',
      description:'**JASA CREATE MONET PC/ANDRO DLL**\n\nOPEN TICKET DI BAWAH PENCET TOMBOL\n\n⚠️ Jangan salah gunakan',
      color:0x00c2ff, footer:{text:'krammzbot'}}],
    components:[{type:1, components:[{type:2, style:1, label:'CREATE TICKET', emoji:{name:'🎫'}, custom_id:'create_ticket'}]}],
    allowed_mentions:{parse:[]},
  };
}
export async function setupTicketOnly(){
  const chan = await dj(`/channels/${OPEN_TICKET_CHANNEL_ID}`);
  if(chan.guild_id && chan.guild_id !== GUILD_ID) throw new Error('channel open-ticket bukan di guild KRAMMZDEVLUA');
  const msgs = await dj(`/channels/${OPEN_TICKET_CHANNEL_ID}/messages?limit=50`);
  const mine = (msgs||[]).find(m=>m.author?.bot && (
    (m.components||[]).some(r=>(r.components||[]).some(c=>c.custom_id==='create_ticket')) ||
    (m.embeds||[]).some(e=>(e.title||'').includes('OPEN TICKET'))));
  const payload = ticketPayload();
  const msg = mine
    ? await dj(`/channels/${OPEN_TICKET_CHANNEL_ID}/messages/${mine.id}`, {method:'PATCH', body:JSON.stringify(payload)})
    : await dj(`/channels/${OPEN_TICKET_CHANNEL_ID}/messages`, {method:'POST', body:JSON.stringify(payload)});
  await storeSet('krammz:ticket:message', {channelId:OPEN_TICKET_CHANNEL_ID, messageId:msg.id});
  const fresh = await dj(`/channels/${OPEN_TICKET_CHANNEL_ID}/messages/${msg.id}`).catch(()=>null);
  return {channel:chan.name, channelId:OPEN_TICKET_CHANNEL_ID, messageId:msg.id, updated:Boolean(mine),
    buttons:(fresh?.components||[]).flatMap(r=>(r.components||[]).map(c=>({label:c.label, custom_id:c.custom_id}))),
    embedTitle:fresh?.embeds?.[0]?.title||null, embedDescription:fresh?.embeds?.[0]?.description||null};
}
export async function createTicket(user){
  const uid = user?.id;
  if(!uid) return {ok:false, status:0, message:'user tidak ketemu'};
  // Satu user satu ticket terbuka: cek catatan KV, lalu scan topic channel
  // sebagai cadangan kalau catatan hilang.
  const saved = await storeGet(`krammz:ticket:${uid}`);
  if(saved?.channelId && !saved.closed){
    const c = await discord(`/channels/${saved.channelId}`);
    if(c.ok) return {ok:true, existing:true, channelId:saved.channelId};
  }
  const chans = await dj(`/guilds/${GUILD_ID}/channels`);
  const marker = `ticket-owner:${uid}`;
  // Ticket lama yang sudah ditutup (!closeticket) tidak menghalangi ticket baru.
  const found = (chans||[]).find(c=>c.type===0 && (c.topic||'').includes(marker) && !(c.topic||'').includes('ticket-closed:'));
  if(found){
    await storeSet(`krammz:ticket:${uid}`, {channelId:found.id});
    return {ok:true, existing:true, channelId:found.id};
  }
  const guild = await dj(`/guilds/${GUILD_ID}`);
  const roles = await dj(`/guilds/${GUILD_ID}/roles`);
  const highRoles = (roles||[]).filter(r=>['KING','KING LUA','BOT MANAGER'].includes((r.name||'').toUpperCase()));
  const me = await dj('/users/@me').catch(()=>null);
  const openChan = (chans||[]).find(c=>c.id===OPEN_TICKET_CHANNEL_ID);
  const slug = String(user.username||'user').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,80) || 'user';
  const overwrites = [
    {id:GUILD_ID, type:0, allow:'0', deny:'1024'}, // @everyone tidak bisa lihat
    {id:uid, type:1, allow:TICKET_ALLOW, deny:'0'},
  ];
  if(guild.owner_id && guild.owner_id !== uid) overwrites.push({id:guild.owner_id, type:1, allow:TICKET_ALLOW, deny:'0'});
  for(const r of highRoles) overwrites.push({id:r.id, type:0, allow:TICKET_ALLOW, deny:'0'});
  if(me?.id && me.id !== uid) overwrites.push({id:me.id, type:1, allow:String(1024+2048+65536+16), deny:'0'});
  const body = {
    name:`ticket-${slug}`, type:0,
    topic:`Orderan jasa krammzlua | ${marker}`,
    permission_overwrites:overwrites,
  };
  if(openChan?.parent_id) body.parent_id = openChan.parent_id;
  const r = await discord(`/guilds/${GUILD_ID}/channels`, {method:'POST', body:JSON.stringify(body)});
  if(!r.ok){
    const err = await r.json().catch(()=>({}));
    return {ok:false, status:r.status, code:err.code||null, message:err.message||''};
  }
  const chan = await r.json();
  await storeSet(`krammz:ticket:${uid}`, {channelId:chan.id});
  const roleMentions = highRoles.map(x=>`<@&${x.id}>`).join(' ');
  await dj(`/channels/${chan.id}/messages`, {method:'POST', body:JSON.stringify({
    content:`Halo <@${uid}>, ticket orderan kamu sudah dibuat. Tulis kebutuhan jasanya di sini ya, nanti dibalas owner/admin. ${guild.owner_id && guild.owner_id!==uid ? `<@${guild.owner_id}>` : ''} ${roleMentions}`.trim(),
    allowed_mentions:{users:[uid, ...(guild.owner_id && guild.owner_id!==uid ? [guild.owner_id] : [])], roles:highRoles.map(x=>x.id)},
  })}).catch(()=>null);
  return {ok:true, existing:false, channelId:chan.id, channelName:chan.name};
}

// --- !closeticket: khusus dua akun Krammz, kunci ticket selesai transaksi ---
// Hanya akun utama (krammzajaaa) dan akun kedua (gheonzsamp). ID dicari live
// dari daftar member guild berdasarkan username persis, tidak ditebak dan
// tidak berdasarkan role: role tinggi lain tidak boleh menjalankan perintah ini.
const CLOSE_TICKET_USERNAMES = (process.env.KRAMMZ_CLOSE_TICKET_USERNAMES || 'krammzajaaa,gheonzsamp')
  .split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
export async function closeTicketAllowedUsers(membersCache){
  const members = membersCache || await dj(`/guilds/${GUILD_ID}/members?limit=1000`);
  const guild = await dj(`/guilds/${GUILD_ID}`).catch(()=>null);
  const found = [];
  for(const name of CLOSE_TICKET_USERNAMES){
    const m = (members||[]).find(x=>(x.user?.username||'').toLowerCase()===name);
    if(m) found.push({id:m.user.id, username:m.user.username,
      globalName:m.user.global_name||null, nick:m.nick||null,
      isGuildOwner: guild?.owner_id === m.user.id});
  }
  return found;
}
const TICKET_LOCKED_ALLOW = String(1024 + 65536); // View + Read History saja
// Send + Create Public/Private Threads + Send Messages in Threads.
const TICKET_LOCKED_DENY = String(2048 + 34359738368 + 68719476736 + 274877906944);
async function closeTicketChannel(chan, ownerUid, closer){
  // Pemilik ticket: tetap bisa lihat + baca riwayat, tidak bisa chat lagi.
  const lock = await discord(`/channels/${chan.id}/permissions/${ownerUid}`, {method:'PUT',
    body:JSON.stringify({type:1, allow:TICKET_LOCKED_ALLOW, deny:TICKET_LOCKED_DENY})});
  if(!lock.ok) return {ok:false, status:lock.status};
  // Akun yang menutup (owner/akun kedua) tetap bisa chat di channel terkunci.
  await discord(`/channels/${chan.id}/permissions/${closer.id}`, {method:'PUT',
    body:JSON.stringify({type:1, allow:TICKET_ALLOW, deny:'0'})}).catch(()=>null);
  const topic = `${chan.topic||''} | ticket-closed:${closer.id}:${Date.now()}`.slice(0,1024);
  await discord(`/channels/${chan.id}`, {method:'PATCH', body:JSON.stringify({topic})}).catch(()=>null);
  await storeSet(`krammz:ticket:${ownerUid}`, {channelId:chan.id, closed:true, closedBy:closer.id, closedAt:Date.now()});
  await dj(`/channels/${chan.id}/messages`, {method:'POST', body:JSON.stringify({
    content:'🔒 **Ticket ditutup.** Transaksi sudah selesai, channel ini dikunci dan tidak bisa dipakai chat lagi. Riwayat orderan tetap tersimpan di sini. Terima kasih sudah order di krammzlua 🙏',
    allowed_mentions:{parse:[]},
  })}).catch(()=>null);
  return {ok:true};
}
export async function scanCloseTicketCommands(membersCache, deadlineMs=12000){
  const started = Date.now();
  const allowed = await closeTicketAllowedUsers(membersCache);
  const allowedIds = new Set(allowed.map(u=>u.id));
  const chans = await dj(`/guilds/${GUILD_ID}/channels`);
  const tickets = (chans||[])
    .filter(c=>c.type===0 && (c.name||'').startsWith('ticket-')
      && (c.topic||'').includes('ticket-owner:')
      && !(c.topic||'').includes('ticket-closed:'))
    .sort((a,b)=>String(b.last_message_id||'0').localeCompare(String(a.last_message_id||'0'), undefined, {numeric:true}))
    .slice(0,10); // maksimal 10 channel ticket per poll
  const out = {allowedUsers:allowed, scanned:tickets.length, closed:0, closedChannels:[]};
  for(let i=0;i<tickets.length;i+=5){
    if(Date.now()-started > deadlineMs){ out.partial = tickets.length-i; break; }
    await Promise.all(tickets.slice(i,i+5).map(async chan=>{
      const ownerUid = ((chan.topic||'').match(/ticket-owner:(\d+)/)||[])[1];
      if(!ownerUid) return;
      const msgs = await dj(`/channels/${chan.id}/messages?limit=10`).catch(()=>[]);
      if(!msgs?.length) return;
      const lastKey = `krammz:ticket:close:last:${chan.id}`;
      const lastProcessed = await storeGet(lastKey);
      const fresh = msgs
        .filter(m=>!lastProcessed || BigInt(m.id) > BigInt(lastProcessed))
        .sort((a,b)=>BigInt(a.id) < BigInt(b.id) ? -1 : 1);
      let advanceTo = lastProcessed || null;
      for(const m of fresh){
        const isCommand = (m.content||'').trim() === '!closeticket';
        if(isCommand && allowedIds.has(m.author?.id)){
          const r = await closeTicketChannel(chan, ownerUid, m.author).catch(()=>({ok:false}));
          if(r.ok){ out.closed++; out.closedChannels.push(chan.id); advanceTo = m.id; break; }
          // Gagal mengunci: jangan majukan penanda, coba lagi poll berikutnya.
          if(advanceTo) await storeSet(lastKey, advanceTo);
          return;
        }
        // Pesan biasa / perintah dari akun lain: abaikan diam-diam.
        advanceTo = m.id;
      }
      if(advanceTo && advanceTo !== lastProcessed) await storeSet(lastKey, advanceTo);
    }));
  }
  return out;
}
export async function ticketDiag(){
  const allowedUsers = await closeTicketAllowedUsers(null);
  const chans = await dj(`/guilds/${GUILD_ID}/channels`);
  const tickets = (chans||[]).filter(c=>c.type===0 && (c.topic||'').includes('ticket-owner:'));
  return {allowedUsers,
    openTickets:tickets.filter(c=>!(c.topic||'').includes('ticket-closed:')).map(c=>({id:c.id, name:c.name})),
    closedTickets:tickets.filter(c=>(c.topic||'').includes('ticket-closed:')).map(c=>({id:c.id, name:c.name}))};
}

// --- Promo Krammz Market terjadwal di chatan-ngober (tiap 2 jam via poll) ---
export async function postMarketPromo(force){
  const chans = await dj(`/guilds/${GUILD_ID}/channels`);
  const chan = chans.find(c=>(c.type===0||c.type===5) && c.name.toLowerCase().includes('chatan-ngober'));
  if(!chan) throw new Error('channel chatan-ngober tidak ketemu');
  // Anti dobel/iseng: maksimal 1x per 110 menit (jadwalnya tiap 2 jam).
  const last = await storeGet('krammz:market-promo:last');
  if(!force && last && Date.now()-Number(last) < 110*60*1000){
    return {channel:chan.name, channelId:chan.id, skipped:'baru saja terkirim', lastAt:new Date(Number(last)).toISOString()};
  }
  const content = [
    '# *Krammz Market Menyediakan*',
    '',
    '*Jasa Yang Tersedia*',
    'jasa buat website mulai 5k+',
    'jasa buat logo qris : 3k',
    'Jasa buat logo bebas : mulai 1k+',
    'jual apk hd vidio/foto : 1k',
    'jasa buat sc bot wa : mulai 3k+',
    'jasa buat setup DC : dari 5k+',
    'jasa hdin foto : 500p',
    'jasa monetloander/moonloder : mulai 2k+',
    'jasa suntik sosmend : req',
    '',
    '*Open Suntik Saluran*',
    '100 pengikut : 4k',
    '200 pengikut : 8k',
    '300 pengikut : 12k',
    '400 pengikut : 17k',
    '500 pengikut : 20k',
    '',
    'Testimoni? ada banyak',
    'Pembayaran : qris & dana',
    '',
    'Minat? chat aja langsung',
    `<#${OPEN_TICKET_CHANNEL_ID}> channel nya`,
  ].join('\n');
  const payload = {
    content,
    allowed_mentions:{parse:[]},
    components:[{type:1, components:[
      {type:2, style:5, label:'SALURAN', url:'https://whatsapp.com/channel/0029Vb1emh39Gv7QRTZwp02u'},
    ]}],
  };
  const msg = await dj(`/channels/${chan.id}/messages`, {method:'POST', body:JSON.stringify(payload)});
  await storeSet('krammz:market-promo:last', Date.now());
  const fresh = await dj(`/channels/${chan.id}/messages/${msg.id}`).catch(()=>null);
  return {channel:chan.name, channelId:chan.id, messageId:msg.id,
    buttons:(fresh?.components||[]).flatMap(r=>(r.components||[]).map(c=>({label:c.label, style:c.style, url:c.url||null}))),
    contentOk: fresh ? fresh.content===content : null};
}

// --- /payment + !payment: foto QRIS + teks payment, khusus dua akun Krammz ---
// /payment instan lewat interaction. !payment dibaca polling (poll 5 menitan
// GitHub Actions) di channel ticket terbuka, chatan-ngober, dan open-ticket,
// jadi bisa ada jeda. Foto QRIS disimpan base64 di lib/payment-qris.js
// (byte persis file asli user, tidak diubah) dan diunggah ulang sebagai
// lampiran gambar tiap kali perintah dijalankan.
export const PAYMENT_ALLOWED_IDS = (process.env.KRAMMZ_PAYMENT_USER_IDS || '1152621179048296499,1380714420942147594')
  .split(',').map(x=>x.trim()).filter(Boolean);
export const PAYMENT_TEXT = [
  '# *PAYMENT KRAMMZLUA*',
  '*DANA : 085771271938 M/I*',
  'HANYA TERSEDIA PAYMENT DANA DAN QRIS.',
].join('\n');
export const PAYMENT_COMMAND = {
  name:'payment',
  description:'Kirim foto QRIS + teks payment (khusus Krammz)',
  dm_permission:false,
};
export async function registerPaymentCommand(){
  const appId = process.env.DISCORD_APPLICATION_ID || '1518200361880391702';
  const list = await dj(`/applications/${appId}/guilds/${GUILD_ID}/commands`);
  const existing = (list||[]).find(c=>c.name==='payment' && (c.type||1)===1);
  const cmd = existing
    ? await dj(`/applications/${appId}/guilds/${GUILD_ID}/commands/${existing.id}`, {method:'PATCH', body:JSON.stringify(PAYMENT_COMMAND)})
    : await dj(`/applications/${appId}/guilds/${GUILD_ID}/commands`, {method:'POST', body:JSON.stringify(PAYMENT_COMMAND)});
  const fresh = await dj(`/applications/${appId}/guilds/${GUILD_ID}/commands`);
  const found = (fresh||[]).find(c=>c.id===cmd.id) || cmd;
  return {commandId:found.id, name:found.name, guildId:GUILD_ID, updated:Boolean(existing),
    options:(found.options||[]).map(o=>({name:o.name, type:o.type, required:Boolean(o.required)}))};
}
export async function postPayment(channelId){
  const buf = Buffer.from(PAYMENT_QRIS_B64, 'base64');
  const filename = 'payment-qris-krammzlua.jpg';
  const form = new FormData();
  form.append('payload_json', JSON.stringify({
    content:PAYMENT_TEXT,
    allowed_mentions:{parse:[]},
    attachments:[{id:0, filename}],
  }));
  form.append('files[0]', new Blob([buf], {type:'image/jpeg'}), filename);
  const r = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages`, {
    method:'POST', signal:AbortSignal.timeout(45000),
    headers:{Authorization:`Bot ${process.env.DISCORD_BOT_TOKEN||''}`},
    body:form,
  });
  if(!r.ok) throw new Error(`Discord ${r.status} postPayment ${channelId}`);
  return r.json();
}
export async function handlePaymentCommand(body){
  const userId = body.member?.user?.id || body.user?.id || '';
  if(body.guild_id !== GUILD_ID) return {ok:false, content:'Perintah /payment cuma bisa dipakai di server KRAMMZDEVLUA.'};
  if(!PAYMENT_ALLOWED_IDS.includes(userId)) return {ok:false, content:'Maaf, /payment khusus Krammz saja.'};
  const channelId = body.channel_id || '';
  if(!channelId) return {ok:false, content:'Channel-nya tidak ketemu, coba lagi.'};
  const msg = await postPayment(channelId).catch(e=>null);
  if(!msg) return {ok:false, content:'Gagal kirim payment, coba lagi nanti.'};
  return {ok:true, messageId:msg.id, channelId,
    content:`✅ Payment sudah terkirim di <#${channelId}>: https://discord.com/channels/${GUILD_ID}/${channelId}/${msg.id}`};
}
export async function scanPaymentCommands(deadlineMs=10000){
  const started = Date.now();
  const allowedIds = new Set(PAYMENT_ALLOWED_IDS);
  const chans = await dj(`/guilds/${GUILD_ID}/channels`);
  const targets = (chans||[])
    .filter(c=>c.type===0 && (
      c.id === OPEN_TICKET_CHANNEL_ID
      || (c.name||'').toLowerCase().includes('chatan-ngober')
      || ((c.name||'').startsWith('ticket-')
        && (c.topic||'').includes('ticket-owner:')
        && !(c.topic||'').includes('ticket-closed:'))))
    .sort((a,b)=>String(b.last_message_id||'0').localeCompare(String(a.last_message_id||'0'), undefined, {numeric:true}))
    .slice(0,12); // maksimal 12 channel per poll
  const out = {scanned:targets.length, sent:0, sentChannels:[]};
  for(let i=0;i<targets.length;i+=5){
    if(Date.now()-started > deadlineMs){ out.partial = targets.length-i; break; }
    await Promise.all(targets.slice(i,i+5).map(async chan=>{
      const msgs = await dj(`/channels/${chan.id}/messages?limit=10`).catch(()=>[]);
      if(!msgs?.length) return;
      const lastKey = `krammz:payment:last:${chan.id}`;
      const lastProcessed = await storeGet(lastKey);
      const fresh = msgs
        .filter(m=>!lastProcessed || BigInt(m.id) > BigInt(lastProcessed))
        .sort((a,b)=>BigInt(a.id) < BigInt(b.id) ? -1 : 1);
      let advanceTo = lastProcessed || null;
      for(const m of fresh){
        const isCommand = (m.content||'').trim() === '!payment';
        // Poll pertama di channel ini (belum ada penanda): hanya perintah
        // 15 menit terakhir yang dijalankan, riwayat lama tidak dikirim ulang.
        const tooOldFirstScan = !lastProcessed && Date.parse(m.timestamp||'') < Date.now()-15*60*1000;
        if(isCommand && allowedIds.has(m.author?.id) && !tooOldFirstScan){
          const sent = await postPayment(chan.id).catch(()=>null);
          if(sent){ out.sent++; out.sentChannels.push(chan.id); advanceTo = m.id; continue; }
          // Gagal kirim: jangan majukan penanda, coba lagi poll berikutnya.
          if(advanceTo) await storeSet(lastKey, advanceTo);
          return;
        }
        // Pesan biasa / perintah dari akun lain: abaikan diam-diam.
        advanceTo = m.id;
      }
      if(advanceTo && advanceTo !== lastProcessed) await storeSet(lastKey, advanceTo);
    }));
  }
  return out;
}
