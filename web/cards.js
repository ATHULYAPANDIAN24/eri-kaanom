/* The answer: one card for a lake, a patch of lost ground, any spot you tap, the new spots, and the map itself. */
import { $, h, svg, icon, tongue, fill, ha, date, month, upper, metres, nameOf, inText, builtShare, called, memory, once, wide as beside, column } from './ui.js';
import { world, merc, run, ease } from './world.js';
import { cut, lines } from './photos.js';
import { showPoster } from './poster.js';
import { showLetter } from './letter.js';

let D;
export const use = data => { D = data; };
const loud = { missing: 'bad', shrinking: 'warn', partly: 'warn', here: 'good', small: '' };

/* ---- pieces ---- */
const board = (name, under) => h('h1', { className: 'board', tabIndex: -1 }, name, under && h('small', null, under));
const line = (words, cls = '') => h('p', { className: cls }, words);
export const link = (words, href, cls = 'btn', mark) => h('a', { className: cls, href, ...(href[0] === '#' ? {} : { target: '_blank', rel: 'noopener' }) }, mark && icon(mark), words);
export const button = (words, onclick, cls = '', mark) => h('button', { type: 'button', className: cls, onclick }, mark && icon(mark), words);

/* "Missing. 92% of it is hard ground today." The first words are the answer, so they are set large. */
function say(sentence, tone) {
  const [, first, rest] = /^(.{2,26}?[.!?])\s+(.+)$/s.exec(sentence) || [null, sentence, ''];
  return h('p', { className: `say ${tone}` }, h('b', { className: first.length > 9 ? 'long' : '' }, first), ' ', rest);
}

const facts = (...rows) => h('dl', { className: 'facts' }, rows.filter(Boolean).map(([k, v, more]) => h('div', null, h('dt', null, k), h('dd', null, v, more && h('small', null, more)))));

/* The lake's own outline as a glass: the water stands so high that the blue part is the measured share. */
let glasses = 0;
function vessel(l) {
  const w = l.water, t = tongue.t, [x0, y0] = merc(l.box[0], l.box[3]), [x1, y1] = merc(l.box[2], l.box[1]), k = 112 / Math.max(x1 - x0, y1 - y0), id = `glass-${++glasses}`;
  const at = ([lon, lat]) => { const [x, y] = merc(lon, lat); return `${(60 + (x - (x0 + x1) / 2) * k).toFixed(1)} ${(60 + (y - (y0 + y1) / 2) * k).toFixed(1)}`; };
  const path = lines(D.outline.get(l.id)).map(r => `M${r.map(at).join('L')}Z`).join('');
  const wave = (high, cls) => svg('path', { class: cls, d: `M-120 0${`q15 ${-high} 30 0t30 0t30 0t30 0`.repeat(3)}V140H-120Z` });
  const level = svg('g', { class: 'level', style: 'transform:translateY(124px)' }, wave(4, 'w1'), wave(3, 'w2'));
  const n = h('b', null, '0%');
  requestAnimationFrame(() => requestAnimationFrame(() => { level.style.transform = `translateY(${waterline(path, w.share / 100)}px)`; }));
  run(1900, v => { n.textContent = `${Math.round(w.share * v)}%`; }, null, ease.out);
  return h('div', { className: 'vessel' }, svg('svg', { viewBox: '0 0 120 120', 'aria-hidden': 'true' }, svg('clipPath', { id }, svg('path', { d: path, 'clip-rule': 'evenodd' })),
    svg('path', { class: 'shape', d: path, 'fill-rule': 'evenodd' }), svg('g', { 'clip-path': `url(#${id})` }, level)),
  h('div', null, n, h('p', null, fill(t.water, { day: date(w.day) })), line(w.usual == null ? t.noUsual : fill(t.usual, { month: date(w.day, { month: 'long' }), n: w.usual }), 'note')));
}
function waterline(path, share) {
  const c = h('canvas', { width: 120, height: 120 }), g = c.getContext('2d', { willReadFrequently: true });
  g.fill(new Path2D(path), 'evenodd');
  const a = g.getImageData(0, 0, 120, 120).data, row = new Float64Array(120);
  for (let i = 0; i < 14400; i++) row[Math.floor(i / 120)] += a[4 * i + 3];
  let left = share * row.reduce((x, y) => x + y, 0), y = 120;
  while (y > 0 && left > 0) left -= row[--y];
  return share <= 0 ? 126 : y;
}

