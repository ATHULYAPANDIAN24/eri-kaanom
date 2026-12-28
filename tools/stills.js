/* Takes the still pictures in web/stills/ from the real page: one for the first moment while the living map loads,
   and one per chapter for phones without WebGL. Run it again when the look changes:
   node tools/stills.js [tall|wide|share] [chapter ...]      (needs playwright, and Pillow for the last step)
   `share` makes web/share.jpg, the picture people see when the link is sent in a chat. */
const { chromium } = require('playwright'), { spawnSync } = require('child_process'), fs = require('fs'), path = require('path');
const serve = require('../tests/serve.js'), web = path.join(__dirname, '../web'), out = path.join(web, 'stills');
const SIZE = { tall: [390, 844, true], wide: [1366, 768, false], share: [1200, 630, false] };
const python = (code, ...args) => { if (spawnSync(process.env.PYTHON || 'python3', ['-c', `import sys\nfrom PIL import Image\n${code}`, ...args], { stdio: 'inherit' }).status) throw Error('Pillow is needed to write the pictures'); };
const AT = { start: 0, hero: 0, all: .5, breathe: .85, gone: .8, marsh: .92, grounds: .9, robot: .55, proof: .5, end: 0 };

async function take(kind) {
  const [width, height, touch] = SIZE[kind], s = await serve(0, web), b = await chromium.launch(), p = await (await b.newContext({ viewport: { width, height }, deviceScaleFactor: 1.5, isMobile: touch, hasTouch: touch })).newPage();
  await p.goto(`http://127.0.0.1:${s.address().port}/?quality=high`);
  await p.waitForFunction(() => document.documentElement.classList.contains('alive'), null, { timeout: 60000 });
  if (kind === 'share') {
    await p.addStyleTag({ content: '#lang,#tries,#wait,#tick{display:none!important}.pane{padding-top:70px!important}' });
    await p.waitForTimeout(5500);
    await p.evaluate(async () => { const { Sky } = await import('/stage.js'), { world } = await import('/world.js'), { Story } = await import('/story.js'); Story.on = false; world.year = 2022.04; document.getElementById('ask').style.setProperty('--water', .79); for (let quiet = 0; quiet < 4;) { await new Promise(done => setTimeout(done, 250)); quiet = Sky.still() ? quiet + 1 : 0; } });
    const file = path.join(web, 'share');
    await p.screenshot({ path: `${file}.png`, timeout: 60000 });
    python('Image.open(sys.argv[1] + ".png").convert("RGB").resize((1200, 630), Image.LANCZOS).save(sys.argv[1] + ".jpg", quality=84, optimize=True, progressive=True)', file);
    fs.unlinkSync(`${file}.png`);
    console.log('share', fs.statSync(`${file}.jpg`).size);
    await b.close(); return s.close();
  }
  await p.addStyleTag({ content: '#top,#story,#shade{visibility:hidden!important}#sky canvas{transition:none!important}' });
  for (const [name, at] of Object.entries(AT)) {
    if (process.argv[3] && !process.argv.slice(3).includes(name)) continue;
    await p.evaluate(async ([name, at]) => {
      const { Sky } = await import('/stage.js'), { world, NOW } = await import('/world.js'), { Story } = await import('/story.js'), box = document.getElementById(name === 'start' ? 'hero' : name), pause = ms => new Promise(done => setTimeout(done, ms));
      scrollTo(0, box.offsetTop + Math.max(0, box.offsetHeight - innerHeight) * at);
      await pause(name === 'hero' ? 5500 : 1200);
      if (name === 'start') { Story.on = false; world.year = NOW; Sky.put({ ...Story.first() }); } else Story.on = true;
      for (let quiet = 0, end = Date.now() + 25000; quiet < 4 && Date.now() < end;) { await pause(250); quiet = Sky.still() && !world.busy ? quiet + 1 : 0; }
      if (name === 'hero') { Story.on = false; world.year = NOW; await pause(600); }
    }, [name, at]);
    const file = path.join(out, `${name}-${kind}`);
    await p.screenshot({ path: `${file}.png`, timeout: 60000 });
    python('Image.open(sys.argv[1] + ".png").convert("RGB").save(sys.argv[1] + ".webp", quality=58, method=6)', file);
    fs.unlinkSync(`${file}.png`);
    console.log(kind, name, fs.statSync(`${file}.webp`).size);
  }
  await b.close(); s.close();
}
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const kinds = process.argv[2] ? [process.argv[2]] : Object.keys(SIZE);
  for (const k of kinds) await take(k);
})().catch(e => { console.error(e); process.exit(1); });
