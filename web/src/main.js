import { Wanted, bountyConfig, money, rankOf } from './model.js';
import { PW, PH, createPoster, drawBlank, loadFace, faceUrl, seedOf } from './poster.js';
import { Sfx } from './audio.js';
import { Net } from './net.js';
import { DEMO } from './base.js';

const W = 1080, H = 1920;
const params = new URLSearchParams(location.search);
if (DEMO && !params.has('sim')) params.set('sim', '20');
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const short = (name, max) => { const c = [...String(name || 'Viewer')]; return c.length > max ? `${c.slice(0, max - 1).join('')}…` : c.join(''); };
const compact = n => (n >= 1e9 ? `$${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)}M` : n >= 1e4 ? `$${Math.round(n / 1e3)}K` : money(n));

// ---------- stage: always 1080×1920, scaled to the window that shows it ----------
const stage = $('stage');
function fit() {
  const s = Math.min(innerWidth / W, innerHeight / H);
  const t = `translate(${(innerWidth - W * s) / 2}px, ${(innerHeight - H * s) / 2}px) scale(${s})`;
  stage.style.setProperty('--fit', t);
  stage.style.transform = t;
}
addEventListener('resize', fit);
fit();
setInterval(fit, 2000); // some embedded browsers report their size late and never fire a resize
await Promise.race([
  Promise.all([document.fonts.load('100px "Rye"'), document.fonts.load('30px "Special Elite"'), document.fonts.load('900 30px "Rubik"')]),
  new Promise(r => setTimeout(r, 3000)),
]);

