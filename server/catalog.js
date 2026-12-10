import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { log } from './config.js';

// TikTok's public gift list (no signing, no paid plan): id → diamond value. Live gift messages often arrive
// without a price, so every gift is priced from here. A copy is kept on disk for offline starts.
const URLS = ['https://webcast.tiktok.com/webcast/gift/list/?aid=1988', 'https://webcast.us.tiktok.com/webcast/gift/list/?aid=1988'];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

export class GiftCatalog {
  constructor(file) {
    this.file = file;
    this.map = new Map();
    this.timer = null;
    try {
      for (const [id, v] of Object.entries(JSON.parse(readFileSync(file, 'utf8')))) this.map.set(id, v);
    } catch { /* first run */ }
  }

  get size() { return this.map.size; }

  get(id) { return this.map.get(String(id)) || null; }

  async refresh() {
    let lastError;
    for (const url of URLS) {
      try {
        const response = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(25000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const gifts = (await response.json())?.data?.gifts;
        if (!Array.isArray(gifts) || gifts.length < 100) throw new Error('unexpected gift list');
        const next = new Map();
        for (const g of gifts) {
          const diamonds = Number(g.diamond_count);
          if (g.id && Number.isSafeInteger(diamonds) && diamonds > 0) next.set(String(g.id), { diamonds, name: String(g.name || '').slice(0, 128) });
        }
        if (next.size < 100) throw new Error('gift list too small');
        this.map = next;
        try {
          mkdirSync(dirname(this.file), { recursive: true });
          writeFileSync(this.file, JSON.stringify(Object.fromEntries(next)));
        } catch (error) { log('warn', 'gift_catalog_save_failed', { error: error.message }); }
        log('info', 'gift_catalog_loaded', { gifts: next.size });
        return true;
      } catch (error) { lastError = error; }
    }
    log('warn', 'gift_catalog_refresh_failed', { error: lastError?.message, cached: this.map.size });
    return false;
  }

  // Refresh now and every few hours (new gifts/prices appear over time).
  async start(intervalMs = 6 * 3600 * 1000) {
    await this.refresh();
    this.timer = setInterval(() => void this.refresh(), intervalMs);
    this.timer.unref?.();
  }

  stop() { clearInterval(this.timer); }
}
