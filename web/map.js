/* The view from space: one photo a year, lake outlines on top, place names, and the year strip. */
const Sky = (() => {
  const SIZE = 1024, DEEPEST = 12, SHALLOWEST = 9;        // photo tiles, as cut by engine/pictures.py
  const EDGE = [[12.7791, 80.0179], [13.261, 80.3421]];      // engine/area.py in degrees
  const [S, W, N, E] = [12.7802, 80.0199, 13.2599, 80.3407];  // the largest box that every photo fills
  const INK = { here: '#8fd0ff', small: '#ffffff', shrinking: '#ffd21f', partly: '#ffd21f', missing: '#ff4438' };
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const wait = ms => new Promise(done => setTimeout(done, ms));
  let map, lakes, spots, names, pin, days = [], shown, wanted, playing = false, chosen, say = {}, labelled = [];
  const photo = new Map(), drawn = new Map();

  /* Today's colours belong to today's photo. On an old photo only the outlines stay, so its water can be seen. */
  const oldPhoto = () => shown !== undefined && shown !== days[days.length - 1];
  const patch = kind => ({ stroke: kind === 'new', color: '#fff', weight: 2, fillColor: '#ff4438', fillOpacity: oldPhoto() ? 0 : kind === 'new' ? .75 : .55 });
  function look(lake) {
    const mine = lake.id === chosen;
    return { color: mine ? '#fff' : INK[lake.status], weight: mine ? 4 : lake.status === 'small' ? 1 : 2, opacity: lake.status === 'small' && !mine ? .6 : 1,
      fillColor: INK[lake.status], fillOpacity: oldPhoto() ? 0 : lake.status === 'missing' ? .3 : .04 };
  }

  function start(o) {
    say = o;
    map = L.map('map', { zoomControl: false, minZoom: 10, maxZoom: 18, fadeAnimation: false, maxBounds: L.latLngBounds(EDGE).pad(.25), maxBoundsViscosity: .8 });
    map.attributionControl.setPrefix('').addAttribution('Copernicus Sentinel-2 · Overture · © <a href="https://www.openstreetmap.org/copyright" rel="noopener">OpenStreetMap</a>');
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    const rim = map.createPane('rim');                      // over the photos, under the outlines: hides their ragged black edge
    rim.style.zIndex = 250;
    rim.ariaHidden = 'true';
    L.polygon([[[11, 78], [15, 78], [15, 82], [11, 82]], [[S, W], [N, W], [N, E], [S, E]]], { pane: 'rim', renderer: L.svg({ pane: 'rim', padding: .5 }), stroke: false, fillColor: '#1c4a63', fillOpacity: 1, interactive: false }).addTo(map);
    home();
    names = L.layerGroup().addTo(map);
    map.on('click', e => o.onSpot(e.latlng.lat, e.latlng.lng));
    map.on('moveend', label);
  }

  const home = () => map.setView([12.99, map.getSize().x < 700 ? 80.2 : 80.18], map.getSize().x < 700 ? 11 : 12);
  const near = () => map.getZoom() >= 15;                 // zoomed in to houses: a tap means "this house"

  function draw(list, outlines, found) {
    const byId = new Map(list.map(l => [l.id, l])), pen = L.canvas({ padding: .3, tolerance: 6 });
    const tap = open => e => { if (!near()) { L.DomEvent.stop(e); open(); } };
    lakes = L.geoJSON(outlines, { renderer: pen, style: f => look(byId.get(f.id)),
      onEachFeature: (f, shape) => { drawn.set(f.id, shape); shape.lake = byId.get(f.id); shape.on('click', tap(() => say.onLake(f.id))); } }).addTo(map);
    spots = L.geoJSON(found, { renderer: pen, onEachFeature: (f, shape) => shape.on('click', tap(() => say.onPatch(f.properties.no))),
      style: f => patch(f.properties.kind) }).addTo(map);
  }

  function choose(id) {
    const before = chosen;
    chosen = id;
    for (const i of [before, id]) if (drawn.has(i)) drawn.get(i).setStyle(look(drawn.get(i).lake));
  }

  /* ---- photos by year ---- */
  const sheet = day => {
    if (!photo.has(day)) photo.set(day, L.tileLayer(`photos/${day}/{z}/{x}/{y}.webp`, { tileSize: SIZE, zoomOffset: -2, minNativeZoom: SHALLOWEST + 2, maxNativeZoom: DEEPEST + 2,
      minZoom: 10, maxZoom: 18, bounds: EDGE, keepBuffer: 0, zIndex: 1 }));
    return photo.get(day);
  };

  function show(day) {
    wanted = day;
    say.onDay(day);
    return new Promise(done => {
      const next = sheet(day);
      const swap = () => {
        clearTimeout(late);
        next.off('load', swap);
        if (wanted === day) {
          next.setOpacity(1);
          for (const [d, old] of photo) if (d !== day && map.hasLayer(old)) map.removeLayer(old);
          const before = oldPhoto();
          shown = day;
          if (lakes && before !== oldPhoto()) { lakes.eachLayer(l => l.setStyle(look(l.lake))); spots.eachLayer(l => l.setStyle(patch(l.feature.properties.kind))); }
        }
        done();
      };
      const late = setTimeout(swap, 6000);                // a slow or missing tile must not freeze the page
      if (map.hasLayer(next)) return swap();
      next.setOpacity(shown ? 0 : 1);
      next.on('load', swap).addTo(map);
    });
  }

  async function play(on) {
    playing = on;
    say.onPlay(on);
    if (!on) return;
    const from = days.indexOf(wanted);
    for (const day of days.slice(from === days.length - 1 ? 0 : from)) {
      await show(day);
      await wait(1000);
      if (!playing) return;
    }
    playing = false;
    say.onPlay(false);
  }

  /* ---- names printed on the photo ---- */
  function label() {
    if (!map) return;
    names.clearLayers();
    const { x: wide, y: high } = map.getSize(), zoom = map.getZoom();
    const taken = [{ x: 90, y: 24, half: 95 }, { x: wide - 60, y: 32, half: 65 }, { x: wide - 70, y: 84, half: 75 }];     // the date and the two buttons
    for (const a of labelled) {
      if (zoom < a.from) continue;
      const p = map.latLngToContainerPoint([a.lat, a.lon]), half = a.text.length * 4.3 + 8;
      if (p.x < half || p.y < 16 || p.x > wide - half || p.y > high - 16) continue;
      if (taken.some(b => Math.abs(b.x - p.x) < b.half + half && Math.abs(b.y - p.y) < 26)) continue;
      taken.push({ x: p.x, y: p.y, half });
      const box = document.createElement('div');
      box.className = a.lake ? 'tag lake' : 'tag';
      box.textContent = a.text;
      const mark = L.marker([a.lat, a.lon], { icon: L.divIcon({ className: '', html: box, iconSize: [0, 0] }), keyboard: false, interactive: !!a.lake });
      if (a.lake) mark.on('click', () => say.onLake(a.lake));
      mark.addTo(names);
      if (taken.length > 29) break;
    }
  }

  /* ---- moving about ---- */
  const glide = () => ({ animate: !still.matches, duration: 1.1 });
  function go(target, zoom = 16) {
    if (pin) { pin.remove(); pin = null; }
    if (Array.isArray(target) && target.length === 4) {
      const [w, s, e, n] = target;
      return map.flyToBounds([[s, w], [n, e]], { ...glide(), maxZoom: 16, padding: [34, 34] });
    }
    pin = L.marker(target, { icon: L.divIcon({ className: 'pin', iconSize: [26, 26], iconAnchor: [13, 13] }), interactive: false, keyboard: false }).addTo(map);
    map.flyTo(target, Math.max(zoom, near() ? map.getZoom() : 0), glide());
  }
  const covers = (lat, lon) => L.latLngBounds(EDGE).contains([lat, lon]);

  /* ---- square cuttings from the photos, for the cards and the poster ---- */
  const pictures = new Map();
  const picture = src => {
    if (!pictures.has(src)) pictures.set(src, new Promise(done => { const i = new Image(); i.onload = () => done(i); i.onerror = () => done(null); i.src = src; }));
    return pictures.get(src);
  };
  const pixel = (lon, lat, z) => { const side = 2 ** z * SIZE; return [(lon + 180) / 360 * side, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * side]; };

  async function cut(canvas, day, [w, s, e, n], outline, ink = '#ffd21f') {
    let z = DEEPEST, a, b, half;
    for (; ; z--) {
      a = pixel(w, n, z); b = pixel(e, s, z);
      half = Math.max(b[0] - a[0], b[1] - a[1], 60 / 2 ** (DEEPEST - z)) * .62;
      if (2 * half <= canvas.width * 1.7 || z === SHALLOWEST) break;
    }
    const left = (a[0] + b[0]) / 2 - half, top = (a[1] + b[1]) / 2 - half, k = canvas.width / (2 * half), g = canvas.getContext('2d'), jobs = [];
    for (let x = Math.floor(left / SIZE); x <= (left + 2 * half) / SIZE; x++) for (let y = Math.floor(top / SIZE); y <= (top + 2 * half) / SIZE; y++)
      jobs.push(picture(`photos/${day}/${z}/${x}/${y}.webp`).then(i => i && [i, x, y]));
    const got = (await Promise.all(jobs)).filter(Boolean);
    g.fillStyle = '#101614';
    g.fillRect(0, 0, canvas.width, canvas.height);
    for (const [i, x, y] of got) g.drawImage(i, (x * SIZE - left) * k, (y * SIZE - top) * k, SIZE * k + .6, SIZE * k + .6);
    if (outline) {
      g.strokeStyle = ink; g.lineWidth = Math.max(2, canvas.width / 130); g.lineJoin = 'round';
      for (const polygon of Check.rings(outline)) for (const ring of polygon) {
        g.beginPath();
        for (const [lon, lat] of ring) { const p = pixel(lon, lat, z); g.lineTo((p[0] - left) * k, (p[1] - top) * k); }
        g.closePath(); g.stroke();
      }
    }
    return got.length > 0;
  }

  /* ---- optional street map, from OpenStreetMap's own server ---- */
  let streets;
  function road(on, failed) {
    if (streets) { streets.remove(); streets = null; }
    if (!on) return;
    let bad = 0;
    streets = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, opacity: .62, zIndex: 3, bounds: EDGE }).addTo(map);
    streets.on('tileerror', () => { if (++bad === 3) { road(false); failed(); } });
  }
  let past;
  function old(on, frame) {
    if (past) { past.remove(); past = null; }
    if (!on) return;
    const side = 256 * 2 ** frame.z, lon = c => (frame.left + c) / side * 360 - 180, lat = r => Math.atan(Math.sinh(Math.PI * (1 - 2 * (frame.top + r) / side))) * 180 / Math.PI;
    past = L.imageOverlay('data/old-water.png', [[lat(frame.rows), lon(0)], [lat(0), lon(frame.cols)]], { className: 'past', opacity: .85, zIndex: 4 }).addTo(map);
  }

  return { start, home, draw, choose, show, play, go, cut, covers, road, old, near,
    set days(list) { days = list; }, get playing() { return playing; }, get day() { return wanted; },
    set labels(list) { labelled = list; label(); }, resize: () => map && map.invalidateSize() };
})();
