/* Puts the page together: loads the data, answers what you type or tap, and moves between the story and the map.
   Addresses: #map, #new, #lake-12, #spot-7, #at-1293450-8021230. Anything else is the story.
   A letter names a spot with its ground, #spot-7-1293450-8021230: once that number is gone, or means another place, the ground itself is shown. */
import { $, h, icon, tongue, fill, ha, date, month, nameOf, memory, load, once, wide, column } from './ui.js';
import { world, covers, clamp, mix, ease, run, FIRST, NOW } from './world.js';
import { Sky, bring, raise, aim, glide } from './stage.js';
import { Story, shareAt } from './story.js';
import { cut } from './photos.js';
import { use, warm, lakeCard, spotCard, placeCard, mapCard, newCard, checks, dot, Voice } from './cards.js';

const page = document.documentElement;
let D = null, asked = null, turn = 0, skip = null, chosen = null, playing = false, keep = false;
page.classList.add('js');
world.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---- moving between the story and the map ---- */
const exploring = () => page.classList.contains('explore');

/* The search box is the same one everywhere: it glides from the opening into the top line and back. */
function carry(move) {
  const box = $('find'), a = box.getBoundingClientRect();
  move();
  const b = box.getBoundingClientRect();
  if (!world.calm && a.width && b.width) box.animate([{ transform: `translate(${clamp(a.left - b.left, -innerWidth, innerWidth)}px,${clamp(a.top - b.top, -innerHeight, innerHeight)}px)` }, { transform: 'none' }], { duration: 620, easing: 'cubic-bezier(.2,.75,.15,1)' });
}
function enter() {
  if (exploring()) return;
  carry(() => { page.classList.remove('seek'); page.classList.replace('story', 'explore'); $('bar').append($('find')); });
  if (D) Story.leave();
  Object.assign(aim, { stars: 1, red: 1, heat: 1.1, beams: 0, spot: 1, lights: 0 });        // no traffic here: every dot on the map means something
  world.sweep.on = 0;
  setYear(NOW);
  Sky.mode('explore');
}
function leave() {
  if (!exploring()) return;
  play(false);
  carry(() => { page.classList.replace('explore', 'story'); $('slot').append($('find')); });
  $('q').value = '';
  $('card').replaceChildren();
  Sky.mode('story'); Sky.pin(null); past(false);
  if (page.classList.contains('flat')) $('sky').replaceChildren();
  if (D) Story.back();
}

/* Where the map may use the screen: beside the column on a laptop, above the sheet on a phone. */
const room = () => wide() ? { left: column() + 30, right: 60, top: Math.min(60, innerHeight * .08), bottom: Math.min(110, innerHeight * .2) } : { top: 110, bottom: innerHeight * .5, left: 24, right: 24 };

/* While the answer is on its way, or if it cannot come, the sheet says so instead of staying empty. */
const sheetSays = (what, look) => $('card').replaceChildren(h('p', { className: `note ${look}`, role: 'status' }, tongue.t[what]));
const waiting = () => { if (!$('card').children.length || $('card').querySelector('.wait')) sheetSays('soon', 'wait'); };

/* Shows what the address names. `only`: the map has just arrived, or just gone, under a card that may be open already;
   then the card stays as it is, wherever its reader has got to, and only the map moves. */
