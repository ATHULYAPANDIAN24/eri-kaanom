/* The whole page in a real browser. Needs: npm i --no-save playwright
   Most tests switch WebGL off: the page is the same, only the living map is replaced by photos, and they finish quickly.
   The last ones run the 3D map itself, drawn by the processor. */
const { test, before, after, describe } = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const { chromium } = require('playwright'), serve = require('./serve.js');
const WEB = path.join(__dirname, '../web'), read = f => JSON.parse(fs.readFileSync(path.join(WEB, 'data', f)));
const SIZES = { small: [360, 640], phone: [390, 844], sideways: [844, 390], tablet: [700, 900], short: [1366, 610], laptop: [1366, 768], big: [1920, 1080] };      // short: a laptop with browser bars
const TAMIL = /[\u0b80-\u0bff]/;
let server, root, plain, living;

before(async () => {
  server = await serve(0, WEB);
  root = `http://127.0.0.1:${server.address().port}/`;
  [plain, living] = await Promise.all([chromium.launch({ args: ['--disable-gpu', '--disable-3d-apis'] }), chromium.launch({ args: ['--enable-unsafe-swiftshader'] })]);
});
after(async () => { await Promise.all([plain.close(), living.close()]); server.close(); });

/* `early`: comes back at once, before anything has loaded. */
async function open(hash = '', { lang, size = 'phone', map = false, route, query = '', early = false, ...more } = {}) {
  const [width, height] = SIZES[size], phone = width < 900;
  const context = await (map ? living : plain).newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, ...more });
  if (lang) await context.addInitScript(l => { localStorage.lang ??= l; }, lang);
  const page = await context.newPage();
  if (map) page.setDefaultTimeout(60000);
  page.problems = [];
  page.on('pageerror', e => page.problems.push(e.message));
  page.on('response', r => { if (r.status() >= 400) page.problems.push(`${r.status()} ${r.url()}`); });
  if (route) await route(page);
  await page.goto(root + (query || (map ? '?quality=low' : '')) + hash, { waitUntil: early ? 'commit' : 'load' });
  if (early) return page;
  await page.waitForFunction(() => /\b(alive|flat)\b/.test(document.documentElement.className), null, { timeout: 60000 });
  if (hash) await page.waitForSelector('#card h1');
  return page;
}
/* Keeps files back until go() is called: the first seconds on slow mobile data, for as long as a test likes. */
function slow(files) {
  let go;
  const come = new Promise(done => { go = done; });
  return { go, route: page => page.route(files, async r => { await come; await r.continue().catch(() => {}); }) };
}
/* Can it really be seen, or is it still faded out? */
const shown = (page, what) => page.waitForFunction(w => { let e = document.querySelector(w), o = 1; if (!e?.innerText && !e?.querySelector('input,svg')) return false; for (; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.visibility === 'hidden' || s.display === 'none') return false; o *= s.opacity; } return o > .95; }, what);
const text = (page, what) => page.locator(what).first().innerText();
const reads = (page, what, words) => page.waitForFunction(([w, t]) => document.querySelector(w)?.innerText === t, [what, words]);      // words fade in, so wait until they can be read
const search = async (page, words) => { await page.fill('#q', words); await page.waitForSelector('#hits li[role=option]'); await page.press('#q', 'Enter'); };
const fine = async page => { assert.deepEqual(page.problems, []); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= page.viewportSize().width, 'scrolls sideways'); await page.context().close(); };
const go = (page, id, at) => page.evaluate(([i, q]) => { const s = document.getElementById(i); scrollTo(0, s.offsetTop + Math.max(0, s.offsetHeight - innerHeight) * q); }, [id, at]);

