// WANTED LIVE — rules only (no drawing). Every viewer can get a WANTED poster printed with their photo,
// a random silly "crime" and a bounty. Likes, follows and gifts raise the bounty; gifts print in gold, first.
import { CRIMES } from './crimes.js';

export const CFG = {
  likeBounty: 500,          // $ per like
  followBounty: 100000,
  shareBounty: 50000,
  coinBounty: 1000000,      // $ per gift coin
  reprintMs: 120000,        // a free re-print of an unchanged poster needs this long
  maxQueue: 40,
  joinQueueLimit: 3,        // people who only joined get a poster while the press is nearly idle
  likeQueueLimit: 8,
};

export { CRIMES };
// Keeps only the bounty settings a streamer may change, and only when they are positive numbers.
export const BOUNTY_KEYS = ['likeBounty', 'followBounty', 'shareBounty', 'coinBounty'];
export function bountyConfig(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const key of BOUNTY_KEYS) {
    const value = input[key];
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) out[key] = value;
  }
  return out;
}
export const RANKS = [[100000000, 'KINGPIN'], [10000000, 'LEGEND'], [1000000, 'MOST WANTED'], [100000, 'NOTORIOUS'], [25000, 'OUTLAW'], [0, 'ROOKIE']];
export const rankOf = bounty => RANKS.find(([min]) => bounty >= min)[1];
export const money = n => `$${Math.round(n).toLocaleString('en-US')}`;

const DEMOS = [
  { name: 'YOUR NAME HERE', emoji: '❓', crime: 'not typing in the chat yet', cta: true },
  { name: 'Whiskers', emoji: '🐱', crime: 'knocking cups off the table' },
  { name: 'YOUR NAME HERE', emoji: '❓', crime: 'watching without a poster', cta: true },
  { name: 'Good Boy', emoji: '🐶', crime: 'stealing socks' },
  { name: 'YOUR NAME HERE', emoji: '❓', crime: 'not typing in the chat yet', cta: true },
  { name: 'Sir Quacks', emoji: '🦆', crime: 'loud quacking after 10 PM' },
  { name: 'YOUR NAME HERE', emoji: '❓', crime: 'being too shy to comment', cta: true },
  { name: 'Lil Hamster', emoji: '🐹', crime: 'running all night' },
];

const SAVE_TTL_MS = 4 * 3600 * 1000;
const SAVE_LIMIT = 400;
const isFresh = (seen, now) => Number.isFinite(seen) && now - seen < SAVE_TTL_MS;

export function loadSaved(data, now) {
  if (!Array.isArray(data?.list)) return new Map();
  const saved = new Map();
  for (const entry of data.list) {
    const seen = entry?.seen ?? data.at; // legacy snapshots stored a single timestamp
    if (entry?.id != null && isFresh(seen, now)) {
      saved.set(entry.id, { ...entry, seen });
    }
  }
  return saved;
}

export function mergeSaved(saved, outlaws, now) {
  const merged = new Map(saved);
  for (const { id, bounty, crime, coins, seen } of outlaws.values()) {
    merged.set(id, { id, bounty, crime, coins, seen });
  }
  return [...merged.values()]
    .filter(({ seen }) => isFresh(seen, now))
    .sort((a, b) => b.bounty - a.bounty)
    .slice(0, SAVE_LIMIT);
}