async function route(move = true, only = false) {
  const mine = only ? turn : ++turn, [, kind, a, b, c] = /^#(map|lake|spot|at|new)(?:-(\d+))?(?:-(\d+))?(?:-(\d+))?$/.exec(location.hash) || [];
  if (!D) { if (kind) { enter(); waiting(); } else leave(); return; }
  if (!only) {
    Voice.hush();
    if (!keep && document.activeElement !== $('q')) $('q').value = '';                       // the box only names a place that was typed or picked
    keep = false;
  }
  const lake = kind === 'lake' && D.byId.get(+a), ground = kind === 'at' ? [a / 1e5, b / 1e5] : kind === 'spot' && c && [b / 1e5, c / 1e5], listed = kind === 'spot' && D.byNo.get(+a);
  const spot = listed && (!ground || Math.hypot(listed.properties.lat - ground[0], listed.properties.lon - ground[1]) < .003) && listed, place = !spot && ground && covers(...ground) && ground;
  if (!(lake || spot || place || kind === 'map' || kind === 'new')) { choose(null); document.title = tongue.t.name; return leave(); }
  enter();
  const fly = view => Sky.fly(view, only ? { ms: 0 } : {});
  let cards = only;
  if (lake) {
    choose(lake); Sky.pin(null); cards ||= lakeCard(lake); plain(lake.box, D.outline.get(lake.id));
    if (move) fly(Sky.fit?.(lake.box, { pitch: 48, bearing: -10, pad: room(), most: 15.7, room: 1.3 }));
  } else if (spot) {
    const p = spot.properties;
    choose(D.byId.get(p.lake)); Sky.pin(p.lat, p.lon); cards ||= spotCard(spot); plain([p.lon - .005, p.lat - .005, p.lon + .005, p.lat + .005], spot.geometry);
    if (move) fly({ lon: p.lon, lat: p.lat, zoom: 15.4, pitch: 50, bearing: -10, pad: room() });
  } else if (place) {
    choose(null); Sky.pin(...place); plain([place[1] - .006, place[0] - .006, place[1] + .006, place[0] + .006], dot(...place));
    if (move) fly({ lon: place[1], lat: place[0], zoom: Math.max(15.7, Math.min(17, Sky.here().zoom || 0)), pitch: 50, bearing: 0, pad: room() }).then(() => mine === turn && Sky.splash(...place, { reach: 120, life: 3 }));
    const slow = setTimeout(() => mine === turn && waiting(), 250);
    try { cards ||= await placeCard(...place, [asked, ...TRIES].find(e => e && path(e) === location.hash)); } catch (e) { console.warn(e); if (mine === turn) sheetSays('loadFail', 'fail'); return; } finally { clearTimeout(slow); }
  } else {
    choose(null); Sky.pin(null); cards ||= kind === 'new' ? newCard() : mapCard(); plain();
    if (move) fly({ lon: 80.19, lat: 12.985, zoom: wide() ? 10.9 : 10.2, pitch: 36, bearing: 0, pad: room() });
  }
  if (only || mine !== turn) return;
  const card = $('card'), waited = card.querySelector('.wait');
  card.replaceChildren(...cards.filter(Boolean));
  [...card.children].forEach((e, i) => e.style.setProperty('--i', Math.min(i, 8)));
  $('answer').className = kind === 'map' ? 'low' : '';
  document.title = `${card.querySelector('h1').firstChild.data} · ${tongue.t.name}`;
  if (move) {
    $('answer').scrollTop = 0;
    if (!world.calm && !waited) card.animate?.([{ transform: wide() ? 'translateX(-30px)' : 'translateY(38svh)', opacity: wide() ? 0 : 1 }, { transform: 'none', opacity: 1 }], { duration: 700, easing: 'cubic-bezier(.2,.75,.15,1)' });
    if (document.activeElement !== $('q')) card.querySelector('h1').focus({ preventScroll: true });
  }
}
function open(hash) {
  if (location.hash !== hash) { skip = hash; location.hash = hash; }
  return route();
}
addEventListener('hashchange', () => { if (skip === location.hash) skip = null; else route(); });

