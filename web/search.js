/* Search that forgives spelling. Chennai names have no fixed English spelling: Velachery, Velacheri and
   Velaccheri are the same place. Letters that Tamil writes as one letter (k/g, t/d, p/b, s/ch/sh/j) count as one. */
const Search = (() => {
  const SAME = { eri: 'lake', aeri: 'lake', yeri: 'lake', lakes: 'lake', rd: 'road', st: 'street', str: 'street', ave: 'avenue', ngr: 'nagar',
    first: '1', second: '2', third: '3', '1st': '1', '2nd': '2', '3rd': '3', '4th': '4', '5th': '5', '6th': '6', '7th': '7', '8th': '8' };

  /* What people say, and what the map calls it. */
  const ALSO = [[/^t\.? ?nagar/i, 'thyagaraya nagar'], [/^omr\b/i, 'rajiv gandhi salai'], [/^ecr\b/i, 'east coast road'], [/^cmbt\b/i, 'koyambedu bus'], [/^gst road/i, 'grand southern trunk road'], [/^mount road/i, 'anna salai']];

  const sound = w => /[\u0b80-\u0bff]/.test(w) ? w : w
    .replace(/zh/g, 'l').replace(/(ch|sh|c(?=[ei])|j)/g, 's').replace(/[ck]h?|gh?|q/g, 'k').replace(/[td]h?/g, 't')
    .replace(/ph|f/g, 'p').replace(/bh?/g, 'p').replace(/w/g, 'v').replace(/x/g, 'ks')
    .replace(/ee|ea|y|ie/g, 'i').replace(/oo|ou|ow/g, 'u').replace(/ai|ei|ae/g, 'e').replace(/(.)\1+/g, '$1');

  const words = s => (s || '').normalize('NFC').toLowerCase().replace(/[.']/g, '').replace(/[^a-z0-9\u0b80-\u0bff]+/g, ' ').trim()
    .split(' ').filter(Boolean).map(w => SAME[w] || w);
  const keys = s => words(s).map(sound);

  /* Edit distance, giving up once it passes `most`. */
  function apart(a, b, most) {
    if (Math.abs(a.length - b.length) > most) return most + 1;
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
      if (Math.min(...next) > most) return most + 1;
      row = next;
    }
    return row[b.length];
  }

  const WEIGHT = { area: 5.6, lake: 5, college: 2, station: 2, airport: 2, hospital: 1, mall: 1, street: .5 };
  const FILLER = new Set(keys('lake pond marsh tank kulam kuttai tangal the of near'));     // words that should not decide a match

  /* entries: {name, ta, kind, near, size?} -> an index to pass to find(). size: hectares, for lakes. */
  const index = entries => entries.map(e => {
    const name = keys(e.name), more = name.filter(w => !FILLER.has(w)).length;
    return { e, more, name, raw: [words(e.name), words(e.ta)], ta: e.ta && e.ta !== e.name ? keys(e.ta) : [], near: keys(e.near), extra: (WEIGHT[e.kind] || 0) + Math.min(1.5, Math.log10(1 + (e.size || 0)) / 2) };
  });

  function match(q, list, last, loose) {
    let best = 0;
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      let s = 0;
      if (w === q) s = 10;
      else if (w.startsWith(q) && (last || q.length > 3)) s = FILLER.has(w) ? 3 : 6 + 3 * q.length / w.length;       // "ma" is the start of Madipakkam, not of "marsh"
      else if (q.length > 3 && w.includes(q)) s = 4;
      else if (loose && q.length > 3) { const most = q.length > 7 ? 2 : 1, d = apart(q, last ? w.slice(0, q.length + 1) : w, most); if (d <= most) s = 7 - 1.5 * d; }
      if (s && i === 0) s += 1.5;
      if (s > best) best = s;
    }
    return best;
  }

  const km = (a, b) => Math.hypot((a.lat - b.lat) * 110.6, (a.lon - b.lon) * 107.8);

  /* `said`: the words as typed. A name spelled like that, or starting like that, wins over one that only sounds like it. */
  const spelled = (said, l) => said.every(w => l.includes(w)) ? said.length === l.length ? 3 : .8 : said.every((w, i) => l.includes(w) || (i === said.length - 1 && l.some(x => x.startsWith(w)))) ? .9 : 0;
  function rank(idx, q, loose, said) {
    const long = q.filter(w => !FILLER.has(w)).length, out = [];
    for (const it of idx) {
      let total = 0;
      for (let i = 0; i < q.length; i++) {
        const last = i === q.length - 1, a = Math.max(match(q[i], it.name, last, loose), it.ta.length && match(q[i], it.ta, last, loose)), b = a > 4 ? 0 : .5 * match(q[i], it.near, last, loose);
        const s = Math.max(a, b);
        if (!s && !(long && FILLER.has(q[i]))) { total = 0; break; }
        total += s;
      }
      if (total) out.push([total / q.length + it.extra - .4 * Math.max(0, it.more - long) + (said ? Math.max(...it.raw.map(l => spelled(said, l))) : 0), it.e]);
    }
    return out.sort((a, b) => b[0] - a[0]);
  }

  /* "gandhi street perungudi": the last words name an area, so look for the first words close to it. */
  function closeTo(idx, q) {
    for (let k = 1; k < q.length; k++) {
      const tail = q.slice(-k).join(' '), area = idx.find(it => it.e.kind === 'area' && it.name.join(' ') === tail);
      if (area) return rank(idx.filter(it => it.e.kind !== 'area' && !it.e.lake && km(it.e, area.e) < 4), q.slice(0, -k), false).map(([s, e]) => [s - km(e, area.e), e]).sort((a, b) => b[0] - a[0]);
    }
    return [];
  }

  function find(idx, text, limit = 8) {
    const also = ALSO.find(([typed]) => typed.test(text.trim())), q = keys(also ? text.trim().replace(also[0], also[1]) : text.replace(/([a-z]{2})[cz]$/i, '$1'));      // "velac": wait for the h before deciding how the c sounds
    if (!q.length) return [];
    const have = new Set(), out = [];
    for (const step of [() => rank(idx, q, false, words(text)), () => closeTo(idx, q), () => rank(idx, q, true)]) {
      if (out.length >= 5) break;
      for (const [, e] of step()) if (!have.has(e)) { have.add(e); out.push(e); if (out.length >= limit) break; }
    }
    return out;
  }

  /* "12.93, 80.21" or a long Google Maps link -> [lat, lon] */
  function point(text) {
    const m = /(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{2,3}\.\d{3,})/.exec(decodeURIComponent((text || '').replace(/%(?![0-9a-f]{2})/gi, '')));
    return m ? [+m[1], +m[2]] : null;
  }
  return { index, find, keys, apart, point };
})();
if (typeof module !== 'undefined') module.exports = Search;
