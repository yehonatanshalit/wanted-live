// Turns raw TikTok LIVE messages into small game events. No game rules live here.
const id = value => value !== undefined && value !== null && String(value) !== '0' && String(value) !== '' ? String(value) : null;

export function normalizeUser(data) {
  const user = data.user || {};
  // tiktok-live-connector 2.5 ships v3 protobuf names; also accept the older ones.
  const userId = id(user.id) || id(user.userId) || id(user.idStr) || id(data.userId);
  if (!userId) throw new Error('Event has no stable user ID');
  // TikTok usually sends only a tiny thumbnail (72–100 px). Ask for bigger versions first; the thumbnail stays as the fallback.
  const listed = [user.profilePictureLarge?.url?.[0], user.avatarLarge?.urlList?.[0], user.profilePictureMedium?.url?.[0], user.avatarMedium?.urlList?.[0],
    user.profilePicture?.url?.[0], user.avatarThumb?.urlList?.[0], user.profilePictureUrl, data.profilePictureUrl].filter(u => typeof u === 'string' && u);
  const thumb = listed.at(-1);
  const bigger = thumb && /([:_])\d{2,3}([:x])\d{2,3}(\.\w+)(?=\?|$)/.test(thumb) ? thumb.replace(/([:_])\d{2,3}([:x])\d{2,3}(\.\w+)(?=\?|$)/, '$1720$2720$3') : null;
  const sources = [...new Set([...listed.slice(0, -1), bigger, thumb].filter(Boolean))];
  return {
    userId, uniqueId: String(user.uniqueId || user.displayId || data.uniqueId || '').slice(0, 128),
    nickname: String(user.nickname || data.nickname || user.uniqueId || 'Viewer').slice(0, 64),
    avatarSource: sources[0] || null,
    avatarSources: sources, // best quality first
  };
}

export class EventFeed {
  constructor({ emit, remember = () => null, catalog = () => null, now = Date.now, streakIdleMs = 12000 } = {}) {
    Object.assign(this, { emit, remember, catalog, now, streakIdleMs });
    this.streaks = new Map(); // key → { count, at, done }
    this.frames = new Map();  // dedupe key → time
  }
  // `remember` stores the avatar source and returns the public user object sent to the page.
  user(data) { return this.remember(normalizeUser(data)); }
  member(data) { this.emit({ type: 'join', user: this.user(data) }); }
  follow(data) { this.emit({ type: 'follow', user: this.user(data) }); }
  share(data) { this.emit({ type: 'share', user: this.user(data) }); }
  chat(data) {
    const text = String(data.comment ?? data.content ?? '').slice(0, 200);
    if (text) this.emit({ type: 'chat', user: this.user(data), text });
  }
  like(data) {
    const count = Math.min(Math.max(0, Number(data.count ?? data.likeCount) || 0), 1000);
    if (count) this.emit({ type: 'like', user: this.user(data), count });
  }
  // Gifts are reported the moment they happen: a streak (tap-tap-tap) emits only what each frame ADDS.
  gift(data) {
    const user = normalizeUser(data);
    const sources = [data.giftDetails, data.gift, data.extendedGiftInfo, data].filter(Boolean);
    const pick = (...keys) => { for (const s of sources) for (const k of keys) if (s[k] !== undefined && s[k] !== null && s[k] !== '') return s[k]; return undefined; };
    const giftId = id(data.giftId) || id(pick('id', 'giftId'));
    if (!giftId) throw new Error('Gift has no id');
    let unit = Number(pick('diamondCount', 'diamond_count'));
    let name = pick('giftName', 'name');
    if (!Number.isSafeInteger(unit) || unit <= 0) {
      const known = this.catalog(giftId);
      if (known) { unit = known.diamonds; name = name || known.name; }
    }
    if (!Number.isSafeInteger(unit) || unit <= 0) throw new Error(`Gift ${giftId} has no coin value`); // never invent a value
    const count = Math.min(Math.max(1, Math.floor(Number(data.repeatCount) || 1)), 100000);
    const ended = data.repeatEnd === true || Number(data.repeatEnd) === 1;
    const streakable = Number(pick('giftType', 'type')) === 1;
    const msgId = id(data.common?.msgId) || id(data.msgId);
    const groupId = id(data.groupId) || id(data.streakId);
    const now = this.now();
    this.sweep(now);
    const frame = msgId ? `${msgId}|${ended}` : `${user.userId}|${giftId}|${groupId}|${count}|${ended}`;
    if (this.frames.has(frame)) return null;
    this.frames.set(frame, now);
    let added = count;
    if (streakable) {
      const key = `${user.userId}|${giftId}|${groupId || ''}`;
      const state = this.streaks.get(key);
      if (state && (groupId || !state.done)) {
        added = Math.max(0, count - state.count); // same streak: only the new part
        state.count = Math.max(state.count, count);
        state.at = now;
        state.done ||= ended;
      } else this.streaks.set(key, { count, at: now, done: ended });
      // without a group id a finished streak is forgotten at once so the next tap starts fresh
      if (!groupId && ended) this.streaks.delete(key);
    }
    if (!added) return null;
    const event = { type: 'gift', user: this.remember(user), coins: added * unit, count: added, unit, giftName: String(name || 'Gift').slice(0, 64) };
    this.emit(event);
    return event;
  }
  sweep(now) {
    if (this.frames.size > 4000) for (const [k, t] of this.frames) if (now - t > 120000) this.frames.delete(k);
    for (const [k, s] of this.streaks) if (now - s.at > (s.done ? 120000 : this.streakIdleMs)) this.streaks.delete(k);
  }
}
