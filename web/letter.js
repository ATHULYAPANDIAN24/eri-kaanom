/* A ready letter for fresh changes: it asks the government to look, and blames nobody.
   The Chief Minister's helpline passes a petition on to the office in charge, so nobody has to know which office that is.
   Nothing is sent or kept by this page: you add your name, copy the letter and send it yourself. */
import { $, h, tongue, fill, ha, date, inText } from './ui.js';

const HELPLINE = 'https://cmhelpline.tnega.org/portal/en/home', MOST = 5;

/* `spots`: fresh spots inside lake `l`. `proof`: how our alarms did in the test. `site`: where the photos can be seen. */
export function letter(l, spots, proof, site) {
  const t = tongue.t.letter, all = [...spots].sort((a, b) => b.ha - a.ha), list = all.slice(0, MOST);
  const place = p => fill(t.place, { n: ha(p.ha), at: `${p.lat}, ${p.lon}`, a: date(p.photo[0]), b: date(p.photo[1]), map: `https://www.google.com/maps?q=${p.lat},${p.lon}`, photos: `${site}#spot-${p.no}-${Math.round(p.lat * 1e5)}-${Math.round(p.lon * 1e5)}` });
  return [fill(t.top, { lake: inText(l) }), t.saw,
    ...list.map(place), all.length > MOST && fill(t.rest, { n: all.length - MOST, link: `${site}#lake-${l.id}` }),
    [t.please, ...t.points.map((p, i) => `${i + 1}. ${p}`)].join('\n'), fill(t.fair, { a: proof.came_true, b: proof.alarms }), t.sign].filter(Boolean).join('\n\n');
}

export function showLetter(l, spots, proof) {
  const sheet = $('sheet'), t = tongue.t, w = t.letter, status = h('p', { className: 'note', role: 'status' }, w.how);
  const site = /github\.io$|cloudfront\.net$/.test(location.hostname) ? location.origin + location.pathname : document.querySelector('meta[property="og:url"]')?.content || location.href.split('#')[0];
  const paper = h('textarea', { spellcheck: false, 'aria-label': w.title, value: letter(l, spots, proof, site) });
  const copy = async () => {
    try { await navigator.clipboard.writeText(paper.value); } catch { paper.select(); if (!document.execCommand('copy')) { status.textContent = w.hold; return; } }
    status.textContent = w.copied;
  };
  const first = h('button', { type: 'button', className: 'loud', onclick: copy }, w.copy);
  sheet.replaceChildren(h('h2', null, w.title), h('p', null, w.say), paper, h('div', { className: 'row' }, first,
    h('a', { className: 'btn', href: HELPLINE, target: '_blank', rel: 'noopener' }, w.open), h('a', { className: 'btn', href: 'tel:1100' }, w.call)),
  status, h('button', { type: 'button', onclick: () => sheet.close() }, t.close2));
  first.autofocus = true;                 // the button, not the letter: a phone would cover that with its keyboard. Set only here, because a frame refuses it on the way in
  sheet.showModal();
}
