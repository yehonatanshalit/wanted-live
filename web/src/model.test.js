import test from 'node:test';
import assert from 'node:assert/strict';
import { Wanted, rankOf, money } from './model.js';

const u = id => ({ userId: id, nickname: id });
function make(cfg = {}) {
  const events = [];
  let t = 0;
  const w = new Wanted({ emit: (type, data) => events.push({ type, ...data }), random: () => 0.5, now: () => t, cfg });
  return { w, events, tick: ms => { t += ms; } };
}
const print = w => { const job = w.next(); w.done(); return job; };

test('a chat message prints one poster; spamming does not print more', () => {
  const { w, tick } = make();
  w.chat(u('a')); w.chat(u('a'));
  assert.equal(w.queue.length, 1);
  assert.equal(print(w).o.id, 'a');
  w.chat(u('a'));
  assert.equal(w.queue.length, 0);           // same bounty, too soon
  tick(w.cfg.reprintMs);
  w.chat(u('a'));
  assert.equal(w.queue.length, 1);           // later it is welcome again
});

test('likes raise the bounty and earn a re-print', () => {
  const { w } = make();
  w.chat(u('a'));
  print(w);
  const before = w.outlaws.get('a').bounty;
  w.like(u('a'), 10);
  assert.equal(w.outlaws.get('a').bounty, before + 5000);
  w.chat(u('a'));
  assert.equal(w.queue.length, 1);
});

test('a gift is worth $1M per coin, prints gold and jumps ahead of free posters but not ahead of earlier gifters', () => {
  const { w } = make();
  w.chat(u('a')); w.chat(u('b'));
  w.gift(u('g1'), 1);
  w.gift(u('g2'), 5);
  w.gift(u('g1'), 1);                          // a second rose: same poster, bigger bounty
  assert.deepEqual(w.queue.map(j => j.o.id), ['g1', 'g2', 'a', 'b']);
  assert.ok(w.queue[0].gold && !w.queue[2].gold);
  assert.ok(w.outlaws.get('g1').bounty >= 2000000);
  assert.equal(w.outlaws.get('g1').coins, 2);
});

test('a gift while your own poster is printing upgrades it instead of queueing another', () => {
  const { w, events } = make();
  w.chat(u('a'));
  const job = w.next();
  w.gift(u('a'), 1);
  assert.ok(job.gold);
  assert.equal(w.queue.length, 0);
  assert.ok(events.some(e => e.type === 'upgrade'));
});

test('joiners only get a poster while the press is nearly idle; follow pays once', () => {
  const { w } = make();
  for (const id of ['a', 'b', 'c', 'd', 'e']) w.join(u(id));
  assert.equal(w.queue.length, w.cfg.joinQueueLimit);
  const base = w.ensure(u('z')).bounty;
  w.follow(u('z')); w.follow(u('z'));
  assert.equal(w.outlaws.get('z').bounty, base + w.cfg.followBounty);
});

test('an idle press prints examples that never reach the board', () => {
  const { w } = make();
  const job = w.next();
  assert.ok(job.demo && job.o.cta);
  w.done();
  assert.deepEqual(w.board(), []);
  w.chat(u('a')); print(w);
  w.gift(u('b'), 1); print(w);
  assert.deepEqual(w.board().map(o => o.id), ['b', 'a']);
});

test('ranks and money formatting', () => {
  assert.equal(rankOf(1000), 'ROOKIE');
  assert.equal(rankOf(1000000), 'MOST WANTED');
  assert.equal(rankOf(250000000), 'KINGPIN');
  assert.equal(money(1250000), '$1,250,000');
});
