/* Small tools for every part of the page: making elements, words in two languages, numbers and dates. */
export const $ = id => document.getElementById(id);

export const h = (tag, props, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) if (v != null) k in e ? e[k] = v : e.setAttribute(k, v);
  e.append(...kids.flat(2).filter(k => k != null && k !== false));
  return e;
};
export const svg = (tag, props, ...kids) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(props || {})) if (v != null) e.setAttribute(k, v);
  e.append(...kids.flat().filter(k => k != null && k !== false));
  return e;
};

const ICONS = {
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.4 15.4 20 20', near: 'M12 3v3M12 18v3M3 12h3M18 12h3M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z', back: 'M14.5 5 7.5 12l7 7', play: 'M8 5.5v13l10.5-6.5z', stop: 'M8 6v12M16 6v12',
  in: 'M12 5v14M5 12h14', out: 'M5 12h14', old: 'M12 3.5c3.5 4.3 5.5 7 5.5 9.8a5.5 5.5 0 0 1-11 0c0-2.8 2-5.5 5.5-9.8zM9.5 13.5a2.6 2.6 0 0 0 2.4 2.5', go: 'M5 12h13M13 6.5 18.5 12 13 17.5', share: 'M12 15V4M8 7.5 12 3.5l4 4M6 12v7.5h12V12',
  poster: 'M6 3.5h12v17H6zM9 8h6M9 12h6M9 16h3.5', listen: 'M4.5 9.5v5h3.5l4.5 4v-13L8 9.5zM16 9a4.2 4.2 0 0 1 0 6M18.3 6.5a7.8 7.8 0 0 1 0 11', letter: 'M4 6h16v12H4zM4.5 6.5 12 13l7.5-6.5', sharp: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z', tick: 'M5 12.5 10 17.5 19.5 7',
};
export const icon = name => svg('svg', { viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true' }, svg('path', { d: ICONS[name] }));

export const memory = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } } };
export const load = (path, as = 'json') => fetch(`data/${path}`).then(r => { if (!r.ok) throw Error(`${path}: ${r.status}`); return r[as](); });
export const once = make => { let kept; return () => kept || (kept = make().catch(e => { kept = null; throw e; })); };

/* The language in use. English unless you press the button. */
export const tongue = { code: memory.get('lang') === 'ta' ? 'ta' : 'en', get t() { return WORDS[this.code]; } };

export const fill = (text, v) => text.replace(/{(\w+)}/g, (_, k) => v[k]);
export const ha = n => n.toLocaleString('en-IN', { maximumFractionDigits: n < 1 ? 2 : n < 100 ? 1 : 0 });
export const date = (d, o = { day: 'numeric', month: 'short', year: 'numeric' }) => new Date(d.length > 10 ? d : `${d}T06:00:00Z`).toLocaleDateString(tongue.code === 'ta' ? 'ta-IN' : 'en-IN', { timeZone: 'Asia/Kolkata', ...o });
export const month = d => date(d, { month: 'short', year: 'numeric' });
export const upper = s => s[0].toUpperCase() + s.slice(1);
export const metres = m => (m < 20 ? Math.max(1, Math.round(m)) : Math.round(m / 10) * 10).toLocaleString('en-IN');
export function nameOf(l, code = tongue.code) {
  if (code === 'ta') return l.ta || l.en || fill(WORDS.ta.unnamed, { kind: WORDS.ta.kinds[l.kind], near: l.near_ta || l.near });
  return l.en || fill(WORDS.en.unnamed, { kind: WORDS.en.kinds[l.kind], near: l.near });
}
/* The name inside an English sentence: "the marsh near Karanai", but "Puzhal Lake". */
export const inText = l => tongue.code === 'en' && !l.en ? `the ${l.kind} near ${l.near}` : nameOf(l);
export const builtShare = l => Math.min(100, Math.round(100 * l.built_now / l.ha));
/* On the map a lake counts as missing from half hard ground. In words we say "Missing" only from three quarters, before that "Mostly gone". */
export const called = l => l.status === 'missing' && builtShare(l) < 75 ? 'mostly' : l.status;
/* Room for words beside the map: laptops, and phones held sideways. The same rule is in style.css. */
export const wide = () => innerWidth >= 900 || (innerWidth >= 640 && innerHeight < 520);
export const column = () => Math.min(476, innerWidth * .54);