/* Two photos of the same ground in one frame. Drag the yellow line. */
function slider(box, outline) {
  const [then, now] = [D.status.photos[0], D.status.photos.at(-1)], t = tongue.t, wide = Math.min(900, Math.round(Math.min(560, innerWidth) * (devicePixelRatio || 1)));
  const [a, b] = [then, now].map(day => { const c = h('canvas', { width: wide, height: Math.round(wide * .86), role: 'img', 'aria-label': fill(t.photoOf, { day: date(day) }) }); cut(c, day, box, outline); return c; });
  const range = h('input', { type: 'range', min: 0, max: 100, value: 50, 'aria-label': fill(t.drag, { a: month(then), b: month(now) }), oninput: () => { stop(); set(range.value); } });
  const frame = h('div', { className: 'slide' }, a, b, h('i'), h('span', null, month(then)), h('span', null, month(now)), range), set = v => frame.style.setProperty('--x', `${v}%`);
  const stop = run(1700, k => set(96 - 46 * k), null, ease.inOut);
  return frame;
}

/* `fresh`: what turned hard this season, for the letter to the government. Not for older ground: families may have lived there for years. */
function actions(lat, lon, words, poster, fresh = []) {
  const t = tongue.t, status = h('p', { className: 'note', role: 'status' });
  const share = button(t.share, async () => {
    const url = location.href;
    try { if (navigator.share) return await navigator.share({ title: t.name, text: words[0], url }); } catch (e) { if (e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(url); status.textContent = t.copied; } catch { status.textContent = t.copyFail + url; }
  }, '', 'share');
  return [h('div', { className: 'do' },
    link(t.go, `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`, 'btn loud', 'go'),
    link(t.sharp, `https://www.google.com/maps/@?api=1&map_action=map&center=${lat},${lon}&zoom=17&basemap=satellite`, 'btn', 'sharp'),
    share, poster && button(t.poster, () => showPoster(poster), '', 'poster'), Voice.button(words),
    fresh.length > 0 && button(t.letter.title, () => showLetter(D.byId.get(fresh[0].lake), fresh, D.proof.total), 'wide', 'letter')), status];
}

export const Voice = {
  button(words) {
    if (!window.speechSynthesis) return null;
    const { listen, quiet } = tongue.t, b = button(listen, () => {
      if (speechSynthesis.speaking) { speechSynthesis.cancel(); b.lastChild.data = listen; return; }
      const u = new SpeechSynthesisUtterance(words.map(w => w.replace(/[.\s]+$/, '')).join('. '));
      u.lang = tongue.code === 'ta' ? 'ta-IN' : 'en-IN'; u.rate = .95;
      u.onend = u.onerror = () => { b.lastChild.data = listen; };
      b.lastChild.data = quiet;
      speechSynthesis.speak(u);
    }, '', 'listen');
    return b;
  },
  hush() { if (window.speechSynthesis) speechSynthesis.cancel(); },
};

/* E-mail alerts for one lake. Only shown where the AWS part is running (web/config.json names its address). */
function follow(l) {
  if (!D.api) return null;
  const t = tongue.t, status = h('p', { className: 'note', role: 'status' }, t.followAsk), box = h('input', { id: 'email', type: 'email', required: true, autocomplete: 'email', maxLength: 200, 'aria-label': t.email, placeholder: t.email });
  return h('form', { className: 'follow', onsubmit: async e => {
    e.preventDefault();
    try {
      const r = await fetch(`${D.api}/follow`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: box.value, lake: l.id }) });
      status.textContent = (await r.json()).say;
      if (r.ok) box.value = '';
    } catch { status.textContent = t.followFail; }
  } }, h('h3', null, t.follow), h('div', null, box, h('button', { type: 'submit', className: 'loud' }, t.send)), status);
}

