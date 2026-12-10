import { absolute } from './base.js';
import { rankOf } from './model.js';

// Poster artwork, drawn on a 560×760 canvas. The bounty number itself is a DOM label on top (it changes live).
export const PW = 560, PH = 760;
const INK = '#33200f';
const HEAD_FONT = '"Rye", "Rockwell", "Georgia", serif';
const TYPE_FONT = '"Special Elite", "Courier New", monospace';
const NAME_FONT = '"Rye", "Rubik", "Segoe UI", "Arial", sans-serif';

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function seedOf(text) {
  let h = 2166136261;
  for (const ch of String(text)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return h >>> 0;
}

// ---------- profile photos ----------
const faces = new Map(); // outlaw id → Promise<canvas|null>
export function loadFace(o) {
  if (!o.avatarUrl) return Promise.resolve(null);
  const key = `${o.id}|${o.avatarUrl}`;
  if (faces.has(key)) return faces.get(key);
  const task = new Promise(resolve => {
    const img = new Image();
    const timer = setTimeout(() => resolve(null), 4000);
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      clearTimeout(timer);
      const s = Math.min(img.naturalWidth, img.naturalHeight);
      if (!s) { resolve(null); return; }
      const c = document.createElement('canvas');
      c.width = c.height = 360;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, 360, 360);
      resolve(c);
    };
    img.onerror = () => { clearTimeout(timer); resolve(null); };
    img.src = absolute(o.avatarUrl);
  });
  faces.set(key, task);
  if (faces.size > 300) faces.delete(faces.keys().next().value);
  return task;
}
// no photo: an emoji (examples) or the first letter of the name
function fallbackFace(o) {
  const c = document.createElement('canvas');
  c.width = c.height = 360;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(180, 150, 30, 180, 180, 260);
  grad.addColorStop(0, '#f0e2bd');
  grad.addColorStop(1, '#a9895a');
  g.fillStyle = grad;
  g.fillRect(0, 0, 360, 360);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (o.emoji) {
    g.font = '230px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
    g.fillText(o.emoji, 180, 196);
  } else {
    g.fillStyle = '#4a2f1b';
    g.font = `900 240px ${NAME_FONT}`;
    const letter = [...String(o.name || '?').replace(/[^\p{L}\p{N}]/gu, '')][0] || '?';
    g.fillText(letter.toUpperCase(), 180, 200);
  }
  return c;
}
export function faceCanvas(o, face) { return face || fallbackFace(o); }
export function faceUrl(o, face) {
  try { return faceCanvas(o, face).toDataURL('image/jpeg', 0.8); } catch { return ''; }
}

// old-photograph look: brown duotone, more contrast, film grain
function sepia(face, size, rnd) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(face, 0, 0, size, size);
  let image;
  try { image = g.getImageData(0, 0, size, size); } catch { return c; } // cross-origin photo: keep it in colour
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    let l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
    l = (l - 0.5) * 1.3 + 0.52 + (rnd() - 0.5) * 0.09;
    l = l < 0 ? 0 : l > 1 ? 1 : l;
    d[i] = 43 + (238 - 43) * l;
    d[i + 1] = 26 + (219 - 26) * l;
    d[i + 2] = 14 + (172 - 14) * l;
  }
  g.putImageData(image, 0, 0);
  return c;
}

function paperPath(g, rnd) {
  const pts = [];
  const step = 28, m = 5, j = 6;
  for (let x = m; x < PW - m; x += step) pts.push([x, m + rnd() * j]);
  for (let y = m; y < PH - m; y += step) pts.push([PW - m - rnd() * j, y]);
  for (let x = PW - m; x > m; x -= step) pts.push([x, PH - m - rnd() * j]);
  for (let y = PH - m; y > m; y -= step) pts.push([m + rnd() * j, y]);
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
}
function drawPaper(g, seed, gold) {
  const rnd = mulberry32(seed);
  g.clearRect(0, 0, PW, PH);
  g.save();
  paperPath(g, rnd);
  g.clip();
  let grad;
  if (gold) {
    grad = g.createLinearGradient(0, 0, PW, PH);
    grad.addColorStop(0, '#fff2a8');
    grad.addColorStop(0.35, '#f6cf55');
    grad.addColorStop(0.55, '#fff0a0');
    grad.addColorStop(0.8, '#e9b53a');
    grad.addColorStop(1, '#c98a14');
  } else {
    grad = g.createRadialGradient(PW / 2, PH * 0.42, 60, PW / 2, PH / 2, PH * 0.72);
    grad.addColorStop(0, '#f3e2b6');
    grad.addColorStop(0.7, '#e2c992');
    grad.addColorStop(1, '#c6a468');
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, PW, PH);
  for (let i = 0; i < 6; i++) { // old stains
    const x = rnd() * PW, y = rnd() * PH, r = 40 + rnd() * 110;
    const s = g.createRadialGradient(x, y, 0, x, y, r);
    s.addColorStop(0, gold ? 'rgba(255,255,255,0.16)' : 'rgba(120,78,28,0.10)');
    s.addColorStop(1, 'rgba(120,78,28,0)');
    g.fillStyle = s;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 1100; i++) { // paper fibres
    g.fillStyle = `rgba(${rnd() < 0.6 ? '70,44,16' : '255,250,230'},${0.03 + rnd() * 0.07})`;
    g.fillRect(rnd() * PW, rnd() * PH, 1 + rnd() * 2.5, 1 + rnd() * 2.5);
  }
  if (gold) { // foil shine
    g.globalAlpha = 0.22;
    g.fillStyle = '#fff';
    for (const x of [90, 300, 470]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 46, 0); g.lineTo(x - 150, PH); g.lineTo(x - 196, PH); g.fill(); }
    g.globalAlpha = 1;
  }
  // darker, slightly burnt edges
  const rnd2 = mulberry32(seed);
  paperPath(g, rnd2);
  g.lineWidth = 34;
  g.strokeStyle = gold ? 'rgba(120,70,0,0.20)' : 'rgba(84,50,14,0.22)';
  g.stroke();
  g.lineWidth = 12;
  g.strokeStyle = gold ? 'rgba(110,60,0,0.25)' : 'rgba(60,34,8,0.25)';
  g.stroke();
  g.restore();
}
export function drawBlank(canvas, seed, gold = false) {
  drawPaper(canvas.getContext('2d'), seed, gold);
}