/* Without WebGL the map is one photo of the place, with a yellow line around it. */
function plain(box, outline) {
  if (!page.classList.contains('flat')) return;
  if (!box) { $('sky').replaceChildren(); return Story.picture('all'); }
  const side = wide(), k = Math.min(2, devicePixelRatio || 1), c = h('canvas', { id: 'plain', width: Math.round((innerWidth - (side ? column() : 0)) * k), height: Math.round(innerHeight * (side ? 1 : .54) * k) });
  c.addEventListener('click', e => { const r = c.getBoundingClientRect(); tapped(...c.spot((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height)); });
  $('sky').replaceChildren(c);
  cut(c, D.status.photos.at(-1), box, outline);
}

function choose(lake) { chosen = lake || null; Sky.choose(lake ? lake.id : null); wave(); }

/* From the story to the map with the cursor already in the search box. */
function ask() { open('#map'); $('q').focus({ preventScroll: true }); }
Story.ask = ask;

function place(lat, lon, from = {}) {
  if (!covers(lat, lon)) return tell(tongue.t.outside);
  asked = { ...from, lat, lon };
  open(path(asked));
}

/* A tap on the map. From high up it means the lake under your finger; close to the ground it means this very spot. */
const lakeAt = (lat, lon, reach) => Check.nearestLake(lat, lon, D.lakes, id => D.outline.get(id), reach)?.lake;
function tapped(lat, lon) {
  if (!D || !exploring()) return;
  Sky.splash(lat, lon);
  const lake = !Sky.flat && !Sky.near() && lakeAt(lat, lon, 30);
  if (lake) open(`#lake-${lake.id}`); else place(lat, lon);
}
/* The same in the story, where the page lies over the map: touch a lake to see it, touch water to move it. */
let last = 0;
$('story').addEventListener('click', e => {
  if (!D || exploring() || Sky.flat || !Sky.ready() || !e.target.isConnected || e.target.closest('a,button,input,label,form,ol,table,footer,#before')) return;      // a tap on something that has just closed is not for the map
  const g = Sky.under(e.clientX, e.clientY), side = Sky.under(e.clientX + 18, e.clientY);
  if (!covers(g.lat, g.lon)) return;
  Sky.splash(g.lat, g.lon, { reach: 130, power: 1.2 });
  const lake = lakeAt(g.lat, g.lon, clamp(Math.abs(side.lon - g.lon) * 108500, 20, 900));
  if (lake && lake.ha >= .5) setTimeout(() => open(`#lake-${lake.id}`), world.calm ? 0 : 380);
});
$('story').addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse' || Sky.flat || !Sky.ready() || world.rest || e.timeStamp - last < 110) return;
  last = e.timeStamp;
  const g = Sky.under(e.clientX, e.clientY);
  if (covers(g.lat, g.lon)) Sky.splash(g.lat, g.lon, { reach: 44, power: .42, life: 1.7 });
});

/* ---- search ---- */
const index = once(async () => {
  const [places, { lakes }] = await Promise.all([load('search.json'), first]);
  return Search.index([...lakes.map(l => ({ name: l.en || l.kind, ta: l.ta, kind: 'lake', near: `${l.near} ${l.near_ta}`, size: l.ha, lake: l })),
    ...places.map(([name, ta, kind, lat, lon, near]) => ({ name, ta, kind, lat, lon, near }))]);
});
let hits = [], at = -1, timer;
const label = e => e.lake ? nameOf(e.lake) : (tongue.code === 'ta' && e.ta) || e.name;
function list(items, words) {
  const t = tongue.t, box = $('hits');
  hits = items; at = -1;
  box.classList.toggle('fresh', box.hidden);                                                // the rows rise when the list opens, not with every letter
  box.replaceChildren(...(items.length ? items.map((e, i) => {
    const top = label(e), by = e.lake ? e.lake.near : e.near;
    return h('li', { id: `hit-${i}`, role: 'option', 'aria-selected': 'false', style: `--i:${i}`, onpointerdown: x => x.preventDefault(), onclick: () => pick(e) }, top,
      h('small', null, [t.kinds[e.lake ? e.lake.kind : e.kind], by && !top.includes(by) && by, e.lake && fill(t.ha, { n: ha(e.lake.ha) })].filter(Boolean).join(' · ')));
  }) : words ? [h('li', { className: 'none' }, words)] : []));
  box.hidden = !box.children.length;
  $('q').setAttribute('aria-expanded', !box.hidden);
  $('q').removeAttribute('aria-activedescendant');
}
const tell = words => list([], words);
function mark(i) {
  at = (i + hits.length) % hits.length;
  [...$('hits').children].forEach((li, k) => { li.setAttribute('aria-selected', k === at); if (k === at) li.scrollIntoView({ block: 'nearest' }); });
  $('q').setAttribute('aria-activedescendant', `hit-${at}`);
}
function pick(e) {
  list([]);
  $('q').value = label(e);
  keep = true;
  $('q').blur();
  if (e.lake) open(`#lake-${e.lake.id}`); else place(e.lat, e.lon, e);
}
async function look() {
  const words = $('q').value.trim();
  if (words.length < 2 || Search.point(words)) return list([]);
  const same = () => $('q').value.trim() === words, slow = setTimeout(() => same() && tell(tongue.t.listing), 200);
  try { const found = Search.find(await index(), words); clearTimeout(slow); if (same()) list(found, tongue.t.nothing); } catch { clearTimeout(slow); tell(tongue.t.loadFail); }
}
$('q').addEventListener('focus', () => {
  index().catch(() => {});
  if (!exploring() && !wide()) carry(() => page.classList.add('seek'));                    // on a phone the box moves up, out of the keyboard's way
});
$('q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(look, 70); });
$('q').addEventListener('keydown', e => {
  if (e.key === 'Escape') { list([]); $('q').blur(); } else if (hits.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); mark(at < 0 && e.key === 'ArrowUp' ? hits.length - 1 : at + (e.key === 'ArrowDown' ? 1 : -1)); }
});
$('q').addEventListener('blur', () => setTimeout(() => {
  if (document.activeElement === $('q')) return;
  if (hits.length) list([]);
  if (page.classList.contains('seek')) carry(() => page.classList.remove('seek'));
}, 160));
$('find').addEventListener('submit', async e => {
  e.preventDefault();
  clearTimeout(timer);
  const spot = Search.point($('q').value);
  if (spot) { $('q').blur(); return place(...spot); }
  if (!$('q').value.trim()) return $('q').focus();
  if (!hits.length) await look();
  if (hits.length) pick(hits[Math.max(at, 0)]);
});
/* Where the examples under the box lead. They open at once, without waiting for the list of all streets. */
const TRIES = [{ name: 'Velachery', ta: 'வேளச்சேரி', kind: 'area', lat: 12.97726, lon: 80.22092 }, { name: 'Kannagi Nagar', ta: 'கண்ணகி நகர்', kind: 'area', lat: 12.92765, lon: 80.23967 }, { lake: 20 }, { lake: 42 }];
const path = e => e.lake ? `#lake-${e.lake}` : `#at-${Math.round(e.lat * 1e5)}-${Math.round(e.lon * 1e5)}`;
function tryOne(words, e) {
  $('q').value = words;
  keep = true;
  open(path(e));
}
function near() {
  if (!navigator.geolocation) return tell(tongue.t.nearFail);
  navigator.geolocation.getCurrentPosition(p => place(p.coords.latitude, p.coords.longitude, { me: true }), () => tell(tongue.t.nearFail), { enableHighAccuracy: true, timeout: 12000 });
}

