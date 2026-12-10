// Turns raw TikTok LIVE messages into small game events. No game rules live here.
import { GiftStreaks } from 'tiktok-live-gift-streaks';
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
    // what each gift frame ADDS (TikTok sends cumulative streak counts and repeats frames)
    this.streaks = new GiftStreaks({ idleMs: streakIdleMs, now, price: id => this.catalog(id)?.diamonds });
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
  // Gifts are reported the moment they happen: a streak (tap-tap-tap) emits only what each frame adds.
  gift(data) {
    const user = normalizeUser(data);
    const gift = this.streaks.add(data);
    if (!gift) return null;
    if (!gift.diamondCount) throw new Error(`Gift ${gift.giftId} has no coin value`); // never invent a value
    const name = gift.giftName || this.catalog(gift.giftId)?.name || 'Gift';
    const event = { type: 'gift', user: this.remember(user), coins: gift.diamonds, count: gift.added, unit: gift.diamondCount, giftName: String(name).slice(0, 64) };
    this.emit(event);
    return event;
  }
}
