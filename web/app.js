/* The page: what you typed or tapped, and the card that answers it. Addresses: #lake-12, #spot-7, #at-1293450-8021230, #new. */
(() => {
  const $ = id => document.getElementById(id);
  const h = (tag, props, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) if (v != null) k in e ? e[k] = v : e.setAttribute(k, v);
    e.append(...kids.flat().filter(k => k != null && k !== false));
    return e;
  };
  const memory = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } } };
  const load = path => fetch(`data/${path}`).then(r => { if (!r.ok) throw Error(`${path}: ${r.status}`); return r.json(); });
  const once = make => { let kept; return () => kept || (kept = make().catch(e => { kept = null; throw e; })); };

  let lang = memory.get('lang') || ((navigator.language || '').startsWith('ta') ? 'ta' : 'en');
  let t = WORDS[lang], D = null, asked = null, turn = 0;

  /* ---- words and numbers ---- */
  const fill = (text, v) => text.replace(/{(\w+)}/g, (_, k) => v[k]);
  const ha = n => n.toLocaleString('en-IN', { maximumFractionDigits: n < 1 ? 2 : n < 100 ? 1 : 0 });
  const date = (d, o = { day: 'numeric', month: 'short', year: 'numeric' }) => new Date(d.length > 10 ? d : `${d}T06:00:00Z`).toLocaleDateString(lang === 'ta' ? 'ta-IN' : 'en-IN', { timeZone: 'Asia/Kolkata', ...o });
  const month = d => date(d, { month: 'short', year: 'numeric' });
  const upper = s => s[0].toUpperCase() + s.slice(1);
  function nameOf(l, tongue = lang) {
    if (tongue === 'ta') return l.ta || l.en || fill(WORDS.ta.unnamed, { kind: WORDS.ta.kinds[l.kind], near: l.near_ta || l.near });
    return l.en || fill(WORDS.en.unnamed, { kind: WORDS.en.kinds[l.kind], near: l.near });
  }
  /* The name inside an English sentence: "the marsh near Karanai", but "Puzhal Lake". */
  const inText = l => lang === 'en' && !l.en ? `the ${l.kind} near ${l.near}` : nameOf(l);
  const metres = m => (m < 20 ? Math.max(1, Math.round(m)) : Math.round(m / 10) * 10).toLocaleString('en-IN');

  /* ---- data that is only fetched when someone needs it ---- */
  const waterBook = once(() => load('water.json'));
  const index = once(async () => {
    const places = await load('search.json');
    return Search.index([
      ...D.lakes.map(l => ({ name: l.en || l.kind, ta: l.ta, kind: 'lake', near: `${l.near} ${l.near_ta}`, size: l.ha, lake: l })),
      ...places.map(([name, ta, kind, lat, lon, near]) => ({ name, ta, kind, lat, lon, near })),
    ]);
  });
  const oldGround = once(async () => {
    const picture = new Image();
    picture.src = 'data/ground.png';
    await picture.decode();
    const c = h('canvas', { width: picture.width, height: picture.height }), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(picture, 0, 0);
    return g.getImageData(0, 0, c.width, c.height).data;
  });

  /* ---- small pieces of a card ---- */
  const board = (top, under) => h('h1', { className: 'board', tabIndex: -1 }, h('b', null, top), under && under !== top && h('span', null, under));
  const line = (text, cls = '') => h('p', { className: cls }, text);
  const link = (text, href, cls = 'btn') => h('a', { className: cls, href, ...(href[0] === '#' ? {} : { target: '_blank', rel: 'noopener' }) }, text);
  const button = (text, onclick, cls = '') => h('button', { type: 'button', className: cls, onclick }, text);
  const table = (...rows) => h('dl', { className: 'facts' }, rows.filter(Boolean).map(([k, v, more]) => h('div', null, h('dt', null, k), h('dd', null, v, more && h('small', null, more)))));

  function twin(box, then, now, outline) {
    const side = Math.min(560, Math.round(300 * (devicePixelRatio || 1)));
    return h('div', { className: 'twin' }, [then, now].map(day => {
      const c = h('canvas', { width: side, height: side, role: 'img', 'aria-label': fill(t.photoOf, { day: date(day) }) });
      Sky.cut(c, day, box, outline);
      return h('figure', null, c, h('figcaption', null, month(day)));
    }));
  }

  function actions(lat, lon, words, poster) {
    const status = h('p', { className: 'note', role: 'status' });
    const share = button(t.share, async () => {
      const url = location.href;
      try { if (navigator.share) return await navigator.share({ title: 'Eri Kaanom', text: words[0], url }); } catch (e) { if (e.name === 'AbortError') return; }
      try { await navigator.clipboard.writeText(url); status.textContent = t.copied; } catch { status.textContent = t.copyFail + url; }
    });
    return [h('div', { className: 'row' },
      link(t.go, `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`, 'btn main-btn'),
      poster && button(t.poster, () => showPoster(poster)),
      link(t.sharp, `https://www.google.com/maps/@?api=1&map_action=map&center=${lat},${lon}&zoom=17&basemap=satellite`),
      share, Voice.button(words)), status];
  }

  const Voice = {
    button(words) {
      if (!window.speechSynthesis) return null;
      const b = button(t.listen, () => {
        if (speechSynthesis.speaking) { speechSynthesis.cancel(); b.textContent = t.listen; return; }
        const u = new SpeechSynthesisUtterance(words.join('. '));
        u.lang = lang === 'ta' ? 'ta-IN' : 'en-IN'; u.rate = .95;
        u.onend = u.onerror = () => { b.textContent = t.listen; };
        b.textContent = t.quiet;
        speechSynthesis.speak(u);
      });
      return b;
    },
    hush() { if (window.speechSynthesis) speechSynthesis.cancel(); },
  };

  /* E-mail alerts for one lake. Only shown where the AWS part is running (web/config.json names its address). */
  function followForm(l) {
    if (!D.api) return null;
    const status = h('p', { className: 'note', role: 'status' }, t.followAsk), box = h('input', { type: 'email', required: true, autocomplete: 'email', maxLength: 200, 'aria-label': t.email, placeholder: t.email });
    return h('form', { className: 'follow', onsubmit: async e => {
      e.preventDefault();
      try {
        const r = await fetch(`${D.api}/follow`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: box.value, lake: l.id }) });
        status.textContent = (await r.json()).say;
        if (r.ok) box.value = '';
      } catch { status.textContent = t.followFail; }
    } }, h('h3', null, t.follow), h('div', { className: 'row' }, box, h('button', { type: 'submit' }, t.send)), status);
  }

  async function showPoster(p) {
    const sheet = $('sheet');
    sheet.replaceChildren(line(t.posterWait));
    sheet.showModal();
    const site = /github\.io$|cloudfront\.net$/.test(location.hostname) ? (location.host + location.pathname).replace(/\/$/, '') : '';
    const canvas = await Poster.draw({ ...p, link: site });
    const blob = await new Promise(done => { try { canvas.toBlob(done, 'image/jpeg', .9); } catch { done(null); } });
    const file = blob && new File([blob], 'eri-kaanom.jpg', { type: 'image/jpeg' });
    const can = file && navigator.canShare && navigator.canShare({ files: [file] });
    const picture = blob ? h('img', { src: URL.createObjectURL(blob), alt: `${WORDS.en.posterTop}: ${p.names.filter(Boolean).join(', ')}` }) : canvas;
    sheet.replaceChildren(picture, line(t.posterHold), h('div', { className: 'row' },
      can && button(t.share, () => navigator.share({ files: [file] }).catch(() => {}), 'main-btn'), button(t.close2, () => sheet.close())));
  }

  /* Share of one lake under water, by month. One line, so no legend: the last point is named on the chart. */
  function chart(l, months, values) {
    const have = values.map((v, i) => [i, v]).filter(p => p[1] != null);
    if (have.length < 12 || Math.max(...have.map(p => p[1])) < 10) return null;
    const NS = 'http://www.w3.org/2000/svg', wide = Math.max(290, Math.min(520, $('card').clientWidth - 40)), high = 132, right = wide - 46, low = high - 24;
    const s = (tag, a, text) => { const e = document.createElementNS(NS, tag); for (const k in a) e.setAttribute(k, a[k]); if (text != null) e.textContent = text; return e; };
    const x = i => 2 + (right - 8) * i / (months.length - 1), y = v => 10 + (low - 10) * (1 - v / 100);
    let path = '', before = -9;
    for (const [i, v] of have) { path += `${i - before > 4 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; before = i; }
    const [end, share] = have[have.length - 1], svg = s('svg', { viewBox: `0 0 ${wide} ${high}`, class: 'chart', role: 'img', 'aria-label': fill(t.chartSay, { name: nameOf(l), n: share }) });
    for (const v of [0, 50, 100]) svg.append(s('line', { x1: 0, x2: right, y1: y(v), y2: y(v), stroke: '#d9d6cb' }), s('text', { x: right + 6, y: y(v) + 5, 'font-size': 13, fill: '#5b5b58' }, `${v}%`));
    months.forEach((m, i) => { if (m.endsWith('-01') && (+m.slice(0, 4) - 2017) % 3 === 0) svg.append(s('text', { x: x(i), y: high - 4, 'font-size': 13, fill: '#5b5b58' }, m.slice(0, 4))); });
    const mark = s('line', { y1: 10, y2: low, stroke: '#121212', visibility: 'hidden' }), dot = s('circle', { cx: x(end), cy: y(share), r: 5, fill: '#0b5fa8', stroke: '#fff', 'stroke-width': 2 });
    svg.append(s('path', { d: path, fill: 'none', stroke: '#0b5fa8', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }), mark, dot);
    const read = i => `${date(`${months[i]}-15`, { month: 'short', year: 'numeric' })}: ${values[i]}%`;
    const out = h('p', { className: 'read' }, read(end));
    svg.addEventListener('pointermove', e => {
      const at = (e.clientX - svg.getBoundingClientRect().left) * wide / svg.clientWidth;
      const [i, v] = have.reduce((a, b) => Math.abs(x(b[0]) - at) < Math.abs(x(a[0]) - at) ? b : a);
      mark.setAttribute('x1', x(i)); mark.setAttribute('x2', x(i)); mark.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(v)); out.textContent = read(i);
    });
    svg.addEventListener('pointerleave', () => { mark.setAttribute('visibility', 'hidden'); dot.setAttribute('cx', x(end)); dot.setAttribute('cy', y(share)); out.textContent = read(end); });
    return h('figure', { className: 'plot' }, h('figcaption', null, h('span', null, t.chart), out), svg);
  }

  /* ---- the cards ---- */
  const builtShare = l => Math.min(100, Math.round(100 * l.built_now / l.ha));
  const posterOf = (l, lost, then) => ({ names: [nameOf(l, 'ta'), nameOf(l, 'en')], box: l.box, outline: D.outline.get(l.id), then, now: D.status.photos.at(-1),
    story: l.status !== 'shrinking' ? [WORDS.ta, WORDS.en].map(w => fill(w.posterBuilt, { n: builtShare(l) })) : [fill(WORDS.ta.posterLost, { n: ha(lost) }), fill(WORDS.en.posterLost, { n: ha(lost) })] });

  function lakeCard(l) {
    const bad = ['missing', 'shrinking', 'partly'].includes(l.status), state = fill(t.status[l.status], { n: builtShare(l) }), gone = l.lost + l.new, [then, now] = [D.status.photos[0], D.status.photos.at(-1)];
    const w = l.water, plot = h('div'), words = [nameOf(l), state, ...(gone ? [`${t.lost}: ${fill(t.ha, { n: ha(gone) })}`] : [])];
    waterBook().then(b => { const c = b.lakes[l.id] && chart(l, b.months, b.lakes[l.id]); if (c) plot.replaceWith(c); }).catch(() => {});
    return [board(nameOf(l), nameOf(l, lang === 'ta' ? 'en' : 'ta')), line(state, bad ? 'say bad' : 'say'), twin(l.box, then, now, D.outline.get(l.id)),
      table([t.size, fill(t.ha, { n: ha(l.ha) })], (l.status === 'here' || l.status === 'shrinking') && [t.built, `${builtShare(l)}%`], l.lost && [t.lost, fill(t.ha, { n: ha(l.lost) })], l.new && [t.fresh, fill(t.ha, { n: ha(l.new) })],
        [t.homes, fill(t.homesIs, { a: l.homes[0].toLocaleString('en-IN'), b: l.homes.at(-1).toLocaleString('en-IN') })],
        w && [fill(t.water, { day: date(w.day) }), `${w.share}%`, w.usual == null ? t.noUsual : fill(t.usual, { month: date(w.day, { month: 'long' }), n: w.usual })]),
      plot, ...actions(l.lat, l.lon, words, bad && posterOf(l, gone, then)), bad && line(t.fair, 'note'), followForm(l), more()];
  }

  const shot = p => h('span', { className: 'pic' }, h('img', { src: `photos/spots/${p.no}-${p.photo.join('-')}.webp`, alt: `${month(p.photo[0])} / ${month(p.photo[1])}`, loading: 'lazy', width: 604, height: 300 }),
    h('i', null, month(p.photo[0])), h('i', null, month(p.photo[1])));

  function spotCard({ properties: p, geometry }) {
    const l = D.byId.get(p.lake), sentence = fill(p.kind === 'new' ? t.spotNew : t.spotLost, { n: ha(p.ha) });
    const witness = p.witness >= 50 ? t.witness2 : p.kind === 'new' ? fill(t.witness1, { year: D.proof.land_map + 1 }) : t.witness1b;
    const box = L.geoJSON(geometry).getBounds();
    return [board(nameOf(l), nameOf(l, lang === 'ta' ? 'en' : 'ta')), line(sentence, 'say bad'), shot(p), line(witness), line(t.fair, 'note'),
      ...actions(p.lat, p.lon, [nameOf(l), sentence, witness], { names: [nameOf(l, 'ta'), nameOf(l, 'en')], outline: geometry, then: p.photo[0], now: p.photo[1],
        box: [box.getWest(), box.getSouth(), box.getEast(), box.getNorth()], story: [fill(WORDS.ta.posterLost, { n: ha(p.ha) }).replace('2018', p.kind === 'new' ? p.photo[0].slice(0, 4) : '2018'), fill(WORDS.en.posterLost, { n: ha(p.ha) }).replace('2018', p.kind === 'new' ? p.photo[0].slice(0, 4) : '2018')] }),
      h('div', { className: 'row' }, link(fill(t.whole, { kind: lang === 'en' ? l.kind : t.kinds[l.kind] }), `#lake-${l.id}`)), more()];
  }

  async function placeCard(lat, lon) {
    const pixels = await oldGround(), seen = Check.waterSeen(lat, lon, D.frame, pixels), near = Check.nearestLake(lat, lon, D.lakes, id => D.outline.get(id));
    const answer = Check.verdict(seen, near), lake = near && inText(near.lake), m = near && metres(near.metres), from = asked && asked.lat === lat && asked.lon === lon ? asked : null;
    const area = D.areas.reduce((a, b) => (b[2] - lat) ** 2 + (b[3] - lon) ** 2 < (a[2] - lat) ** 2 + (a[3] - lon) ** 2 ? b : a);
    const areaName = lang === 'ta' ? area[1] || area[0] : area[0];
    const sentence = { inside: fill(t.inside, { lake }), water: t.seen, close: fill(t.close, { lake: lake && upper(lake), m }), none: t.clear }[answer];
    const detail = [answer === 'water' && fill(t.seenMore, { n: seen }), answer !== 'water' && seen >= 5 && fill(t.seenAlso, { n: seen }), answer === 'none' && t.clearMore,
      near && answer !== 'inside' && answer !== 'close' && fill(t.nearest, { lake, m })].filter(Boolean);
    const d = .0024, box = [lon - d, lat - d, lon + d, lat + d], half = d / 12;
    const dot = { type: 'Polygon', coordinates: [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(i => [lon + half * Math.cos(i * Math.PI / 6), lat + half * Math.sin(i * Math.PI / 6)])] };
    const title = from && from.name ? (lang === 'ta' && from.ta) || from.name : from && from.me ? t.here2 : t.tapped;
    return [board(title, from && from.name && !from.near ? '' : fill(t.nearBy, { near: from && from.near && lang === 'en' ? from.near : areaName })), line(sentence, answer === 'none' ? 'say' : 'say bad'),
      ...detail.map(x => line(x)), from && from.name && line(t.middle, 'note'), twin(box, D.status.photos[0], D.status.photos.at(-1), dot),
      h('div', { className: 'row' }, near && answer !== 'none' && link(fill(t.seeLake, { lake }), `#lake-${near.lake.id}`, 'btn main-btn'),
        button(t.ask, () => $('before').scrollIntoView({ behavior: 'smooth' }))), ...actions(lat, lon, [title, sentence, ...detail]), more()];
  }

  function homeCard() {
    const s = D.status.totals, worst = D.lakes.filter(l => l.status === 'shrinking' || l.status === 'missing').sort((a, b) => b.lost + b.new - a.lost - a.new).slice(0, 6);
    const swatch = (c, f, text) => h('li', null, h('i', { style: `--c:${c};--f:${f}` }), text);
    return [h('h1', { className: 'huge', tabIndex: -1 }, ha(s.lost_ha), h('small', null, t.hectares)), line(fill(t.homeSay, { n: Math.round(s.lost_ha / .714) }), 'say'),
      h('div', { className: 'row' }, link(fill(t.homeNew, { n: s.new_places }), '#new', 'btn main-btn')), line(fill(t.homeMap, { n: s.places })),
      h('ul', { id: 'key' }, swatch('#ff4438', '#ff44384d', t.legend.missing), swatch('#ffd21f', '#fff', t.legend.shrinking), swatch('#8fd0ff', '#fff', t.legend.here), swatch('#ff4438', '#ff4438', t.legend.patch)),
      h('h2', null, t.most), h('ul', { className: 'list' }, worst.map(l => {
        const p = D.spots.filter(f => f.properties.lake === l.id).sort((a, b) => b.properties.ha - a.properties.ha)[0];
        return h('li', null, link([p && shot(p.properties), h('span', { className: 't' }, h('b', null, nameOf(l)), h('em', null, fill(t.ha, { n: ha(l.lost + l.new) })))], `#lake-${l.id}`, ''));
      }))];
  }

  function newCard() {
    const list = D.spots.filter(f => f.properties.kind === 'new').map(f => f.properties).sort((a, b) => b.ha - a.ha);
    return [h('h1', { className: 'plain', tabIndex: -1 }, t.newTitle), line(fill(t.newSay, { n: list.length })), line(t.fair, 'note'),
      h('ul', { className: 'list' }, list.map(p => h('li', null, link([shot(p), h('span', { className: 't' }, h('b', null, nameOf(D.byId.get(p.lake))), h('em', null, fill(t.ha, { n: ha(p.ha) })))], `#spot-${p.no}`, '')))), more()];
  }
  const more = () => h('div', { className: 'row' }, link(t.back, '#home'));

  /* ---- which card, and where the map goes ---- */
  async function route(move = true) {
    const mine = ++turn, [, kind, a, b] = /^#(lake|spot|at|new)(?:-(\d+))?(?:-(\d+))?$/.exec(location.hash) || [];
    Voice.hush();
    let cards;
    if (kind === 'lake' && D.byId.has(+a)) {
      const l = D.byId.get(+a);
      Sky.choose(l.id); if (move) Sky.go(l.box); cards = lakeCard(l);
    } else if (kind === 'spot' && D.byNo.has(+a)) {
      const f = D.byNo.get(+a), p = f.properties;
      Sky.choose(p.lake); if (move) Sky.go([p.lat, p.lon], 15); cards = spotCard(f);
    } else if (kind === 'at' && Sky.covers(a / 1e5, b / 1e5)) {
      Sky.choose(null); if (move) Sky.go([a / 1e5, b / 1e5]); cards = await placeCard(a / 1e5, b / 1e5);
    } else if (kind === 'new') { Sky.choose(null); cards = newCard(); }
    else { Sky.choose(null); cards = homeCard(); if (move && kind === undefined && location.hash === '#home') Sky.home(); }
    if (mine !== turn) return;
    $('card').replaceChildren(...cards.filter(Boolean));
    if (move && location.hash) { scrollTo({ top: 0, behavior: 'smooth' }); $('card').querySelector('h1').focus({ preventScroll: true }); }
  }
  const open = hash => { if (location.hash === hash) route(); else location.hash = hash; };

  function place(lat, lon, from) {
    if (!Sky.covers(lat, lon)) return tell(t.outside);
    const a = Math.round(lat * 1e5), b = Math.round(lon * 1e5);
    asked = { ...from, lat: a / 1e5, lon: b / 1e5 };
    open(`#at-${a}-${b}`);
  }

  /* ---- search box ---- */
  let hits = [], at = -1, timer;
  function list(items, text) {
    hits = items; at = -1;
    const box = $('hits');
    box.replaceChildren(...(items.length ? items.map((e, i) => {
      const top = e.lake ? nameOf(e.lake) : (lang === 'ta' && e.ta) || e.name, by = e.lake ? e.lake.near : e.near;
      return h('li', { id: `hit-${i}`, role: 'option', 'aria-selected': 'false', onpointerdown: x => x.preventDefault(), onclick: () => pick(e) }, top,
        h('small', null, [t.kinds[e.lake ? e.lake.kind : e.kind], by && !top.includes(by) && by, e.lake && fill(t.ha, { n: ha(e.lake.ha) })].filter(Boolean).join(' · ')));
    }) : text ? [h('li', { className: 'none' }, text)] : []));
    box.hidden = !box.children.length;
    $('q').setAttribute('aria-expanded', !box.hidden);
    $('q').removeAttribute('aria-activedescendant');
  }
  const tell = text => list([], text);
  function mark(i) {
    at = (i + hits.length) % hits.length;
    [...$('hits').children].forEach((li, k) => { li.setAttribute('aria-selected', k === at); if (k === at) li.scrollIntoView({ block: 'nearest' }); });
    $('q').setAttribute('aria-activedescendant', `hit-${at}`);
  }
  function pick(e) {
    list([]);
    $('q').value = e.lake ? nameOf(e.lake) : (lang === 'ta' && e.ta) || e.name;
    $('q').blur();
    if (e.lake) open(`#lake-${e.lake.id}`); else place(e.lat, e.lon, e);
  }
  async function look() {
    const text = $('q').value.trim(), spot = Search.point(text);
    if (!text || spot) return list([]);
    try { const found = Search.find(await index(), text); if ($('q').value.trim() === text) list(found, t.nothing); } catch { tell(t.loadFail); }
  }
  $('q').addEventListener('focus', () => index().catch(() => {}));
  $('q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(look, 90); });
  $('q').addEventListener('keydown', e => {
    if (e.key === 'Escape') list([]);
    else if (hits.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); mark(at < 0 && e.key === 'ArrowUp' ? hits.length - 1 : at + (e.key === 'ArrowDown' ? 1 : -1)); }
  });
  $('q').addEventListener('blur', () => setTimeout(() => { if (hits.length) list([]); }, 150));
  $('find').addEventListener('submit', async e => {
    e.preventDefault();
    clearTimeout(timer);
    const spot = Search.point($('q').value);
    if (spot) { $('q').blur(); return place(...spot, {}); }
    if (!hits.length) await look();
    if (hits.length) pick(hits[Math.max(at, 0)]);
  });
  $('near').addEventListener('click', () => {
    if (!navigator.geolocation) return tell(t.nearFail);
    navigator.geolocation.getCurrentPosition(p => place(p.coords.latitude, p.coords.longitude, { me: true }), () => tell(t.nearFail), { enableHighAccuracy: true, timeout: 12000 });
  });

  /* ---- buttons on the map ---- */
  const pressed = (id, on) => $(id).setAttribute('aria-pressed', on);
  const caption = () => { $('when').textContent = $('old').getAttribute('aria-pressed') === 'true' ? t.oldSay : Sky.day ? fill(t.photoOf, { day: date(Sky.day) }) : ''; };
  $('play').addEventListener('click', () => Sky.play(!Sky.playing));
  $('old').addEventListener('click', () => { const on = $('old').getAttribute('aria-pressed') !== 'true'; pressed('old', on); Sky.old(on, D.frame); caption(); });
  $('streets').addEventListener('click', () => {
    const on = $('streets').getAttribute('aria-pressed') !== 'true';
    pressed('streets', on);
    Sky.road(on, () => { pressed('streets', false); $('wait').textContent = t.streetFail; setTimeout(() => { $('wait').textContent = ''; }, 3500); });
  });

  /* ---- everything that depends on the language ---- */
  function steps(id, title, rows, ...after) {
    $(id).replaceChildren(h('h2', null, title), h('ol', null, rows.map(([a, b]) => { const p = h('p'); p.innerHTML = b; return h('li', null, h('h3', null, a), p); })), ...after.filter(Boolean));
  }
  function logTable() {
    const did = e => e.photo ? `${t.logDid}, ${t.logPhoto}` : e.season ? t.logDid : e.new.length ? t.logCloud : t.logNo;
    const when = d => date(d, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    return h('table', { className: 'log' }, h('thead', null, h('tr', null, t.logHead.map(x => h('th', { scope: 'col' }, x)))),
      h('tbody', null, D.status.log.slice(0, 6).map(e => h('tr', null, h('td', null, when(e.at)), h('td', null, e.new.length ? String(e.new.length) : t.logNone), h('td', null, did(e))))));
  }
  function sections() {
    steps('before', t.beforeTitle, t.before, line(t.beforeNote));
    if (!D) return;
    const s = D.status, when = date(s.checked, { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }), late = Date.now() - new Date(s.checked) > 3 * 864e5;
    steps('auto', t.autoTitle, t.auto, line(fill(late ? t.late : t.lastLook, { when, day: date(s.newest_pass) })), logTable());
    const { alarms, came_true: right } = D.proof.total, found = Math.round(100 * D.proof.detector['2021, unseen blocks inside lakes']['built cells found']);
    const bar = (share, text) => h('div', { className: 'meter' }, h('span', null, text), h('i', { style: `--w:${share}%`, 'aria-hidden': 'true' }));
    $('sure').replaceChildren(h('h2', null, t.sureTitle), line(t.sureSay), h('div', { className: 'bars' }, bar(100 * right / alarms, fill(t.sureBars[0], { a: alarms, b: right })),
      bar(s.totals.lost_second_witness, fill(t.sureBars[1], { n: s.totals.lost_second_witness })), bar(found, fill(t.sureBars[2], { n: found }))), line(t.sureNote));
  }
  function speak() {
    t = WORDS[lang];
    document.documentElement.lang = lang;
    $('lang').textContent = t.other; $('lang').lang = lang === 'ta' ? 'en' : 'ta';
    $('q').placeholder = t.placeholder; $('q').setAttribute('aria-label', t.placeholder); $('near').textContent = t.near;
    $('old').textContent = t.old; $('streets').textContent = t.streets; $('play').textContent = Sky.playing ? t.stop : t.play;
    $('map').setAttribute('aria-label', t.mapLabel);
    $('foot').replaceChildren(...t.foot.map(x => line(x)));
    if (D) {
      $('strip').replaceChildren(...D.status.photos.map((d, i, all) => h('button', { type: 'button', value: d, onclick: () => { Sky.play(false); Sky.show(d); }, 'aria-pressed': String(d === Sky.day) }, i === all.length - 1 ? t.now : d.slice(0, 4))));
      Sky.labels = [
        ...D.areas.filter(a => !/Metropolitan/.test(a[0])).map(a => ({ text: lang === 'ta' ? a[1] || a[0] : a[0], lat: a[2], lon: a[3], from: a[4] === 1 ? 10 : 13 })),
        ...D.lakes.filter(l => l.en).map(l => ({ text: nameOf(l), lat: l.lat, lon: l.lon, lake: l.id, from: l.ha > 60 ? 12 : l.ha > 5 ? 14 : 15 })),
      ].sort((a, b) => (a.from - b.from) || (!!b.lake - !!a.lake));
      caption();
    }
    sections();
  }
  $('lang').addEventListener('click', () => { lang = lang === 'ta' ? 'en' : 'ta'; memory.set('lang', lang); list([]); speak(); if (D) route(false); });

  /* ---- start ---- */
  async function begin() {
    speak();
    $('wait').textContent = t.loading;
    Sky.start({ onLake: id => open(`#lake-${id}`), onPatch: no => open(`#spot-${no}`), onSpot: (lat, lon) => place(lat, lon, {}),
      onPlay: on => { $('play').textContent = on ? t.stop : t.play; },
      onDay: d => { for (const b of $('strip').children) { const on = b.value === d; b.setAttribute('aria-pressed', on); if (on) $('strip').scrollTo({ left: b.offsetLeft - 120, behavior: 'smooth' }); } caption(); } });
    try {
      const [lakes, outlines, found, status, frame, proof, areas] = await Promise.all(['lakes', 'outlines', 'spots', 'status', 'ground', 'proof', 'areas'].map(n => load(`${n}.json`)));
      const api = await fetch('config.json').then(r => r.json()).then(c => c.api, () => '');
      D = { api, lakes, status, frame, proof, areas, spots: found.features, byId: new Map(lakes.map(l => [l.id, l])), byNo: new Map(found.features.map(f => [f.properties.no, f])), outline: new Map(outlines.features.map(f => [f.id, f.geometry])) };
      Sky.days = status.photos;
      speak();
      Sky.draw(lakes, outlines, found);
      addEventListener('hashchange', () => route());
      await Promise.all([Sky.show(status.photos.at(-1)), route()]);
      $('wait').textContent = '';
      setTimeout(() => index().catch(() => {}), 1500);
    } catch (e) { console.error(e); $('wait').textContent = t.loadFail; }
  }
  begin();
})();
