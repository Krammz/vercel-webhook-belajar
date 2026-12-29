// Polling endpoint: welcome member baru + reaction-role PGS.
// Dipanggil cron GitHub Actions tiap 5 menit. Idempotent + cooldown 60 detik.
// ?setup=1 = pasang welcome intro, pesan TAKE ROLE (tombol+react), anti-thread.
import { poll, setupAll, testWelcome, diagRoles, setupLinkOfficial, setupTakeRoleOnly, setupTicketOnly, ticketDiag, postKrammzFiles, postBakarKrammzFiles, postMarketPromo, postIgnoreAmmoKrammzFiles, registerUploadCommand, registerPaymentCommand } from '../lib/discord-features.js';
export const maxDuration = 60;
let lastRun = 0;
export default async function handler(req, res){
  if(!process.env.DISCORD_BOT_TOKEN) return res.status(500).json({ok:false,error:'DISCORD_BOT_TOKEN belum diisi'});
  const setup = req.query?.setup === '1';
  const setupTake = req.query?.setup === 'take';
  const setupTicket = req.query?.setup === 'ticket';
  const ticketdiag = req.query?.ticketdiag === '1';
  const test = req.query?.testwelcome === '1';
  const diag = req.query?.diag === '1';
  const link = req.query?.linkofficial === '1';
  const troll = req.query?.posttroll === '1';
  const bakar = req.query?.postbakar === '1';
  const marketPromo = req.query?.setup === 'market-promo';
  const ignoreAmmo = req.query?.postignoreammo === '1';
  const setupUpload = req.query?.setup === 'upload';
  const setupPayment = req.query?.setup === 'payment';
  if(!setup && !setupTake && !setupTicket && !ticketdiag && !test && !diag && !link && !troll && !bakar && !marketPromo && !ignoreAmmo && !setupUpload && !setupPayment && Date.now()-lastRun < 60000) return res.status(200).json({ok:true,skipped:'cooldown'});
  lastRun = Date.now();
  try{
    const result = setupPayment ? await registerPaymentCommand() : setupUpload ? await registerUploadCommand() : ignoreAmmo ? await postIgnoreAmmoKrammzFiles() : marketPromo ? await postMarketPromo(req.query?.force === '1') : bakar ? await postBakarKrammzFiles(req.query?.video) : troll ? await postKrammzFiles(req.query?.video) : diag ? await diagRoles() : test ? await testWelcome(req.query?.user) : link ? await setupLinkOfficial(req.query?.tiktok) : ticketdiag ? await ticketDiag() : setupTicket ? await setupTicketOnly() : setupTake ? await setupTakeRoleOnly() : setup ? await setupAll() : await poll();
    return res.status(200).json({ok:true, setup, result});
  }catch(e){ return res.status(500).json({ok:false,error:String(e.message||e)}); }
}