// ---------- wooden wall (drawn once) ----------
(function drawWall() {
  const g = $('bg').getContext('2d');
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let x = 0; x < W;) {
    const w = 118 + rnd() * 50;
    const shade = 0.82 + rnd() * 0.3;
    const grad = g.createLinearGradient(x, 0, x + w, 0);
    grad.addColorStop(0, `rgb(${58 * shade},${35 * shade},${19 * shade})`);
    grad.addColorStop(0.5, `rgb(${74 * shade},${46 * shade},${25 * shade})`);
    grad.addColorStop(1, `rgb(${52 * shade},${31 * shade},${16 * shade})`);
    g.fillStyle = grad;
    g.fillRect(x, 0, w, H);
    for (let i = 0; i < 26; i++) { // grain
      const gx = x + rnd() * w;
      g.strokeStyle = `rgba(${rnd() < 0.5 ? '20,10,4' : '150,100,60'},${0.06 + rnd() * 0.1})`;
      g.lineWidth = 1 + rnd() * 2;
      g.beginPath();
      g.moveTo(gx, 0);
      for (let y = 0; y <= H; y += 120) g.lineTo(gx + Math.sin(y * 0.01 + i) * 5 + (rnd() - 0.5) * 4, y);
      g.stroke();
    }
    for (let i = 0; i < 2; i++) { // knots
      const kx = x + 20 + rnd() * (w - 40), ky = rnd() * H, r = 8 + rnd() * 12;
      const k = g.createRadialGradient(kx, ky, 1, kx, ky, r * 2);
      k.addColorStop(0, 'rgba(18,9,3,0.75)');
      k.addColorStop(1, 'rgba(18,9,3,0)');
      g.fillStyle = k;
      g.beginPath();
      g.ellipse(kx, ky, r, r * 2, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = 'rgba(8,4,1,0.85)';
    g.fillRect(x + w - 3, 0, 5, H);
    x += w;
  }
  // warm lantern light from above, dark corners
  const light = g.createRadialGradient(W / 2, 620, 80, W / 2, 760, 1150);
  light.addColorStop(0, 'rgba(255,190,110,0.22)');
  light.addColorStop(0.45, 'rgba(60,30,10,0.10)');
  light.addColorStop(1, 'rgba(0,0,0,0.78)');
  g.fillStyle = light;
  g.fillRect(0, 0, W, H);
})();

const volume = params.has('volume') ? Number(params.get('volume')) : 1;
const sfx = new Sfx(Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 1);
sfx.ensure();
addEventListener('pointerdown', () => sfx.ensure());
addEventListener('keydown', () => sfx.ensure());

// ---------- remembered bounties: a page reload in the middle of a LIVE keeps them ----------
const SAVE_KEY = 'wanted-v1';
let saved = new Map();
try {
  const data = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
  if (data && Date.now() - data.at < 4 * 3600 * 1000) saved = new Map(data.list.map(o => [o.id, o]));
} catch { /* storage unavailable */ }

const live = new Map(); // outlaw id → posters currently on screen
const model = new Wanted({ restore: id => saved.get(id) || null, emit: (type, data) => handlers[type]?.(data || {}) });
setInterval(() => {
  try {
    const list = [...model.outlaws.values()].sort((a, b) => b.bounty - a.bounty).slice(0, 400).map(o => ({ id: o.id, bounty: o.bounty, crime: o.crime, coins: o.coins }));
    localStorage.setItem(SAVE_KEY, JSON.stringify({ at: Date.now(), list }));
  } catch { /* ignore */ }
}, 8000);

// ---------- small helpers ----------
const sleep = ms => new Promise(r => setTimeout(r, ms));
let speed = 1;
// progress 0→1 over `ms` (divided by the current speed); keeps going even if animation frames are throttled
function tween(ms, fn) {
  return new Promise(resolve => {
    let p = 0, last = performance.now(), done = false, timer;
    const step = () => {
      if (done) return;
      clearTimeout(timer);
      const now = performance.now();
      p = Math.min(1, p + ((now - last) * speed) / ms);
      last = now;
      fn(p);
      if (p >= 1) { done = true; resolve(); return; }
      requestAnimationFrame(step);
      timer = setTimeout(step, 120);
    };
    step();
  });
}
const easeOut = t => 1 - (1 - t) ** 3;
function setBounty(poster, value, pop = false) {
  const text = poster.job.o.demo ? 'FREE' : money(value);
  if (poster.shown === text) return;
  poster.shown = text;
  poster.bounty.textContent = text;
  poster.bounty.classList.toggle('long', text.length > 11);
  if (pop) { poster.bounty.classList.remove('pop'); void poster.bounty.offsetWidth; poster.bounty.classList.add('pop'); }
}
function track(poster) {
  const id = poster.job.o.id;
  if (!live.has(id)) live.set(id, new Set());
  live.get(id).add(poster);
}
function untrack(poster) {
  const set = live.get(poster.job.o.id);
  if (set) { set.delete(poster); if (!set.size) live.delete(poster.job.o.id); }
}
function stageRect(el) {
  const s = stage.getBoundingClientRect(), r = el.getBoundingClientRect(), k = W / s.width;
  return { x: (r.left - s.left) * k, y: (r.top - s.top) * k, w: r.width * k, h: r.height * k };
}
function plus(el, text, big = false) {
  const r = stageRect(el);
  const p = document.createElement('div');
  p.className = `plus${big ? ' big' : ''}`;
  p.textContent = text;
  p.style.left = `${Math.min(W - 150, Math.max(150, r.x + r.w / 2))}px`;
  p.style.top = `${r.y + r.h * 0.55}px`;
  $('ui').append(p);
  setTimeout(() => p.remove(), 1250);
}
function toast(html) {
  const el = $('toast');
  el.innerHTML = `<div>${html}</div>`;
}

// ---------- boards ----------
let topKey = '';
const faceMemo = new Map(); // outlaw id → data URL of the photo used on its poster
function renderTop() {
  const list = model.board(3);
  const key = list.map(o => `${o.id}:${o.bounty}:${faceMemo.has(o.id)}`).join('|');
  if (key === topKey) return;
  topKey = key;
  $('top-list').innerHTML = list.length
    ? list.map((o, i) => `<div class="top-card g${i + 1}"><div class="rk">${i + 1}</div><img src="${faceMemo.get(o.id) || ''}" alt="">
        <div class="nm"><bdi>${esc(short(o.name, 12))}</bdi></div><div class="bt">${compact(o.bounty)}</div></div>`).join('')
    : '<div class="top-empty">Nobody yet…<br>be the first outlaw!</div>';
}
function renderQueue() {
  const q = model.queue;
  $('next').innerHTML = q.length
    ? q.slice(0, 4).map(j => `<div class="${j.gold ? 'gold' : ''}">${j.gold ? '⭐ ' : ''}<bdi>${esc(short(j.o.name, 13))}</bdi></div>`).join('') +
      (q.length > 4 ? `<div class="more">+${q.length - 4} more</div>` : '')
    : '<div class="none">You could be next — type in chat!</div>';
  $('printed').textContent = `Posters printed: ${model.printed}`;
  for (const j of q.slice(0, 2)) void loadFace(j.o); // photos ready before their turn
}

// ---------- model → screen ----------
const handlers = {
  queue: renderQueue,
  bounty({ o, amount, why }) {
    const set = live.get(o.id);
    if (set) for (const poster of set) {
      if (poster.counting) continue;
      setBounty(poster, o.bounty, true);
      poster.setStamp();
      if (why !== 'gift') plus(poster.el, `+${compact(amount)}`);
    }
    if (set && why !== 'gift') sfx.plus();
    renderTop();
  },
  gift({ o, coins }) {
    toast(`💰 <bdi>${esc(short(o.name, 14))}</bdi> +${compact(coins * model.cfg.coinBounty)} · GOLD!`);
    sfx.cash(coins >= 5);
    coinBurst(Math.min(160, 24 + coins * 6));
    const set = live.get(o.id);
    if (set) for (const poster of set) plus(poster.el, `+${compact(coins * model.cfg.coinBounty)}`, true);
    for (const pin of wall) if (pin.poster.job.o === o && !pin.poster.job.gold) { pin.poster.job.gold = true; pin.poster.redraw(); }
  },
  upgrade({ job }) { hero?.job === job && hero.redraw(); drawBlank($('blank'), job.seed, true); },
};

// ---------- the wall of finished posters ----------
const wall = []; // newest first: { el, poster }
const SLOT = i => 30 + i * 207;
function placeWall() { wall.forEach((pin, i) => { pin.el.style.left = `${SLOT(i)}px`; }); }
function dropPin(pin) {
  wall.splice(wall.indexOf(pin), 1);
  untrack(pin.poster);
  pin.el.classList.add('drop');
  setTimeout(() => pin.el.remove(), 650);
}
function wallAccepts(job) { return !job.demo || wall.length < 5 || wall.some(p => p.poster.job.demo); }
function pinToWall(poster) {
  if (wall.length >= 5) dropPin([...wall].reverse().find(p => p.poster.job.demo) || wall[wall.length - 1]);
  const el = document.createElement('div');
  el.className = 'pin';
  el.style.left = `${SLOT(0)}px`;
  el.style.transform = `rotate(${(Math.random() - 0.5) * 5}deg)`;
  poster.el.style.transform = '';
  el.append(poster.el);
  $('wall').append(el);
  wall.unshift({ el, poster });
  placeWall();
  sfx.nail();
}

// ---------- the press ----------
const paper = $('paper'), carriage = $('carriage'), head = $('head');
const BED_TOP = 360, CARR_HOME = 344;
let hero = null;
async function printJob(job) {
  const o = job.o;
  const face = await Promise.race([loadFace(o), sleep(2500).then(() => null)]);
  const poster = hero = createPoster(job, face);
  if (!o.demo) faceMemo.set(o.id, faceUrl(o, face));
  $('now').firstElementChild.src = faceUrl(o, face);
  $('now').lastElementChild.innerHTML = `<bdi>${esc(short(o.name, 12))}</bdi>`;
  drawBlank($('blank'), job.seed, job.gold);
  poster.el.style.clipPath = 'inset(0 0 100% 0)';
  setBounty(poster, 0);
  paper.append(poster.el);
  track(poster);

  // 1. a fresh sheet slides onto the bed
  sfx.feed();
  await tween(420, p => { paper.style.transform = `translateY(${(1 - easeOut(p)) * 90}px)`; paper.style.opacity = Math.min(1, p * 2); });
  // 2. the head sweeps down and the poster appears line by line
  head.classList.add('on');
  sfx.printStart();
  const t0 = performance.now();
  await tween(job.gold ? 4200 : 3500, p => {
    poster.el.style.clipPath = `inset(0 0 ${(1 - p) * 100}% 0)`;
    carriage.style.top = `${BED_TOP + p * PH - 15}px`;
    head.style.left = `${270 + Math.sin((performance.now() - t0) * 0.021) * 230}px`;
  });
  sfx.printStop();
  head.classList.remove('on');
  poster.el.style.clipPath = '';
  void tween(380, p => { carriage.style.top = `${BED_TOP + PH - 15 - easeOut(p) * (BED_TOP + PH - 15 - CARR_HOME)}px`; });
  // 3. the reward is counted up, then the rank is stamped on
  if (!o.demo) {
    poster.counting = true;
    let lastTick = 0;
    await tween(850, p => {
      setBounty(poster, o.bounty * easeOut(p));
      const now = performance.now();
      if (now - lastTick > 60) { lastTick = now; sfx.tick(); }
    });
    poster.counting = false;
  }
  setBounty(poster, o.bounty, true);
  poster.setStamp();
  poster.stamp.classList.add('on');
  await sleep(250 / speed);
  sfx.stamp();
  stage.classList.remove('shake');
  void stage.offsetWidth;
  stage.classList.add('shake');
  if (job.gold) coinBurst(40);
  await tween(job.gold ? 1900 : 1250, () => {});
  // 4. off the bed and onto the wall
  hero = null;
  if (wallAccepts(job)) {
    const from = stageRect(poster.el);
    const to = { x: SLOT(0), y: 1150 };
    stage.querySelector('#ui').append(poster.el);
    poster.el.style.zIndex = 20;
    await tween(520, p => {
      const e = easeOut(p), k = 1 - 0.65 * e;
      poster.el.style.transform = `translate(${from.x + (to.x - from.x) * e}px, ${from.y + (to.y - from.y) * e - Math.sin(p * Math.PI) * 60}px) scale(${k})`;
    });
    poster.el.style.zIndex = '';
    pinToWall(poster);
  } else {
    await tween(350, p => { poster.el.style.opacity = 1 - p; poster.el.style.transform = `translateY(${p * 120}px)`; });
    untrack(poster);
    poster.el.remove();
  }
  renderTop();
}

async function run() {
  for (;;) {
    const job = model.next();
    try { await printJob(job); } catch (error) { console.error(error); hero?.el.remove(); hero = null; await sleep(500); }
    model.done();
    for (let i = 0; i < 12 && !model.queue.length; i++) await sleep(100); // a short breath before an example poster
  }
}
// the press speeds up when people are waiting, and rushes an example poster the moment a real viewer shows up
setInterval(() => {
  const q = model.queue.length;
  speed = model.current?.demo && q ? 5 : q >= 10 ? 2.4 : q >= 5 ? 1.8 : q >= 2 ? 1.35 : 1;
}, 100);

// ---------- dust in the lantern light + coin bursts ----------
const fx = $('fx').getContext('2d');
const motes = Array.from({ length: 34 }, () => ({ x: Math.random() * W, y: 200 + Math.random() * 1300, r: 1 + Math.random() * 2.2, vx: (Math.random() - 0.5) * 8, vy: -4 - Math.random() * 8, a: Math.random() * 6 }));
let coins = [];
function coinBurst(n) {
  for (let i = 0; i < n; i++) coins.push({ x: 300 + Math.random() * 480, y: 330 + Math.random() * 60, vx: (Math.random() - 0.5) * 420, vy: -200 - Math.random() * 520, r: 9 + Math.random() * 9, life: 1.6 + Math.random() * 0.8, spin: Math.random() * 6 });
  if (coins.length > 400) coins = coins.slice(-400);
}
let fxLast = performance.now();
function fxFrame(now) {
  const dt = Math.min(0.05, (now - fxLast) / 1000);
  fxLast = now;
  fx.clearRect(0, 0, W, H);
  for (const m of motes) {
    m.x += m.vx * dt; m.y += m.vy * dt; m.a += dt;
    if (m.y < 180) { m.y = 1500; m.x = Math.random() * W; }
    fx.fillStyle = `rgba(255,220,160,${0.12 + 0.12 * Math.sin(m.a * 1.7)})`;
    fx.beginPath(); fx.arc(m.x, m.y, m.r, 0, 6.3); fx.fill();
  }
  for (const c of coins) {
    c.life -= dt; c.vy += 1300 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.spin += dt * 9;
    const w = Math.abs(Math.cos(c.spin)) * c.r + 1.5;
    fx.globalAlpha = Math.min(1, c.life * 2);
    fx.fillStyle = '#ffcf33';
    fx.beginPath(); fx.ellipse(c.x, c.y, w, c.r, 0, 0, 6.3); fx.fill();
    fx.fillStyle = '#fff3b0';
    fx.beginPath(); fx.ellipse(c.x - w * 0.25, c.y - c.r * 0.25, w * 0.35, c.r * 0.35, 0, 0, 6.3); fx.fill();
  }
  fx.globalAlpha = 1;
  coins = coins.filter(c => c.life > 0 && c.y < H);
  requestAnimationFrame(fxFrame);
}
requestAnimationFrame(fxFrame);

// ---------- TikTok events (through the local server) ----------
const net = new Net();
let status = { connected: false, offline: false };
// shrinks an element's text until its legend row fits (bounties come from config, so lengths vary)
function shrinkToFit(el, row, min = 14) {
  el.style.fontSize = '';
  for (let size = parseFloat(getComputedStyle(el).fontSize); row.scrollWidth > row.clientWidth && size > min; size -= 1) el.style.fontSize = `${size - 1}px`;
}
function showLegend() {
  $('legend-like').textContent = `+${compact(model.cfg.likeBounty)}`;
  $('legend-follow').textContent = `+${compact(model.cfg.followBounty)}`;
  $('legend-coin').textContent = `+${money(model.cfg.coinBounty)}`;
  for (const id of ['legend-like', 'legend-follow']) shrinkToFit($(id).parentElement, $(id).parentElement);
  shrinkToFit($('legend-coin'), $('legend-coin').parentElement);
}
showLegend();
void document.fonts.ready.then(showLegend); // widths change once the web fonts arrive
function showHealth() {
  $('handle').textContent = status.username ? `@${status.username}` : '';
  $('health').textContent = DEMO ? 'DEMO' : params.has('sim') ? 'SIM' : !net.online ? 'no server' : status.offline ? 'rehearsal' : status.connected ? '' : 'waiting for LIVE…';
}
net.on('hello', m => {
  if (m.build) {
    if (window.__build && window.__build !== m.build) { location.reload(); return; } // a newer page was built: load it
    window.__build = m.build;
  }
  status = m.status || status;
  Object.assign(model.cfg, bountyConfig(m.bounty));
  showLegend();
  showHealth();
});
net.on('status', m => { status = m; showHealth(); });
net.on('online', showHealth);
net.on('offline', showHealth);
net.on('join', m => model.join(m.user));
net.on('chat', m => model.chat(m.user));
net.on('like', m => model.like(m.user, m.count));
net.on('follow', m => model.follow(m.user));
net.on('share', m => model.share(m.user));
net.on('gift', m => model.gift(m.user, m.coins, m.giftName));
if (!DEMO) net.connect();
showHealth();

// ---------- rehearsal crowd: ?sim=30 ----------
const NAMES = ['Maya', 'Liam 🔥', 'Sofia', 'Noah', 'Emma', 'cool_user_42', 'Olivia', 'Lucas', 'Mia 🌸', 'Ethan', 'Ava', 'Leo', 'Zoe', 'Дима', 'Amir', 'נועה',
  'Hana', 'Diego', 'Chloe', 'Omar', 'Lily', 'night_owl7', 'Isla', 'Kai', 'Nina', 'Ravi', 'Elena', 'Jack', 'Yuki', 'Sam', 'Aria', 'Theo'];
const simUser = i => ({ userId: `sim_${i}`, nickname: NAMES[i % NAMES.length] + (i >= NAMES.length ? ` ${Math.floor(i / NAMES.length) + 1}` : ''), avatarUrl: null });
if (params.has('sim')) {
  const total = Math.max(1, Number(params.get('sim')) || 20);
  setInterval(() => {
    const u = simUser(Math.floor(Math.random() * total));
    const r = Math.random();
    if (r < 0.45) model.chat(u);
    else if (r < 0.85) model.like(u, 3 + Math.floor(Math.random() * 20));
    else if (r < 0.9) model.follow(u);
    else if (r < 0.975) model.gift(u, 1, 'Rose');
    else model.gift(u, Math.random() < 0.7 ? 5 : 30, 'Doughnut');
  }, Number(params.get('every')) || 1800);
}
if (params.has('sim') || params.has('dev')) {
  let n = 500;
  addEventListener('keydown', e => {
    const u = simUser(e.shiftKey ? n++ : 0);
    if (e.key === 'c') model.chat(simUser(n++));
    if (e.key === 'j') model.join(simUser(n++));
    if (e.key === 'l') model.like(u, 20);
    if (e.key === 'f') model.follow(u);
    if (e.key === 'g') model.gift(u, 1, 'Rose');
    if (e.key === 'h') model.gift(u, 5, 'Finger Heart');
    if (e.key === 'd') model.gift(u, 30, 'Doughnut');
  });
}

renderTop();
renderQueue();
void run();
window.wanted = { model, wall, rankOf, seedOf };
