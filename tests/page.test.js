/* The whole page in a real browser, on a phone and on a laptop. Needs: npm i --no-save playwright */
const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const WEB = path.join(__dirname, '../web'), TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
let server, browser, root;

before(async () => {
  server = http.createServer((q, r) => {
    const f = path.join(WEB, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!f.startsWith(WEB) || !fs.existsSync(f)) return r.writeHead(404).end();
    r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f));
  }).listen(0);
  root = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch();
});
after(async () => { await browser.close(); server.close(); });

async function open(hash = '', { lang = 'en', phone = true, ...more } = {}) {
  const context = await browser.newContext({ viewport: phone ? { width: 360, height: 740 } : { width: 1366, height: 768 }, isMobile: phone, hasTouch: phone, ...more });
  await context.addInitScript(l => { if (!localStorage.lang) localStorage.lang = l; }, lang);
  const page = await context.newPage();
  page.problems = [];
  page.on('pageerror', e => page.problems.push(e.message));
  page.on('response', r => { if (r.status() >= 400) page.problems.push(`${r.status()} ${r.url()}`); });
  await page.goto(root + hash);
  await page.waitForFunction(() => document.querySelector('#card h1') && document.querySelector('#wait').textContent === '');
  return page;
}
const text = (page, what) => page.locator(what).first().innerText();
const search = async (page, words) => { await page.fill('#q', words); await page.waitForSelector('#hits li'); await page.press('#q', 'Enter'); };
const fine = async page => { assert.deepEqual(page.problems, []); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= page.viewportSize().width, 'scrolls sideways'); await page.context().close(); };

test('search a lake, fly there, read its card', async () => {
  const p = await open();
  await search(p, 'korattoor lake');
  await p.waitForFunction(() => /^#lake-\d+$/.test(location.hash));
  await p.waitForSelector('.board');
  assert.match(await text(p, '.board'), /Korattur Lake/);
  assert.match(await text(p, '.facts'), /hectares/);
  await p.waitForSelector('.chart');
  await fine(p);
});

test('search a street and get a yes-or-no answer about that spot', async () => {
  const p = await open();
  await search(p, 'gandhi street perungudi');
  await p.waitForFunction(() => /^#at-\d+-\d+$/.test(location.hash) && /Gandhi/.test(document.querySelector('#card h1').innerText));
  assert.match(await text(p, '.say'), /^(Yes|Careful|No lake)/);
  await fine(p);
});

test('a marsh that became factories: inside, and what satellites say', async () => {
  const p = await open('#at-1286580-8021210');
  assert.match(await text(p, '.say'), /Yes\. This spot is inside the marsh near Karanai/);
  await fine(p);
});

test('nothing sticks out of a card, in both languages', async () => {
  await Promise.all(['en', 'ta'].flatMap(lang => [true, false].flatMap(phone => ['#home', '#lake-3', '#spot-10001', '#new'].map(async hash => {
    const p = await open(hash, { lang, phone });
    if (hash.startsWith('#lake')) await p.waitForSelector('.chart');
    const out = await p.evaluate(() => {
      const card = document.querySelector('#card'), edge = card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight) + 1, line = document.createRange();
      return [...card.querySelectorAll('h1,h2,p,small,dt,dd,b,em,span')].filter(e => { line.selectNodeContents(e); return line.getBoundingClientRect().right > edge; }).map(e => e.textContent);
    });
    assert.deepEqual(out, [], `${hash} ${lang} ${phone ? 'phone' : 'laptop'}`);
    await fine(p);
  }))));
});

test('years play from the start and stop at now', async () => {
  const p = await open();
  await p.click('#strip button');
  await p.waitForFunction(() => /2017/.test(document.querySelector('#when').textContent));
  await p.click('#play');
  await p.waitForFunction(() => /2019/.test(document.querySelector('#when').textContent), null, { timeout: 15000 });
  await p.click('#play');
  assert.equal(await text(p, '#play'), 'Play');
  await fine(p);
});

test('old photos carry no red tint, today does', async () => {
  const p = await open('#lake-478');
  await p.evaluate(() => { const fill = CanvasRenderingContext2D.prototype.fill; window.red = 0; CanvasRenderingContext2D.prototype.fill = function (...a) { if (this.fillStyle === '#ff4438' && this.globalAlpha > 0 && this.canvas.closest('#map')) window.red++; return fill.apply(this, a); }; });
  const year = async words => { await p.click(`#strip button:text-is("${words}")`); await p.waitForTimeout(1200); await p.evaluate(() => { window.red = 0; }); await p.click('.leaflet-control-zoom-out'); await p.waitForTimeout(700); return p.evaluate(() => window.red); };
  assert.equal(await year('2018'), 0);
  assert.ok(await year('Now') > 0);
  await fine(p);
});

test('Tamil: every card, no English sentence left', async () => {
  const p = await open('', { lang: 'ta' });
  for (const hash of ['#new', '#lake-3', '#spot-10001', '#at-1300000-8020000', '#home']) {
    await p.evaluate(h => { location.hash = h; }, hash);
    await p.waitForTimeout(600);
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
  await p.context().close();
  const context = await browser.newContext(), q = await context.newPage(), sent = [];
  await q.route('**/config.json', r => r.fulfill({ json: { api: 'https://api.example' } }));
  await q.route('https://api.example/follow', r => { sent.push(r.request().postDataJSON()); return r.fulfill({ json: { say: 'Check your inbox and press confirm.' }, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }); });
  await q.goto(`${root}#lake-2`);
  await q.fill('.follow input', 'someone@example.com');
  await q.click('.follow button');
  await q.waitForFunction(() => /press confirm/.test(document.querySelector('.follow').innerText));
  assert.deepEqual(sent, [{ email: 'someone@example.com', lake: 2 }]);
  await context.close();
});

test('works with the keyboard alone', async () => {
  const p = await open('', { phone: false });
  await p.focus('#q');
  await p.keyboard.type('porur');
  await p.waitForSelector('#hits li');
  await p.keyboard.press('ArrowDown');
  assert.equal(await p.getAttribute('#q', 'aria-activedescendant'), 'hit-0');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.board');
  assert.match(await text(p, '.board'), /Porur/);
  await fine(p);
});

test('if the data does not load, the page says so', async () => {
  const context = await browser.newContext(), p = await context.newPage();
  await p.route('**/lakes.json', r => r.abort());
  await p.goto(root);
  await p.waitForFunction(() => /did not load/.test(document.querySelector('#wait').textContent));
  assert.match(await text(p, '#before'), /survey number/);                    // the advice still works
  await context.close();
});

test('names from the open map are shown as text, never run as code', async () => {
  const context = await browser.newContext(), p = await context.newPage();
  await p.route('**/lakes.json', async r => { const l = JSON.parse(fs.readFileSync(path.join(WEB, 'data/lakes.json'))); l[1].en = '<img src=x onerror=window.bad=1>'; await r.fulfill({ json: l }); });
  await p.goto(`${root}#lake-2`);
  await p.waitForSelector('.board');
  assert.match(await text(p, '.board'), /<img/);
  assert.equal(await p.evaluate(() => window.bad), undefined);
  await context.close();
});