export class Wanted {
  constructor({ emit = () => {}, random = Math.random, now = Date.now, cfg = {}, restore = () => null } = {}) {
    this.cfg = { ...CFG, ...cfg };
    Object.assign(this, { emit, random, now, restore });
    this.outlaws = new Map();
    this.queue = [];
    this.current = null;
    this.once = new Set();
    this.demoSeq = 0;
    this.seq = 0;
    this.printed = 0;
  }
  ensure(user) {
    const seen = this.now();
    let o = this.outlaws.get(user.userId);
    if (o) {
      o.seen = seen;
      if (user.nickname) o.name = user.nickname;
      if (user.avatarUrl) o.avatarUrl = user.avatarUrl;
      return o;
    }
    const remembered = this.restore(user.userId);
    const old = remembered && (remembered.seen == null || isFresh(remembered.seen, seen)) ? remembered : null;
    o = {
      id: user.userId, seen, name: user.nickname || 'Viewer', avatarUrl: user.avatarUrl || null,
      // most start small, a lucky few start high: $1,000 – $99,000
      bounty: old?.bounty ?? 1000 * (1 + Math.floor(this.random() ** 2.4 * 99)),
      crime: old?.crime ?? CRIMES[Math.floor(this.random() * CRIMES.length)],
      coins: old?.coins ?? 0, likes: 0, prints: 0, lastPrintAt: -Infinity, lastPrintBounty: 0, seq: this.seq++,
    };
    this.outlaws.set(o.id, o);
    if (this.outlaws.size > 3000) this.outlaws.delete(this.outlaws.keys().next().value);
    return o;
  }
  queued(o) { return this.queue.find(j => j.o === o); }
  addBounty(o, amount, why) {
    o.bounty += amount;
    this.emit('bounty', { o, amount, why });
  }
  // free print request; returns the job or null
  request(o, why, { limit = this.cfg.maxQueue } = {}) {
    if (this.queued(o) || this.current?.o === o) return null;
    if (this.queue.length >= limit) return null;
    const fresh = this.now() - o.lastPrintAt >= this.cfg.reprintMs || o.bounty !== o.lastPrintBounty;
    if (o.prints && !fresh) return null;
    const job = { o, why, gold: o.coins > 0, demo: false };
    this.queue.push(job);
    this.emit('queue');
    return job;
  }
  join(user) { const o = this.ensure(user); if (!o.prints) this.request(o, 'join', { limit: this.cfg.joinQueueLimit }); }
  chat(user) { this.request(this.ensure(user), 'chat'); }
  like(user, count = 1) {
    const o = this.ensure(user);
    const n = Math.min(200, Math.max(0, Math.floor(count)));
    if (!n) return;
    o.likes += n;
    this.addBounty(o, n * this.cfg.likeBounty, 'like');
    if (!o.prints) this.request(o, 'like', { limit: this.cfg.likeQueueLimit });
  }
  follow(user) { this.bonus(user, 'follow', this.cfg.followBounty); }
  share(user) { this.bonus(user, 'share', this.cfg.shareBounty); }
  bonus(user, kind, amount) {
    const o = this.ensure(user);
    const key = `${kind}:${o.id}`;
    if (this.once.has(key)) return;
    this.once.add(key);
    this.addBounty(o, amount, kind);
    this.request(o, kind);
  }
  // every coin is worth a fortune; gifters print in gold and jump the line (behind earlier gifters)
  gift(user, coins, giftName = 'Gift') {
    coins = Math.max(1, Math.floor(coins));
    const o = this.ensure(user);
    o.coins += coins;
    this.addBounty(o, coins * this.cfg.coinBounty, 'gift');
    this.emit('gift', { o, coins, giftName });
    if (this.current?.o === o) { this.current.gold = true; this.emit('upgrade', { job: this.current }); return; }
    let job = this.queued(o);
    if (job?.why === 'gift') return; // already in the gold line: keeps its place, bounty already grew
    if (job) this.queue.splice(this.queue.indexOf(job), 1);
    else job = { o, why: 'gift', demo: false };
    job.gold = true;
    job.why = 'gift';
    const at = this.queue.findLastIndex(j => j.why === 'gift') + 1;
    this.queue.splice(at, 0, job);
    if (this.queue.length > this.cfg.maxQueue) {
      const drop = this.queue.findLastIndex(j => j.why !== 'gift');
      if (drop >= 0) this.queue.splice(drop, 1);
    }
    this.emit('queue');
  }
  // the press asks for its next poster; with nobody waiting it prints an example
  next() {
    const job = this.queue.shift() || null;
    if (job) {
      job.o.prints++;
      job.o.lastPrintAt = this.now();
      job.o.lastPrintBounty = job.o.bounty;
      this.printed++;
      this.current = job;
      this.emit('queue');
      return job;
    }
    const d = DEMOS[this.demoSeq++ % DEMOS.length];
    this.current = { demo: true, gold: false, why: 'demo', o: { id: `demo_${this.demoSeq}`, name: d.name, emoji: d.emoji, crime: d.crime, cta: Boolean(d.cta), bounty: 0, coins: 0, demo: true } };
    return this.current;
  }
  done() {
    const job = this.current;
    this.current = null;
    // the bounty may have grown while the poster was printing; that alone is no reason for a free re-print
    if (job && !job.demo) job.o.lastPrintBounty = job.o.bounty;
  }
  board(n = 3) {
    return [...this.outlaws.values()].filter(o => o.prints > 0).sort((a, b) => b.bounty - a.bounty || a.seq - b.seq).slice(0, n);
  }
}