/* ---- the years ---- */
function setYear(y) {
  world.year = clamp(y, FIRST, NOW);
  $('year').value = world.year;
  const now = world.year >= NOW - .02, words = now ? tongue.t.now : String(Math.floor(world.year)), small = now ? '' : date(`${Math.floor(world.year)}-${String(1 + Math.floor(world.year % 1 * 12)).padStart(2, '0')}-15`, { month: 'short' });
  $('when').replaceChildren(words, small && h('small', null, small));
  $('year').setAttribute('aria-valuetext', `${small} ${words}`.trim());
}
function play(on) {
  if (on && world.year > NOW - .1) setYear(FIRST);
  playing = on;
  $('play').replaceChildren(icon(on ? 'stop' : 'play')); $('play').setAttribute('aria-label', on ? tongue.t.stop : tongue.t.play); $('play').title = on ? tongue.t.stop : tongue.t.play;
}
/* Behind the slider: how much water there was, month by month, in the lake you chose or in all of them. */
function wave() {
  const c = $('wave'), g = c.getContext('2d'), k = Math.min(2, devicePixelRatio || 1), w = c.width = Math.round(c.clientWidth * k), high = c.height = Math.round(c.clientHeight * k);
  if (!D || !w) return;
  const values = (chosen && D.water.lakes[chosen.id]) || Story.share().share, x = i => ((2017 + (i + .5) / 12) - FIRST) / (NOW - FIRST) * w, y = v => high * (.94 - .7 * v / 100), spots = values.map((v, i) => v == null ? null : [x(i), y(v)]).filter(Boolean);
  g.fillStyle = '#ffffff24';
  for (let t = 2018; t <= 2027; t++) g.fillRect(Math.round((t - FIRST) / (NOW - FIRST) * w), high * .1, k, high * .86);
  if (!spots.length) return;
  g.beginPath(); g.moveTo(spots[0][0], high); for (const s of spots) g.lineTo(...s); g.lineTo(spots.at(-1)[0], high); g.closePath();
  g.fillStyle = '#43d3e64d'; g.fill();
  g.beginPath(); for (const s of spots) g.lineTo(...s); g.strokeStyle = '#43d3e6'; g.lineWidth = 1.6 * k; g.lineJoin = 'round'; g.stroke();
}
$('year').addEventListener('input', () => { play(false); setYear(+$('year').value); });
$('play').addEventListener('click', () => play(!playing));
addEventListener('resize', wave);
$('answer').addEventListener('scroll', () => page.classList.toggle('up', $('answer').scrollTop > innerHeight * .4), { passive: true });