/* Share of one lake under water, by month. One line, so no legend: the month under your finger is written above it. */
function chart(l) {
  const { months, lakes } = D.water, values = lakes[l.id], t = tongue.t, have = (values || []).map((v, i) => [i, v]).filter(p => p[1] != null);
  if (have.length < 12 || Math.max(...have.map(p => p[1])) < 10) return null;
  const wide = Math.round(Math.min(560, beside() ? column() - 42 : innerWidth - 40)), high = 150, right = wide - 44, low = high - 24, x = i => 3 + (right - 10) * i / (months.length - 1), y = v => 10 + (low - 10) * (1 - v / 100);
  let path = '', before = -9;
  for (const [i, v] of have) { path += `${i - before > 4 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; before = i; }
  const [end, share] = have.at(-1), mark = svg('line', { class: 'mark', y1: 10, y2: low, visibility: 'hidden' }), dot = svg('circle', { class: 'dot', cx: x(end), cy: y(share), r: 5.5 });
  const box = svg('svg', { viewBox: `0 0 ${wide} ${high}`, class: 'chart', role: 'img', 'aria-label': fill(t.chartSay, { name: nameOf(l), n: share }) },
    [0, 50, 100].flatMap(v => [svg('line', { x1: 0, x2: right, y1: y(v), y2: y(v) }), svg('text', { x: right + 7, y: y(v) + 5 }, `${v}%`)]),
    months.map((m, i) => m.endsWith('-01') && (+m.slice(0, 4) - 2017) % 3 === 0 && svg('text', { x: x(i), y: high - 4 }, m.slice(0, 4))), svg('path', { d: path, pathLength: 1 }), mark, dot);
  const read = i => `${month(`${months[i]}-15`)}: ${values[i]}%`, out = h('span', { className: 'read' }, read(end));
  box.addEventListener('pointermove', e => {
    const at = (e.clientX - box.getBoundingClientRect().left) * wide / box.getBoundingClientRect().width, [i, v] = have.reduce((a, b) => Math.abs(x(b[0]) - at) < Math.abs(x(a[0]) - at) ? b : a);
    mark.setAttribute('x1', x(i)); mark.setAttribute('x2', x(i)); mark.setAttribute('visibility', 'visible'); dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(v)); out.textContent = read(i);
  });
  box.addEventListener('pointerleave', () => { mark.setAttribute('visibility', 'hidden'); dot.setAttribute('cx', x(end)); dot.setAttribute('cy', y(share)); out.textContent = read(end); });
  return h('figure', { className: 'plot' }, h('figcaption', null, h('span', null, t.chart), out), box);
}

/* Five things to check before paying. The ticks stay on the phone. */
export function checks(where) {
  const t = tongue.t, ticks = (memory.get('checks') || '00000').split(''), out = h('p', { className: 'done', role: 'status' }), tell = () => { const n = ticks.filter(x => x === '1').length; out.textContent = n ? fill(t.ticked, { n }) : ''; };
  const words = WORDS.ta.before[2][1].replace(/\.$/, '');
  tell();
  return [h('ol', { className: 'checks' }, t.before.map(([a, b], i) => {
    const box = h('input', { type: 'checkbox', id: `${where}-${i}`, checked: ticks[i] === '1', onchange: () => { ticks[i] = box.checked ? '1' : '0'; memory.set('checks', ticks.join('')); tell(); } }), p = h('p');
    p.innerHTML = b;                                                                       // our own sentences from words.js
    return h('li', null, h('label', null, box, h('strong', null, h('span', null, a)), p, i === 2 && tongue.code === 'en' && h('span', { className: 'script', lang: 'ta' }, h('span', { lang: 'en' }, t.script.split('{words}')[0]), words)));
  })), out];
}

/* ---- the cards: each gives back the pieces, top to bottom ---- */
const posterOf = (l, lost, then) => ({ whole: called(l) === 'missing', name: c => nameOf(l, c), box: l.box, outline: D.outline.get(l.id), then, now: D.status.photos.at(-1),
  story: c => l.status !== 'shrinking' ? fill(WORDS[c].posterBuilt, { n: builtShare(l) }) : fill(WORDS[c].posterLost, { n: ha(lost) }) });
const all = () => h('div', { className: 'row' }, link(tongue.t.all931, '#map'), link(tongue.t.toStory, '#home'));

const freshIn = l => D.spots.map(f => f.properties).filter(p => p.kind === 'new' && p.lake === l.id);

export function lakeCard(l) {
  const t = tongue.t, bad = ['missing', 'shrinking', 'partly'].includes(l.status), gone = l.lost + l.new, state = fill(t.status[called(l)], { n: builtShare(l) });
  const under = l[tongue.code] ? fill(t.unnamed, { kind: t.kinds[l.kind], near: tongue.code === 'ta' ? l.near_ta || l.near : l.near }) : null;
  return [board(nameOf(l), under), say(state, loud[l.status]), slider(l.box, D.outline.get(l.id)),
    ...actions(l.lat, l.lon, [nameOf(l), state, ...(gone ? [`${t.lost}: ${fill(t.ha, { n: ha(gone) })}`] : [])], bad && posterOf(l, gone, D.status.photos[0]), freshIn(l)),
    facts([t.size, fill(t.ha, { n: ha(l.ha) })], l.status !== 'small' && [t.built, `${builtShare(l)}%`], l.lost && [t.lost, fill(t.ha, { n: ha(l.lost) })], l.new && [t.fresh, fill(t.ha, { n: ha(l.new) })],
      [t.homes, fill(t.homesIs, { a: l.homes[0].toLocaleString('en-IN'), b: l.homes.at(-1).toLocaleString('en-IN') })]),
    l.water && vessel(l), chart(l), bad && line(t.fair, 'note'), follow(l), all()];
}

const shot = p => h('span', { className: 'pic' }, h('img', { src: `photos/spots/${p.no}-${p.photo.join('-')}.webp`, alt: `${month(p.photo[0])} / ${month(p.photo[1])}`, loading: 'lazy', width: 604, height: 300 }),
  h('i', null, month(p.photo[0])), h('i', null, month(p.photo[1])));

export function spotCard({ properties: p, geometry }) {
  const t = tongue.t, l = D.byId.get(p.lake), sentence = fill(p.kind === 'new' ? t.spotNew : t.spotLost, { n: ha(p.ha) });
  const witness = p.witness >= 50 ? t.witness2 : p.kind === 'new' ? fill(t.witness1, { year: D.proof.land_map + 1 }) : t.witness1b;
  const lons = lines(geometry).flat().map(c => c[0]), lats = lines(geometry).flat().map(c => c[1]), since = p.kind === 'new' ? p.photo[0].slice(0, 4) : '2018';
  return [board(nameOf(l)), say(sentence, 'bad'), shot(p), line(witness), line(t.fair, 'note'),
    ...actions(p.lat, p.lon, [nameOf(l), sentence, witness], { whole: called(l) === 'missing', name: c => nameOf(l, c), outline: geometry, then: p.photo[0], now: p.photo[1],
      box: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)], story: c => fill(WORDS[c].posterLost, { n: ha(p.ha) }).replace('2018', since) }, p.kind === 'new' ? [p] : []),
    h('div', { className: 'row' }, link(fill(t.whole, { kind: tongue.code === 'en' ? l.kind : t.kinds[l.kind] }), `#lake-${l.id}`), link(t.all931, '#map'))];
}

/* The lakes around a spot: how many are left says more than one answer. The six nearest, and every one that lost ground. */
const losing = l => l.status === 'shrinking' || l.status === 'partly';
function around(lakes) {
  const t = tongue.t, words = { missing: t.legend.missing, here: t.legend.here, ...t.words };
  if (!lakes.length) return null;
  return h('div', { className: 'around' }, h('h2', null, t.around), h('ul', null, lakes.filter(([, l], i) => i < 6 || l.status === 'missing' || losing(l)).map(([m, l]) => h('li', null, h('a', { href: `#lake-${l.id}` }, h('b', null, nameOf(l)), h('span', { className: loud[l.status] }, words[called(l)]), h('small', null, m ? fill(t.far, { m: metres(m) }) : fill(t.ha, { n: ha(l.ha) })))))));
}

const oldGround = once(async () => {
  const picture = new Image();
  picture.src = 'data/ground.png';
  await picture.decode();
  const c = h('canvas', { width: picture.width, height: picture.height }), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(picture, 0, 0);
  return g.getImageData(0, 0, c.width, c.height).data;
});

export const warm = oldGround;

/* A small ring around one spot, for the photos. */
export const dot = (lat, lon, r = .00019) => ({ type: 'Polygon', coordinates: [Array.from({ length: 25 }, (_, i) => [lon + r * Math.cos(i * Math.PI / 12), lat + r * Math.sin(i * Math.PI / 12)])] });

/* Any spot on the map. `asked`: what was typed or tapped, if it was this spot. */
export async function placeCard(lat, lon, asked) {
  const t = tongue.t, ta = tongue.code === 'ta', seen = Check.waterSeen(lat, lon, D.frame, await oldGround()), near = Check.nearestLake(lat, lon, D.lakes, id => D.outline.get(id));
  const answer = Check.verdict(seen, near), lake = near && inText(near.lake), m = near && metres(near.metres), within = Check.lakesWithin(lat, lon, D.lakes, id => D.outline.get(id));
  /* A street or an area is bigger than the one spot in its middle. "No lake here" would calm a family for no reason, so say what happened around it. */
  const gone = within.filter(([, l]) => l.status === 'missing'), [lost, lostWords] = gone.length ? [gone, t.mostlyNear] : [within.filter(([, l]) => losing(l)), t.partlyNear], careful = answer === 'none' && asked?.name && lost.length > 0;
  const area = D.areas.reduce((a, b) => (b[2] - lat) ** 2 + (b[3] - lon) ** 2 < (a[2] - lat) ** 2 + (a[3] - lon) ** 2 ? b : a), areaName = ta ? area[1] || area[0] : area[0];
  const sentence = careful ? fill(lostWords[+(lost.length > 1)], { n: lost.length }) : { inside: fill(t.inside, { lake }), water: t.seen, close: fill(t.close, { lake: lake && upper(lake), m }), none: t.clear }[answer];
  const detail = [answer === 'water' && fill(t.seenMore, { n: seen }), answer !== 'water' && seen >= 5 && fill(t.seenAlso, { n: seen }), answer === 'none' && t.clearMore,
    near && answer !== 'inside' && answer !== 'close' && fill(t.nearest, { lake, m })].filter(Boolean);
  const d = .0042;
  const title = asked?.name ? (ta && asked.ta) || asked.name : asked?.me ? t.here2 : t.tapped, by = asked?.near && !ta ? asked.near : areaName, list = h('div', { className: 'before', hidden: true });
  const ask = button(t.ask, () => { ask.remove(); list.hidden = false; list.scrollIntoView({ behavior: world.calm ? 'auto' : 'smooth', block: 'start' }); }, 'loud', 'tick');
  list.append(h('h2', null, t.beforeTitle), ...checks('card'));
  return [board(title, title.includes(by) ? null : fill(t.nearBy, { near: by })), say(sentence, careful ? 'warn' : { inside: 'bad', water: 'bad', close: 'warn', none: 'good' }[answer]),
    h('div', { className: 'row' }, ask, careful ? link(fill(t.seeLake, { lake: inText(lost[0][1]) }), `#lake-${lost[0][1].id}`) : near && answer !== 'none' && link(fill(t.seeLake, { lake }), `#lake-${near.lake.id}`)),
    asked?.name && line(t.middle, 'note'), careful && around(within), ...detail.map(x => line(x)), !careful && around(within), slider([lon - d, lat - d, lon + d, lat + d], dot(lat, lon)), list, ...actions(lat, lon, [title, sentence, ...detail]), line(t.beforeNote, 'note'), all()];
}

export function mapCard() {
  const t = tongue.t, s = D.status.totals, worst = D.lakes.filter(l => l.status === 'shrinking' || l.status === 'missing').sort((a, b) => b.lost + b.new - a.lost - a.new).slice(0, 6), key = (c, words) => h('li', null, h('i', { style: `--c:${c}` }), words);
  return [h('h1', { className: 'board', tabIndex: -1 }, t.homeTitle), line(fill(t.homeMap, { n: s.places })),
    h('ul', { className: 'key' }, key('#ff6a45', t.legend.missing), key('#ffc24d', t.legend.shrinking), key('#43d3e6', t.legend.here), key('#d8401f', t.legend.patch)),
    h('div', { className: 'row' }, link(fill(t.homeNew, { n: s.new_places }), '#new', 'btn loud'), link(t.toStory, '#home')),
    h('h2', null, t.most), h('ul', { className: 'list' }, worst.map(l => {
      const p = D.spots.filter(f => f.properties.lake === l.id).sort((a, b) => b.properties.ha - a.properties.ha)[0];
      return h('li', null, link([p && shot(p.properties), h('span', { className: 't' }, h('b', null, nameOf(l)), h('em', null, fill(t.ha, { n: ha(l.lost + l.new) })))], `#lake-${l.id}`, ''));
    }))];
}

export function newCard() {
  const t = tongue.t, list = D.spots.filter(f => f.properties.kind === 'new').map(f => f.properties).sort((a, b) => b.ha - a.ha);
  return [h('h1', { className: 'board', tabIndex: -1 }, t.newTitle), line(fill(t.newSay, { n: list.length })), line(t.fair, 'note'),
    h('ul', { className: 'list' }, list.map(p => h('li', null, link([shot(p), h('span', { className: 't' }, h('b', null, nameOf(D.byId.get(p.lake))), h('em', null, fill(t.ha, { n: ha(p.ha) })))], `#spot-${p.no}`, '')))), all()];
}
