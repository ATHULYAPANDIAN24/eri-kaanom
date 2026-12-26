/* A "missing" poster for one lake: 1080 x 1350, the size WhatsApp shows whole. Drawn on the phone, nothing is uploaded. */
const Poster = (() => {
  const W = 1080, H = 1350, INK = '#121212', BOARD = '#ffd21f', FONT = 'Anek, "Noto Sans Tamil", sans-serif';

  /* Largest size at which the text fits on one line; long names break into two. */
  function line(g, text, y, size, weight, most = W - 130) {
    g.font = `${weight} ${size}px ${FONT}`;
    while (g.measureText(text).width > most && size > 34) g.font = `${weight} ${--size}px ${FONT}`;
    if (g.measureText(text).width > most) {
      const words = text.split(' '), half = Math.ceil(words.length / 2);
      g.fillText(words.slice(0, half).join(' '), W / 2, y);
      g.fillText(words.slice(half).join(' '), W / 2, y + size * 1.1);
      return y + size * 1.1;
    }
    g.fillText(text, W / 2, y);
    return y;
  }

  async function draw({ names, story, then, now, box, outline, link }) {
    const canvas = document.createElement('canvas'), g = canvas.getContext('2d'), en = WORDS.en, ta = WORDS.ta;
    canvas.width = W; canvas.height = H;
    if (document.fonts) await Promise.all([document.fonts.load(`800 60px Anek`, 'காண'), document.fonts.load(`800 60px Anek`, 'Lake')]).catch(() => {});
    g.fillStyle = BOARD; g.fillRect(0, 0, W, H);
    g.strokeStyle = INK; g.lineWidth = 16; g.strokeRect(26, 26, W - 52, H - 52);
    g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    line(g, ta.posterTop, 180, 150, 800);
    line(g, en.posterTop, 290, 104, 800);

    const side = 470, top = 336, left = [W / 2 - side - 8, W / 2 + 8];
    for (const [i, day] of [then, now].entries()) {
      const view = document.createElement('canvas');
      view.width = view.height = side;
      await Sky.cut(view, day, box, outline);
      g.fillStyle = INK; g.fillRect(left[i] - 6, top - 6, side + 12, side + 12);
      g.drawImage(view, left[i], top);
      const word = i ? `${ta.posterNow} · ${en.posterNow}` : day.slice(0, 4);
      g.font = `700 36px ${FONT}`;
      g.fillStyle = INK; g.fillRect(left[i], top + side - 54, g.measureText(word).width + 34, 54);
      g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText(word, left[i] + 17, top + side - 14); g.textAlign = 'center';
    }

    g.fillStyle = INK;
    let y = line(g, names[0], 910, 74, 800);
    if (names[1]) y = line(g, names[1], y + 66, 52, 650);
    g.fillStyle = '#b30d12';
    y = line(g, story[0], y + 78, 44, 750);
    y = line(g, story[1], y + 56, 44, 750);
    g.fillStyle = INK; g.fillRect(34, H - 190, W - 68, 156);
    g.fillStyle = '#fff';
    line(g, ta.posterEnd, H - 126, 42, 700);
    line(g, link || en.posterEnd, H - 66, 42, 700);
    return canvas;
  }
  return { draw };
})();