/* ---- the other buttons ---- */
function past(on) {
  $('old').setAttribute('aria-pressed', on);
  Sky.past(on, D?.frame);
  credit();
}
function credit() {
  const old = $('old').getAttribute('aria-pressed') === 'true';
  $('note').textContent = page.classList.contains('coming') ? tongue.t.loading : old ? tongue.t.oldSay : Sky.day ? fill(tongue.t.photoOf, { day: date(Sky.day) }) : '';
}
$('old').addEventListener('click', () => past($('old').getAttribute('aria-pressed') !== 'true'));
$('in').addEventListener('click', () => Sky.zoom(1));
$('out').addEventListener('click', () => Sky.zoom(-1));
$('near').addEventListener('click', near);
$('me').addEventListener('click', near);
$('back').addEventListener('click', () => open('#home'));
$('again').addEventListener('click', ask);
$('sign').addEventListener('click', e => { e.preventDefault(); if (location.hash) open('#home'); scrollTo({ top: 0, behavior: world.calm ? 'auto' : 'smooth' }); });
$('lang').addEventListener('click', () => { tongue.code = tongue.code === 'ta' ? 'en' : 'ta'; memory.set('lang', tongue.code); list([]); speak(); keep = true; if (exploring()) route(false); });

/* ---- everything that is written on the page ---- */
function speak() {
  const t = tongue.t, dress = (id, mark, words, show) => { $(id).replaceChildren(icon(mark), ...(show ? [words] : [])); $(id).setAttribute('aria-label', words); $(id).title = words; };
  page.lang = tongue.code;
  document.title = t.name;
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = t[e.dataset.t];
  $('ask').replaceChildren(...t.hero.split(/[{}]/).map((x, i) => i === 1 ? h('span', { className: 'wet' }, x) : x));
  $('sign').textContent = t.name; $('sign').title = t.tag;
  $('lang').textContent = t.other; $('lang').lang = tongue.code === 'ta' ? 'en' : 'ta';
  $('q').placeholder = t.placeholder; $('q').setAttribute('aria-label', t.placeholder);
  dress('near', 'near', t.near); dress('me', 'near', t.near); dress('go', 'search', t.search); dress('back', 'back', t.toStory); dress('again', 'search', t.search, true); dress('in', 'in', t.in); dress('out', 'out', t.out); dress('old', 'old', t.old);
  $('tries').replaceChildren(...t.tries.map((x, i) => h('a', { className: 'btn', href: path(TRIES[i]), onclick: e => { e.preventDefault(); tryOne(x, TRIES[i]); } }, x)));
  $('before').replaceChildren(h('h2', null, t.beforeTitle), h('div', null, ...checks('page'), h('p', { className: 'note' }, t.beforeNote)));
  $('foot').replaceChildren(h('p', { className: 'sign' }, t.name), h('p', null, t.tag), ...(D ? [h('p', null, fill(t.proofNote, { n: D.status.totals.lost_second_witness }))] : []), ...t.foot.map(x => h('p', null, x)));
  play(playing); setYear(world.year); credit(); say(said);
  Sky.speak(tongue.code);
  Story.speak();
}

/* ---- start ---- */
const names = ['lakes', 'outlines', 'spots', 'status', 'ground', 'proof', 'areas', 'water'];
const first = Promise.all(names.map(n => load(`${n}.json`))).then(all => Object.fromEntries(all.map((v, i) => [names[i], v])));

