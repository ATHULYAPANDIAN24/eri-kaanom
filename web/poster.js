/* A "missing" poster for one lake: 1080 x 1350, the size WhatsApp shows whole. Drawn on the phone, nothing is uploaded.
   In the language you read, with nothing added. */
import { $, h, tongue, fill } from './ui.js';
import { cut } from './photos.js';

const W = 1080, H = 1350, INK = '#101010', BOARD = '#ffd21f', RED = '#b8240c', FONT = 'Anek, "Noto Sans Tamil", sans-serif';

/* Largest size at which the text fits on one line; long names break into two. Gives back the last baseline. */
function line(g, words, y, size, weight, stretch = 'normal', most = W - 130) {
  const set = () => { g.font = `${weight} ${size}px ${FONT}`; g.fontStretch = stretch; };
  set();
  while (g.measureText(words).width > most && size > 44) { size--; set(); }
  if (g.measureText(words).width <= most) { g.fillText(words, W / 2, y); return y; }
  const all = words.split(' '), half = Math.ceil(all.length / 2);
  g.fillText(all.slice(0, half).join(' '), W / 2, y);
  g.fillText(all.slice(half).join(' '), W / 2, y + size * 1.08);
  return y + size * 1.08;
}

export async function draw({ name, story, then, now, box, outline, link, whole }) {
  const canvas = h('canvas', { width: W, height: H }), g = canvas.getContext('2d'), t = tongue.t, c = tongue.code;
  if (document.fonts) await Promise.all([document.fonts.load('800 60px Anek', 'காண'), document.fonts.load('800 60px Anek', 'Lake')]).catch(() => {});
  g.fillStyle = BOARD; g.fillRect(0, 0, W, H);
  g.strokeStyle = INK; g.lineWidth = 16; g.strokeRect(26, 26, W - 52, H - 52);
  g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  line(g, whole ? t.posterTop : t.posterPart, c === 'ta' ? 232 : 272, c === 'ta' ? 170 : 290, 800, 'extra-condensed');

  const side = 480, top = 330, left = [W / 2 - side - 7, W / 2 + 7];
  for (const [i, day] of [then, now].entries()) {
    const view = h('canvas', { width: side, height: side });
    await cut(view, day, box, outline);
    g.fillStyle = INK; g.fillRect(left[i] - 6, top - 6, side + 12, side + 12);
    g.drawImage(view, left[i], top);
    const word = i ? t.posterNow : fill(t.posterThen, { y: day.slice(0, 4) });
    g.font = `700 38px ${FONT}`; g.fontStretch = 'normal';
    g.fillStyle = INK; g.fillRect(left[i], top + side - 58, g.measureText(word).width + 36, 58);
    g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText(word, left[i] + 18, top + side - 17); g.textAlign = 'center';
  }

  g.fillStyle = INK;
  const y = line(g, name(c), 946, 96, 800, 'condensed');
  g.fillStyle = RED;
  line(g, story(c), y + 100, 62, 750, 'semi-condensed');
  g.fillStyle = INK; g.fillRect(34, H - 176, W - 68, 142);
  g.fillStyle = '#fff';
  if (link) { line(g, t.posterEnd, H - 118, 46, 700); g.fillStyle = BOARD; line(g, link, H - 62, 42, 700); } else line(g, t.posterEnd, H - 88, 50, 700);
  return canvas;
}

export async function showPoster(p) {
  const sheet = $('sheet'), t = tongue.t, site = /github\.io$|cloudfront\.net$/.test(location.hostname) ? (location.host + location.pathname).replace(/\/$/, '') : '';
  sheet.replaceChildren(h('p', null, t.posterWait));
  sheet.showModal();
  const canvas = await draw({ ...p, link: site }), blob = await new Promise(done => { try { canvas.toBlob(done, 'image/jpeg', .9); } catch { done(null); } });
  const file = blob && new File([blob], 'eri-kaanom.jpg', { type: 'image/jpeg' }), can = file && navigator.canShare && navigator.canShare({ files: [file] });
  sheet.replaceChildren(blob ? h('img', { src: URL.createObjectURL(blob), alt: `${p.whole ? t.posterTop : t.posterPart}: ${p.name(tongue.code)}` }) : canvas, h('p', null, t.posterHold), h('div', { className: 'row' },
    can && h('button', { type: 'button', className: 'loud', onclick: () => navigator.share({ files: [file] }).catch(() => {}) }, t.share), h('button', { type: 'button', onclick: () => sheet.close() }, t.close2)));
}