function fitText(g, text, maxWidth, size, min, font, weight = '') {
  let s = size;
  do { g.font = `${weight} ${s}px ${font}`; } while (g.measureText(text).width > maxWidth && (s -= 2) >= min);
  if (g.measureText(text).width > maxWidth) {
    const chars = [...text];
    while (chars.length > 1 && g.measureText(`${chars.join('')}…`).width > maxWidth) chars.pop();
    return `${chars.join('')}…`;
  }
  return text;
}

export function drawPoster(canvas, job, face) {
  const g = canvas.getContext('2d');
  const { o, gold } = job;
  const seed = job.seed;
  drawPaper(g, seed, gold);
  const rnd = mulberry32(seed ^ 0x9e3779b9);
  const ink = gold ? '#4a2c00' : INK;
  g.save();
  g.fillStyle = ink;
  g.strokeStyle = ink;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.lineWidth = 4;
  g.strokeRect(28, 28, PW - 56, PH - 56);
  g.lineWidth = 1.5;
  g.strokeRect(37, 37, PW - 74, PH - 74);

  let photoY = 208;
  if (gold) {
    g.font = `40px ${HEAD_FONT}`;
    try { g.letterSpacing = '10px'; } catch { /* older engines */ }
    g.fillText('★ MOST ★', PW / 2 + 5, 84);
    try { g.letterSpacing = '0px'; } catch { /* */ }
    fitText(g, 'WANTED', 468, 106, 60, HEAD_FONT);
    g.fillText('WANTED', PW / 2, 170);
  } else {
    fitText(g, 'WANTED', 474, 128, 60, HEAD_FONT);
    g.fillText('WANTED', PW / 2, 150);
  }
  const crime = fitText(g, `for ${o.crime}`, 470, 28, 19, TYPE_FONT);
  g.fillText(crime, PW / 2, gold ? 203 : 190);
  if (gold) photoY = 218;

  // photograph
  const size = gold ? 352 : 362;
  const px = (PW - size) / 2;
  const source = faceCanvas(o, face);
  g.fillStyle = ink;
  g.fillRect(px - 8, photoY - 8, size + 16, size + 16);
  if (gold) g.drawImage(source, px, photoY, size, size); // gifters keep their true colours
  else g.drawImage(sepia(source, size, rnd), px, photoY);
  const v = g.createRadialGradient(PW / 2, photoY + size / 2, size * 0.3, PW / 2, photoY + size / 2, size * 0.75);
  v.addColorStop(0, 'rgba(40,20,5,0)');
  v.addColorStop(1, gold ? 'rgba(40,20,5,0.28)' : 'rgba(40,20,5,0.5)');
  g.fillStyle = v;
  g.fillRect(px, photoY, size, size);
  if (o.demo) {
    g.fillStyle = 'rgba(51,32,15,0.82)';
    g.fillRect(px, photoY + size - 44, size, 44);
    g.fillStyle = '#f3e2b6';
    g.font = `26px ${TYPE_FONT}`;
    g.fillText(o.cta ? 'YOUR PHOTO HERE' : 'EXAMPLE', PW / 2, photoY + size - 13);
  }

  // name and reward label
  g.fillStyle = ink;
  const nameY = photoY + size + 62;
  const label = fitText(g, o.name, 486, 52, 30, NAME_FONT);
  g.fillText(label, PW / 2, nameY);
  g.font = `23px ${TYPE_FONT}`;
  try { g.letterSpacing = '6px'; } catch { /* */ }
  g.fillText('✦ REWARD ✦', PW / 2 + 3, nameY + 36);
  try { g.letterSpacing = '0px'; } catch { /* */ }

  // letterpress wear: tiny paper-coloured specks over the ink
  for (let i = 0; i < 520; i++) {
    g.fillStyle = `rgba(${gold ? '250,220,120' : '233,214,168'},${0.25 + rnd() * 0.45})`;
    const y = rnd() < 0.6 ? 44 + rnd() * 160 : nameY - 50 + rnd() * 96;
    g.fillRect(44 + rnd() * (PW - 88), y, 1 + rnd() * 2.2, 1 + rnd() * 2.2);
  }
  g.restore();
}

// one poster = art canvas + live bounty label (+ rank stamp added by the press)
export function createPoster(job, face) {
  job.seed ??= seedOf(`${job.o.id}|${job.o.prints || 0}|${Math.random()}`);
  const el = document.createElement('div');
  el.className = `poster${job.gold ? ' gold' : ''}`;
  const art = document.createElement('canvas');
  art.width = PW;
  art.height = PH;
  drawPoster(art, job, face);
  const bounty = document.createElement('div');
  bounty.className = 'bounty';
  const stamp = document.createElement('div');
  stamp.className = 'stamp';
  el.append(art, bounty, stamp);
  const poster = { el, art, bounty, stamp, job, face, shown: -1 };
  poster.redraw = () => { el.classList.toggle('gold', Boolean(job.gold)); drawPoster(art, job, face); };
  poster.setStamp = () => { stamp.innerHTML = job.o.demo ? 'FREE<br>POSTER' : rankOf(job.o.bounty).replace(' ', '<br>'); };
  return poster;
}