let before = 0;
function step(dt) {
  if (Story.on && !exploring()) return Story.step(dt);
  if (playing) { setYear(world.year + dt * (NOW - FIRST) / 13); if (world.year >= NOW) play(false); }
  glide(dt);
  world.busy = playing;
}
/* While no map is drawing (it is still on its way, or the phone has no WebGL) the page keeps its own time. */
let alone = false;
function ownTime(on) { if (on && !alone) { before = performance.now(); requestAnimationFrame(still); } alone = on; }
function still(now) {
  if (!alone) return;
  requestAnimationFrame(still);
  const dt = clamp(now - before, 0, 100) / 1000;
  before = now;
  if (document.hidden) return;
  if (!world.calm) world.clock += dt;
  if (D) step(dt);
}

/* No WebGL here, or the map crawls even at its lightest: photos take its place, and everything else goes on. */
function photosOnly() {
  page.classList.remove('alive', 'coming'); page.classList.add('flat');
  say('flat');
  play(false); world.rest = false; world.film = null; world.year = NOW;
  Story.still();
  if (exploring()) route(true, true);
  ownTime(true);
}

/* The line under the search box: what the page is waiting for, in the language in use. */
let said = '';
function say(what) { said = what; $('wait').textContent = what && tongue.t[what]; $('wait').dataset.what = what; }

/* Goes up when the photos of the first view are here. Seven seconds at the most: then the rest arrives in the open. */
const curtain = () => new Promise(done => {
  const end = performance.now() + 7000, count = () => { frames++; };
  let frames = 0;                                                                          // until it has drawn a few pictures, the map does not know yet what it is missing
  Sky.jobs.push(count);
  (function look() {
    if (!Sky.flat && !(frames > 3 && Sky.seen()) && performance.now() < end) return setTimeout(look, 20);
    Sky.jobs.splice(Sky.jobs.indexOf(count) >>> 0, 1);
    done();
  })();
});

async function begin() {
  said = 'loading';
  speak();
  route();
  const heavy = () => Promise.all([Promise.all([...['roads', 'sea', 'basins', 'city'].map(n => load(`${n}.json`)), load('basins.png', 'blob').then(b => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))]), bring()]);
  try {
    const [d, api, turned] = await Promise.all([first, fetch('config.json').then(r => r.json()).then(c => c.api, () => ''), load('turned.bin', 'arrayBuffer')]);
    D = { ...d, api, turned, frame: d.ground, spots: d.spots.features, byId: new Map(d.lakes.map(l => [l.id, l])), byNo: new Map(d.spots.features.map(f => [f.properties.no, f])), outline: new Map(d.outlines.features.map(f => [f.id, f.geometry])) };
    use(D);
    Story.start(D);
    speak();
    if (exploring()) Story.leave();
    await route();                                                                         // the answer first, then the big files of the map
  } catch (e) { console.error(e); say('loadFail'); if (exploring()) sheetSays('loadFail', 'fail'); return; }
  page.classList.add('coming'); credit();                                                  // answers work from here on; over the open one stands that the map is still on its way
  ownTime(true);
  let alive = false;
  try {
    const [[roads, sea, basins, city, sheet], real] = await heavy();
    alive = await real.start('sky', { lakes: D.lakes, outlines: D.outlines, areas: D.areas, water: D.water, days: D.status.photos, roads, sea, basins, sheet, turned: D.turned, city, square: n => load(`city/${n}.bin`, 'arrayBuffer'),
      at: new Map(D.lakes.map((l, i) => [l.id, i])), shape: D.outline }, { onDay: credit, onTap: tapped, onMove() {}, onCrawl() { Sky.quit(); photosOnly(); } });
    raise(real);
  } catch (e) { console.warn(e); }
  if (alive) {
    ownTime(false);
    Sky.water.setBeams(D.lakes.filter(l => l.status === 'missing').map((l, i) => ({ lon: l.lon, lat: l.lat, high: .55 + .45 * (i * 37 % 10) / 10, wait: (i * 17 % 44) / 44 })));
    Sky.jobs.push(step);
    Sky.mode(exploring() ? 'explore' : 'story');
    Sky.speak(tongue.code);
    if (exploring()) route(true, true); else Story.hold();
    await curtain();
    if (!Sky.flat) {                                                                       // it may have given up behind the curtain
      page.classList.replace('coming', 'alive');
      credit(); say('');
      Story.open();
      wave();
    }
  } else photosOnly();
  setTimeout(() => index().then(warm).catch(() => {}), 1500);                               // what a search needs, while nobody is waiting for it
}
begin();
