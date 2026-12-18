// Gambar welcome dinamis: foto Mikey 16:10 + teks WELCOME besar +
// @username Discord member yang baru masuk, di posisi garis hijau.
// Dipakai sebagai image embed welcome: /api/welcome-image?user=<username>
import { ImageResponse } from '@vercel/og';
import { MIKEY_BG } from '../lib/mikey-bg.js';
import { WELCOME_FONT } from '../lib/welcome-font.js';

const fontData = Uint8Array.from(atob(WELCOME_FONT), (c) => c.charCodeAt(0)).buffer;

export const config = { runtime: 'edge' };

const h = (type, props) => ({ type, props });
const outline = [
  '4px 0 0 #000', '-4px 0 0 #000', '0 4px 0 #000', '0 -4px 0 #000',
  '3px 3px 0 #000', '-3px 3px 0 #000', '3px -3px 0 #000', '-3px -3px 0 #000',
  '0 6px 18px rgba(0,0,0,0.55)',
].join(', ');

export default function handler(req) {
  const user = (new URL(req.url).searchParams.get('user') || 'user').slice(0, 32);
  const name = '@' + user;
  const nameSize = name.length <= 14 ? 84 : name.length <= 22 ? 64 : 50;
  return new ImageResponse(
    h('div', {
      style: {
        width: '100%', height: '100%', display: 'flex', position: 'relative',
        flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end',
        paddingBottom: 64, fontFamily: 'WelcomeSerif',
      },
      children: [
        h('img', {
          src: 'data:image/jpeg;base64,' + MIKEY_BG,
          width: 1600, height: 1000,
          style: { position: 'absolute', top: 0, left: 0, width: 1600, height: 1000 },
        }),
        h('div', {
          style: {
            display: 'flex', color: '#fff', fontSize: 176, fontWeight: 900,
            letterSpacing: 6, lineHeight: 1, textShadow: outline,
          },
          children: 'WELCOME',
        }),
        h('div', {
          style: {
            display: 'flex', color: '#fff', fontSize: nameSize, fontWeight: 800,
            lineHeight: 1.15, marginTop: 18, textShadow: outline,
          },
          children: name,
        }),
      ],
    }),
    {
      width: 1600, height: 1000,
      headers: { 'Cache-Control': 'public, max-age=86400, s-maxage=86400' },
      fonts: [{ name: 'WelcomeSerif', data: fontData, weight: 700, style: 'normal' }],
    },
  );
}
