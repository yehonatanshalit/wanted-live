import test from 'node:test';
import assert from 'node:assert/strict';
import { EventFeed, normalizeUser } from './events.js';

const user = { id: '77', uniqueId: 'fan', nickname: 'Fan' };
function feed(options = {}) {
  const out = [];
  let t = 1000;
  const f = new EventFeed({ emit: e => out.push(e), remember: u => ({ userId: u.userId, nickname: u.nickname }), now: () => t, ...options });
  return { f, out, tick: ms => { t += ms; } };
}
const rose = (repeatCount, repeatEnd, extra = {}) => ({ user, giftId: 5655, repeatCount, repeatEnd, giftDetails: { giftType: 1, diamondCount: 1, giftName: 'Rose' }, ...extra });

test('a tapped streak pays each rose exactly once, as it happens', () => {
  const { f, out } = feed();
  f.gift(rose(1, false, { common: { msgId: 'a' }, groupId: 'g1' }));
  f.gift(rose(2, false, { common: { msgId: 'b' }, groupId: 'g1' }));
  f.gift(rose(5, false, { common: { msgId: 'c' }, groupId: 'g1' }));
  f.gift(rose(5, true, { common: { msgId: 'c' }, groupId: 'g1' }));   // end frame repeats the total
  f.gift(rose(5, true, { common: { msgId: 'c' }, groupId: 'g1' }));   // duplicate delivery
  assert.deepEqual(out.map(e => e.coins), [1, 1, 3]);
});

test('two separate single roses without a group id both count', () => {
  const { f, out } = feed();
  f.gift(rose(1, false, { common: { msgId: 'a' } }));
  f.gift(rose(1, true, { common: { msgId: 'a' } }));
  f.gift(rose(1, false, { common: { msgId: 'b' } }));
  f.gift(rose(1, true, { common: { msgId: 'b' } }));
  assert.equal(out.reduce((s, e) => s + e.coins, 0), 2);
});

test('only an end frame arrives: the whole streak is paid once', () => {
  const { f, out } = feed();
  f.gift(rose(7, true, { common: { msgId: 'z' }, groupId: 'g9' }));
  assert.deepEqual(out.map(e => e.coins), [7]);
});

test('non-streak gifts use the catalogue price and are never invented', () => {
  const { f, out } = feed({ catalog: id => (id === '9' ? { diamonds: 30, name: 'Doughnut' } : null) });
  f.gift({ user, giftId: 9, repeatCount: 1, common: { msgId: 'q' } });
  assert.deepEqual([out[0].coins, out[0].giftName], [30, 'Doughnut']);
  assert.throws(() => f.gift({ user, giftId: 12345, repeatCount: 1, common: { msgId: 'r' } }), /no coin value/);
});

test('chat, likes and joins are forwarded with the public user only', () => {
  const { f, out } = feed();
  f.member({ user });
  f.chat({ user, comment: ' 2 ' });
  f.like({ user, count: 15, total: '900' });
  f.like({ user, count: 0 });
  assert.deepEqual(out.map(e => e.type), ['join', 'chat', 'like']);
  assert.equal(out[1].text, ' 2 ');
  assert.equal(out[2].count, 15);
  assert.deepEqual(out[0].user, { userId: '77', nickname: 'Fan' });
});

test('avatars: bigger versions are tried before the tiny thumbnail', () => {
  const thumb = 'https://p16-sign.tiktokcdn.com/tos/abc~tplv-tiktokx-cropcenter:100:100.webp?x-expires=1&x-signature=z';
  const u = normalizeUser({ user: { id: '5', nickname: 'N', profilePicture: { url: [thumb] } } });
  assert.deepEqual(u.avatarSources, [thumb.replace(':100:100', ':720:720'), thumb]);
  const withLarge = normalizeUser({ user: { id: '5', profilePictureLarge: { url: ['https://x.tiktokcdn.com/big.jpg'] }, profilePicture: { url: [thumb] } } });
  assert.equal(withLarge.avatarSources[0], 'https://x.tiktokcdn.com/big.jpg');
  assert.equal(withLarge.avatarSources.at(-1), thumb);
  assert.deepEqual(normalizeUser({ user: { id: '5' } }).avatarSources, []);
});