describe('without WebGL', { concurrency: 4 }, () => {
  test('English first; Tamil only after pressing its button, and it is remembered', async () => {
    const p = await open();
    assert.equal(await p.getAttribute('html', 'lang'), 'en');
    assert.equal(await text(p, 'h1'), 'Was your street a lake?');
    const tamil = await p.evaluate(() => { const out = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (walk.nextNode()) { const e = walk.currentNode.parentElement; if (/[\u0b80-\u0bff]/.test(walk.currentNode.data) && !e.closest('#lang,.script,script')) out.push(walk.currentNode.data); } return out; });
    assert.deepEqual(tamil, []);
    await p.click('#lang');
    assert.equal(await p.getAttribute('html', 'lang'), 'ta');
    assert.match(await text(p, 'h1'), TAMIL);
    await p.reload();
    await p.waitForFunction(() => document.documentElement.lang === 'ta' && /[\u0b80-\u0bff]/.test(document.querySelector('h1').innerText));
    await p.click('#lang');
    assert.equal(await text(p, 'h1'), 'Was your street a lake?');
    await fine(p);
  });

  test('a phone set to Tamil still gets English first', async () => {
    const p = await open('', { locale: 'ta-IN' });
    assert.equal(await text(p, 'h1'), 'Was your street a lake?');
    await fine(p);
  });

  test('search a lake and read its card', async () => {
    const p = await open();
    await search(p, 'korattoor lake');
    await p.waitForFunction(() => /^#lake-\d+$/.test(location.hash) && document.querySelector('#card .chart'));
    assert.match(await text(p, '#card h1'), /Korattur Lake/);
    assert.match(await text(p, '.facts'), /hectares/);
    assert.match(await text(p, '.vessel'), /\d+%/);
    await fine(p);
  });

  test('search a street and get an answer about that spot', async () => {
    const p = await open();
    await search(p, 'gandhi street perungudi');
    await p.waitForFunction(() => /^#at-\d+-\d+$/.test(location.hash) && /Gandhi/.test(document.querySelector('#card h1')?.innerText));
    assert.match(await text(p, '.say'), /^(Yes|Careful|No lake)/);
    await fine(p);
  });

  test('the example buttons lead to an answer', async () => {
    const p = await open();
    const names = await p.locator('#tries a').allInnerTexts();
    assert.equal(names.length, 4);
    for (const name of names) {
      await p.click(`#tries a:text-is("${name}")`);
      await p.waitForFunction(() => /^#(at|lake)-/.test(location.hash) && document.querySelector('#card .say'));
      await p.click('#back');
      await p.waitForFunction(() => document.documentElement.classList.contains('story'));
    }
    await fine(p);
  });

  test('Kannagi Nagar: careful, two lakes are gone, and one tap opens the nearest of them', async () => {
    const p = await open();
    await search(p, 'kannagi nagar');
    await p.waitForSelector('.around li');
    const [, n] = /^Careful\.\s+(\d+) lakes within a kilometre are mostly hard ground now\.$/.exec(await text(p, '#card .say')), near = await text(p, '.around');
    assert.match(near, /Kannagi Nagar Kulam/);
    assert.equal(await p.locator('.around .bad').count(), +n);                             // every lake that was counted can be seen in the list
    await p.click('text=See the pond near Kannagi Nagar');
    await p.waitForFunction(() => location.hash === '#lake-478' && /^Missing\./.test(document.querySelector('#card .say')?.innerText));
    await p.goBack();
    await p.click('.around a >> nth=0');
    await p.waitForFunction(() => /^#lake-/.test(location.hash) && location.hash !== '#lake-478');
    await fine(p);
  });

  test('a spot next to it, tapped and not searched, keeps its own answer, with the lakes around it below', async () => {
    const p = await open('#at-1292775-8023980');
    assert.equal(await text(p, '#card .say'), 'No lake seen here.');
    assert.match(await text(p, '.around'), /missing/i);
    await fine(p);
  });

  test('half hard ground is "mostly gone", not "missing", on the card and on the poster', async () => {
    const half = l => { const n = Math.round(100 * l.built_now / l.ha); return l.status === 'missing' && n > 50 && n < 70; }, l = read('lakes.json').find(half);
    const p = await open(`#lake-${l.id}`);
    assert.match(await text(p, '#card .say'), /^Mostly gone\.\s+[56]\d% of it is hard ground today\.$/);
    await p.click('text=Missing poster');
    await p.waitForSelector('#sheet img');
    assert.match(await p.getAttribute('#sheet img', 'alt'), /^PART MISSING: /);
    await fine(p);
  });

  test('a marsh that became sheds: inside, with a photo of the place', async () => {
    const p = await open('#at-1286580-8021210');
    assert.match(await text(p, '.say'), /Yes\.\s+This spot is inside the marsh near Karanai/);
    assert.equal(await p.locator('#sky #plain').count(), 1);
    const box = await p.locator('#plain').boundingBox(), spot = async () => (await p.evaluate(() => location.hash)).match(/\d+/g).map(Number), before = await spot();
    await p.mouse.click(box.x + box.width * .75, box.y + box.height * .5);                   // the photo can be tapped like the map: a quarter of its width further east
    await p.waitForFunction(old => location.hash !== old, `#at-${before.join('-')}`);
    const after = await spot();
    assert.ok(Math.abs(after[0] - before[0]) < 30 && after[1] - before[1] > 150 && after[1] - before[1] < 900, `${before} ${after}`);
    await fine(p);
  });

  for (const lang of ['en', 'ta']) test(`nothing sticks out and no text is tiny (${lang})`, async () => {
    await Promise.all(Object.keys(SIZES).map(async size => {
      const p = await open('', { lang, size });
      const check = where => p.evaluate(async at => {                                 // #tries is a row you push sideways, so its buttons may lie outside
        await Promise.all(document.getAnimations().filter(a => a.effect.getComputedTiming().endTime < 5000).map(a => a.finished.catch(() => {})));      // cards slide in first
        const out = [], line = document.createRange(), wide = innerWidth + 1;
        if (document.documentElement.scrollWidth > innerWidth) out.push(`${at}: page ${document.documentElement.scrollWidth} wide`);
        for (const e of document.querySelectorAll('h1,h2,h3,p,small,dt,dd,b,em,span,button,a,li,td,label,text')) {
          if (!e.firstChild || ![...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) || !e.getClientRects().length) continue;
          line.selectNodeContents(e);
          const r = line.getBoundingClientRect(), px = parseFloat(getComputedStyle(e).fontSize);
          if ((r.right > wide || r.left < -1) && !e.closest('#tries')) out.push(`${at}: "${e.textContent.slice(0, 40)}" from ${Math.round(r.left)} to ${Math.round(r.right)}`);
          if (px < 12.9) out.push(`${at}: "${e.textContent.slice(0, 40)}" is ${px}px`);
        }
        return out;
      }, where);
      const wrong = await check('story');
      wrong.push(...await p.evaluate(() => [...document.querySelectorAll('.pane')].flatMap(pane => {             // every chapter fits its screen, under the name board
        const box = pane.getBoundingClientRect(), id = pane.parentElement.id, kids = [...pane.children].filter(e => e.getClientRects().length), sign = document.getElementById('sign').getBoundingClientRect().bottom;
        const top = kids[0].offsetTop, end = Math.max(...kids.map(e => e.offsetTop + e.offsetHeight)), flat = kids.filter(e => e.scrollHeight > e.clientHeight + 4 && getComputedStyle(e).overflowY !== 'visible');
        return [top < sign - 4 && `${id}: starts at ${top}, the name board ends at ${sign}`, end > box.height + 1 && `${id}: ends at ${end} of ${box.height}`, ...flat.map(e => `${id}: ${e.id || e.tagName} is squashed`)].filter(Boolean);
      })));
      for (const hash of ['#lake-3', '#lake-318', '#spot-10001', '#at-1286580-8021210', '#new', '#map']) {
        await p.evaluate(h => { document.querySelector('#card').replaceChildren(); location.hash = h; }, hash);
        await p.waitForSelector('#card h1');
        wrong.push(...await check(hash));
      }
      assert.deepEqual(wrong, [], `${lang} ${size}`);
      await fine(p);
    }));
  });

  test('buttons are big enough for a thumb', async () => {
    const p = await open('#lake-123');
    const small = () => p.evaluate(() => [...document.querySelectorAll('button,.btn,input[type=search]')].filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden').map(e => [e.textContent || e.id, e.getBoundingClientRect()]).filter(([, r]) => r.height < 40 || r.width < 40).map(([n, r]) => `${n} ${Math.round(r.width)}x${Math.round(r.height)}`));
    assert.deepEqual(await small(), []);
    await p.click('#back');
    await p.waitForFunction(() => document.documentElement.classList.contains('story'));
    assert.deepEqual(await small(), []);
    await fine(p);
  });

  test('every chapter shows its words and its own picture', async () => {
    const p = await open(), seen = new Set(), totals = read('status.json').totals, proof = read('proof.json').total;
    const says = { all: `${totals.places}`, gone: `${totals.status.missing}`, marsh: 'Karanai', grounds: `${totals.lost_ha}`, robot: 'satellite', proof: `${proof.came_true}`, end: 'street' };
    for (const id of ['all', 'breathe', 'gone', 'marsh', 'grounds', 'robot', 'proof', 'end']) {
      await go(p, id, .5);
      await p.waitForSelector(`#${id} .pane.on`);
      if (says[id]) await p.waitForFunction(([i, w]) => document.querySelector(`#${i} .pane`).textContent.includes(w), [id, says[id]]);
      seen.add(await p.evaluate(() => document.querySelector('#sky').style.backgroundImage));
    }
    assert.equal(seen.size, 8);
    assert.ok([...seen].every(s => s.includes('-tall.webp')));
    await fine(p);
  });

  test('the five checks: ticks stay after closing the page', async () => {
    const p = await open();
    assert.equal(await p.locator('#before input[type=checkbox]').count(), 5);
    await p.locator('#before input[type=checkbox]').nth(1).check();
    await p.reload();
    await p.waitForSelector('#before input[type=checkbox]');
    assert.equal(await p.locator('#before input[type=checkbox]').nth(1).isChecked(), true);
    assert.match(await p.locator('#before').innerText(), /survey number/);
    await fine(p);
  });

  test('Tamil: every card, no English sentence left', async () => {
    const p = await open('', { lang: 'ta' });
    for (const hash of ['#new', '#lake-3', '#spot-10001', '#at-1300000-8020000', '#map']) {
      await p.evaluate(h => { document.querySelector('#card').replaceChildren(); location.hash = h; }, hash);
      await p.waitForSelector('#card h1');
      const left = (await text(p, '#card')).split('\n').filter(l => /\b(the|this|since|water|spot)\b/i.test(l));
      assert.deepEqual(left, [], hash);
    }
    await fine(p);
  });

  test('missing poster opens as a picture', async () => {
    const p = await open('#lake-123');
    await p.click('text=Missing poster');
    await p.waitForSelector('#sheet img');
    assert.deepEqual(await p.$eval('#sheet img', async i => { await i.decode(); return [i.naturalWidth, i.naturalHeight]; }), [1080, 1350]);
    await p.click('#sheet button:last-of-type');
    assert.equal(await p.locator('#sheet[open]').count(), 0);
    await fine(p);
  });

  test('fresh hard ground: a letter to the government, ready to copy; older ground has none', async () => {
    const data = read('spots.json'), [fresh, older] = data.features.filter(f => f.properties.kind === 'lost').map(f => f.properties), other = data.features.map(f => f.properties).find(p => Math.abs(p.lat - fresh.lat) > .05);
    fresh.kind = 'new';                                                                      // one old spot plays a fresh one, so that this runs in every season
    const route = page => page.route('**/data/spots.json', r => r.fulfill({ json: data })), at = p => `${Math.round(p.lat * 1e5)}-${Math.round(p.lon * 1e5)}`;
    const p = await open(`#spot-${fresh.no}`, { size: 'small', route, permissions: ['clipboard-read', 'clipboard-write'] });
    for (const hash of [`#lake-${fresh.lake}`, `#spot-${fresh.no}`]) {
      await p.evaluate(h => { document.querySelector('#card').replaceChildren(); location.hash = h; }, hash);
      await p.click('text=Ask the government to check');
      const words = await p.inputValue('#sheet textarea');
      assert.ok(words.includes(`${fresh.lat}, ${fresh.lon}`) && words.includes(`https://athulyapandian24.github.io/eri-kaanom/#spot-${fresh.no}-${at(fresh)}`), words);
      assert.equal(await p.evaluate(() => document.activeElement.textContent), 'Copy the letter');      // not the letter itself, or the phone's keyboard would cover it
      assert.deepEqual(await p.$$eval('#sheet a', a => a.map(e => e.href)), ['https://cmhelpline.tnega.org/portal/en/home', 'tel:1100']);
      const [wide, high, read] = await p.$eval('#sheet', s => [s.scrollWidth - s.clientWidth, s.getBoundingClientRect().height, s.querySelector('textarea').scrollTop]);
      assert.ok(wide <= 0 && high <= 640, `${wide} ${high}`);
      assert.equal(read, 0, 'the letter opens at its beginning');
      await p.fill('#sheet textarea', `${words} A. Kumar`);
      await p.click('text=Copy the letter');
      await p.waitForFunction(() => /^Copied/.test(document.querySelector('#sheet [role=status]').textContent));
      assert.equal(await p.evaluate(() => navigator.clipboard.readText()), `${words} A. Kumar`);
      await p.click('#sheet > button');
      assert.equal(await p.locator('#sheet[open]').count(), 0);
    }
    /* The link in a letter: the spot itself; once its number is gone, or means another place, the same ground. */
    for (const [hash, say] of [[`#spot-${fresh.no}-${at(fresh)}`, /New this season/], [`#spot-9999999-${at(fresh)}`, /inside/], [`#spot-${other.no}-${at(fresh)}`, /inside/], [`#spot-${older.no}`, /Gone/]]) {
      await p.evaluate(h => { document.querySelector('#card').replaceChildren(); location.hash = h; }, hash);
      assert.match(await text(p, '#card .say'), say, hash);
      assert.equal(await p.locator('#card .wide').count(), say.source === 'New this season' ? 1 : 0, hash);
    }
    await fine(p);
  });

  test('share copies the link where the phone has no share menu', async () => {
    const p = await open('#lake-123', { size: 'laptop', permissions: ['clipboard-read', 'clipboard-write'] });
    await p.evaluate(() => { delete Navigator.prototype.share; });
    await p.click('text=Share');
    await p.waitForFunction(() => /copied/i.test(document.querySelector('#card').innerText));
    assert.match(await p.evaluate(() => navigator.clipboard.readText()), /#lake-123$/);
    await fine(p);
  });

  test('outside the map, nonsense and a refused location get a plain sentence', async () => {
    const p = await open();
    await p.fill('#q', '28.6139, 77.2090');
    await p.press('#q', 'Enter');
    await p.waitForSelector('#hits .none');
    assert.match(await text(p, '#hits'), /outside our map/);
    await p.fill('#q', 'qqxxqqvv');
    await p.waitForFunction(() => /Nothing found/.test(document.querySelector('#hits').innerText));
    await p.click('#near');
    await p.waitForFunction(() => /did not share/.test(document.querySelector('#hits').innerText));
    await fine(p);
  });

  test('near me asks the phone and checks that spot', async () => {
    const p = await open('', { geolocation: { latitude: 13.165, longitude: 80.18 }, permissions: ['geolocation'] });
    await p.click('#near');
    await p.waitForFunction(() => /Where you are/.test(document.querySelector('#card').innerText));
    assert.match(await text(p, '.say'), /inside Puzhal Lake/);
    await fine(p);
  });

  test('following a lake sends its number, and only shows where an API is set', async () => {
    const p = await open('#lake-2');
    assert.equal(await p.locator('.follow').count(), 0);
    await fine(p);
    const sent = [], q = await open('#lake-2', { route: async page => {
      await page.route('**/config.json', r => r.fulfill({ json: { api: 'https://api.example' } }));
      await page.route('https://api.example/follow', r => { sent.push(r.request().postDataJSON()); return r.fulfill({ json: { say: 'Check your inbox and press confirm.' }, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }); });
    } });
    await q.fill('.follow input', 'someone@example.com');
    await q.click('.follow button');
    await q.waitForFunction(() => /press confirm/.test(document.querySelector('.follow').innerText));
    assert.deepEqual(sent, [{ email: 'someone@example.com', lake: 2 }]);
    await fine(q);
  });

  test('slow data: the first screen is there at once, and an early tap is not lost', async () => {
    for (const files of ['**/data/**', '**/app.js']) {                                        // before the data has come, and even before the script
      const rest = slow(files), p = await open('', { early: true, route: rest.route });
      for (const what of ['#hero h1', '#find', '#tries', '#wait']) await shown(p, what);
      assert.equal(await text(p, 'h1'), 'Was your street a lake?');
      assert.equal(await text(p, '#wait'), 'Loading the map…');
      if (files === '**/data/**') await p.waitForFunction(() => document.documentElement.classList.contains('js'));
      await p.tap('#tries a >> nth=1');
      await p.waitForFunction(() => /^#at-/.test(location.hash));
      if (files === '**/data/**') await shown(p, '#card .wait');
      rest.go();
      await p.waitForSelector('#card h1');
      assert.match(await text(p, '#card h1'), /^Kannagi Nagar/);
      await p.waitForFunction(() => /\bflat\b/.test(document.documentElement.className) && document.querySelector('#plain'));
      await fine(p);
    }
  });

  test('slow data: a shared link says that it is loading, and the way back works meanwhile', async () => {
    const data = slow('**/data/**'), p = await open('#lake-20', { early: true, route: data.route });
    await shown(p, '#card .wait');
    assert.equal(await text(p, '#card'), 'Loading…');
    await p.click('#lang');
    assert.match(await text(p, '#card'), TAMIL);
    await p.click('#lang');
    await p.click('#back');
    await shown(p, '#hero h1');
    await p.goBack();
    await shown(p, '#card .wait');
    data.go();
    await p.waitForSelector('#card h1');
    assert.match(await text(p, '#card h1'), /Marsh near Karanai/);
    await fine(p);
  });

  test('slow data: typing says that the street names are on their way', async () => {
    const list = slow('**/search.json'), p = await open('', { route: list.route });
    await p.fill('#q', 'velachery');
    await p.waitForFunction(() => /Loading the street names/.test(document.querySelector('#hits').innerText));
    list.go();
    await p.waitForSelector('#hits li[role=option]');
    assert.match(await text(p, '#hits li[role=option]'), /^Velachery/);
    await fine(p);
  });

  test('no internet at the moment of asking: it says so, and asking again works', async () => {
    let off = true;
    const p = await open('', { route: page => page.route('**/ground.png', r => off ? r.abort() : r.continue()) });
    await p.click('#tries a >> nth=1');
    await p.waitForFunction(() => /did not load/.test(document.querySelector('#card').innerText));
    off = false;
    await p.click('#back');
    await p.click('#tries a >> nth=1');
    await p.waitForSelector('#card h1');
    assert.match(await text(p, '#card h1'), /^Kannagi Nagar/);
    await fine(p);
  });

  test('works with the keyboard alone', async () => {
    const p = await open('', { size: 'laptop' });
    await p.focus('#q');
    await p.keyboard.type('porur');
    await p.waitForSelector('#hits li');
    await p.keyboard.press('ArrowDown');
    assert.equal(await p.getAttribute('#q', 'aria-activedescendant'), 'hit-0');
    await p.keyboard.press('Enter');
    await p.waitForSelector('#card h1');
    assert.match(await text(p, '#card h1'), /Porur/);
    await fine(p);
  });

  test('if the data does not load, the page says so and the advice still works', async () => {
    const context = await plain.newContext(), p = await context.newPage();
    await p.route('**/lakes.json', r => r.abort());
    await p.goto(root);
    await p.waitForFunction(() => /did not load/.test(document.querySelector('#wait').textContent));
    assert.match(await p.locator('#before').innerText(), /survey number/);
    await context.close();
  });

  test('names from the open map are shown as text, never run as code', async () => {
    const p = await open('#lake-2', { route: page => page.route('**/lakes.json', async r => { const l = read('lakes.json'); l[1].en = '<img src=x onerror=window.bad=1>'; await r.fulfill({ json: l }); }) });
    assert.match(await text(p, '#card h1'), /<img/);
    assert.equal(await p.evaluate(() => window.bad), undefined);
    await fine(p);
  });
});

/* ---- the living map ---- */
const state = page => page.evaluate(async () => { const { world } = await import(new URL('world.js', document.baseURI)), { Sky } = await import(new URL('stage.js', document.baseURI)); return { year: world.year, red: world.red, beams: world.beams, photo: Sky.day, calm: world.calm, ripples: world.ripples.length, ...Sky.here() }; });
const settle = (page, want) => page.waitForFunction(async src => {
  const { world } = await import(new URL('world.js', document.baseURI)), { Sky } = await import(new URL('stage.js', document.baseURI)), v = { year: world.year, photo: Sky.day, busy: world.busy, beams: world.beams, ...Sky.here() };
  return new Function('v', `return ${src}`)(v);
}, want, { timeout: 60000, polling: 300 });

describe('with the 3D map', { concurrency: os.availableParallelism() < 4 ? 1 : 2 }, () => {
  test('scrolling moves the years: the marsh in 2017 and today', async () => {
    const p = await open('', { map: true });
    await go(p, 'gone', .8);
    await settle(p, 'v.beams > .8');
    await go(p, 'marsh', .02);
    await settle(p, 'v.year < 2017.4 && v.zoom > 13.5 && v.photo === "2017-02-10"');
    await reads(p, '#marsh .year', '2017');
    const early = parseFloat(await text(p, '#marsh .count div:nth-child(2) b'));
    await go(p, 'marsh', .95);
    await settle(p, 'v.year > 2026');
    await reads(p, '#marsh .year', '2026');
    assert.ok(parseFloat(await text(p, '#marsh .count div:nth-child(2) b')) > early + 20);
    await fine(p);
  });

  test('a search flies there, the years play, and the way back leads to the story', async () => {
    const p = await open('', { map: true, size: 'laptop' });
    await search(p, 'porur lake');
    await settle(p, 'Math.abs(v.lat - 13.03) < .03 && Math.abs(v.lon - 80.15) < .03 && v.zoom > 12.5');
    await p.click('#play');
    await settle(p, 'v.year < 2020');
    await settle(p, 'v.year > 2021');
    await p.click('#play');
    const { year } = await state(p);
    await p.waitForTimeout(600);
    assert.equal((await state(p)).year, year);
    await p.fill('#year', '2019.5');
    assert.match(await text(p, '#when'), /2019/);
    await p.click('#old');
    assert.equal(await p.getAttribute('#old', 'aria-pressed'), 'true');
    await p.click('#back');
    await settle(p, 'v.zoom < 12.2 && !v.busy');
    assert.equal(await p.evaluate(() => document.documentElement.className.includes('story') && !document.querySelector('#card').children.length), true);
    await fine(p);
  });

  test('slow data: the answer does not wait for the map, and stays put when the map arrives under it', async () => {
    const files = slow('**/basins.png'), p = await open('', { map: true, early: true, route: files.route }), marsh = read('lakes.json').find(l => l.id === 20);
    await p.evaluate(() => import(new URL('sky.js', document.baseURI)).then(() => 0));       // the map's code is there, but it cannot start yet: the most awkward moment to tap
    await p.tap('#tries a >> nth=2');
    await p.waitForSelector('#card .say');
    await reads(p, '#note', 'Loading the map…');
    await p.evaluate(() => { document.querySelector('#answer').scrollTop = 260; document.querySelector('#card h1').id = 'same'; });
    files.go();
    await p.waitForFunction(() => document.documentElement.classList.contains('alive'));
    const at = await state(p);
    assert.ok(Math.abs(at.lat - marsh.lat) < .02 && Math.abs(at.lon - marsh.lon) < .02 && at.zoom > 12.5, JSON.stringify(at));
    assert.deepEqual(await p.evaluate(() => [document.querySelectorAll('#card #same').length, document.querySelector('#answer').scrollTop, document.querySelector('#q').value]), [1, 260, 'Karanai marsh']);
    await p.waitForFunction(() => /^Photo: /.test(document.querySelector('#note').textContent));
    await fine(p);
  });

  test('a finger on the search list opens that place, not a lake behind the list', async () => {
    const p = await open('', { map: true });
    await p.fill('#q', 'kannagi nagar');
    await p.waitForSelector('#hits li[role=option]');
    const wanted = (await text(p, '#hits li')).split('\n')[0];
    await p.evaluate(async () => {                                                          // note every place where the map makes rings
      const { Sky } = await import(new URL('stage.js', document.baseURI)), splash = Sky.splash;
      window.rings = [];
      Sky.splash = function (lat, lon, more) { rings.push(`#at-${Math.round(lat * 1e5)}-${Math.round(lon * 1e5)}`); return splash.call(this, lat, lon, more); };
    });
    await p.tap('#hits li');
    await p.waitForSelector('#card h1');
    await p.waitForTimeout(900);                                                            // time enough for a lake behind the list to take over
    const hash = await p.evaluate(() => location.hash);
    assert.match(hash, /^#at-/);
    assert.deepEqual(await p.evaluate(h => rings.filter(r => r !== h), hash), [], 'the tap also reached the map');      // the ring on arrival is fine
    assert.equal((await text(p, '#card h1')).split('\n')[0], wanted);
    await fine(p);
  });

  test('a phone too weak for 3D gets photos by itself, and search goes on working', async () => {
    const p = await open('', { map: true });
    const pace = (took, times) => p.evaluate(async ([ms, n]) => { const { Sky } = await import(new URL('stage.js', document.baseURI)); Sky.fixed = false; while (n-- && !Sky.flat) Sky.pace(ms); return Sky.flat; }, [took, times]);
    assert.equal(await pace(900, 3), false, 'a few hiccups are no reason');
    assert.equal(await pace(20, 400), false);
    assert.equal(await pace(300, 60), true);
    assert.match(await p.getAttribute('html', 'class'), /\bflat\b/);
    assert.equal(await p.locator('#sky canvas').count(), 0);
    assert.match(await p.evaluate(() => document.getElementById('sky').style.backgroundImage), /stills\/hero-tall\.webp/);
    assert.equal(await text(p, '#wait'), 'The 3D map cannot run here. Search, answers and photos still work.');
    await go(p, 'marsh', .5);
    await p.waitForFunction(() => /marsh-tall/.test(document.getElementById('sky').style.backgroundImage));
    await go(p, 'hero', 0);
    await search(p, 'kannagi nagar');
    await p.waitForFunction(() => /^#at-/.test(location.hash) && /Kannagi/.test(document.querySelector('#card h1')?.innerText) && document.querySelector('#plain'));
    const old = await p.evaluate(() => location.hash);
    await p.touchscreen.tap(300, 200);                                                       // the photo that took the map's place can be tapped too
    await p.waitForFunction(h => /^#at-/.test(location.hash) && location.hash !== h && document.querySelector('#card h1'), old);
    await fine(p);
  });

  test('a tap on the map: a lake from high up, that very spot close to the ground', async () => {
    const p = await open('#map', { map: true, size: 'laptop' });
    await settle(p, 'v.zoom > 10.5 && !v.busy');
    await p.evaluate(async () => { const { Sky } = await import(new URL('stage.js', document.baseURI)); Sky.halt(); Sky.put({ lon: 80.151, lat: 13.034, zoom: 13, pitch: 0, bearing: 0 }); });
    await p.waitForTimeout(400);
    await p.mouse.click(683, 384);
    await p.waitForFunction(() => /^#lake-/.test(location.hash) && /Porur/.test(document.querySelector('#card h1')?.innerText));
    await p.evaluate(async () => { const { Sky } = await import(new URL('stage.js', document.baseURI)); Sky.halt(); Sky.put({ lon: 80.2, lat: 13, zoom: 16.5, pitch: 0, bearing: 0 }); });
    await p.waitForTimeout(400);
    await p.mouse.click(683, 384);
    await p.waitForFunction(() => /^#at-/.test(location.hash));
    const [, a, b] = /#at-(\d+)-(\d+)/.exec(await p.evaluate(() => location.hash));
    assert.ok(Math.abs(a / 1e5 - 13) < .002 && Math.abs(b / 1e5 - 80.2) < .002);
    await fine(p);
  });

  test('for people who switch motion off nothing moves by itself', async () => {
    const p = await open('', { map: true, reducedMotion: 'reduce' });
    const a = await state(p);
    await p.waitForTimeout(1200);
    const b = await state(p);
    assert.ok(a.calm && a.year === b.year && a.zoom === b.zoom && a.bearing === b.bearing);
    assert.equal(await p.evaluate(() => document.getAnimations().filter(x => x.playState === 'running').length), 0);
    await search(p, 'porur lake');
    await settle(p, 'Math.abs(v.lat - 13.03) < .03 && v.zoom > 12.5');
    await fine(p);
  });
});
