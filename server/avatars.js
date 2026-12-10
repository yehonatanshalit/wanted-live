import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { request as httpsRequest } from 'node:https';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, readdir, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';

export const AVATAR_HOSTS = ['*.tiktokcdn.com', '*.tiktokcdn-us.com', '*.ibyteimg.com'];
const LIMIT = 2 * 1024 * 1024;
const blocked = new BlockList();
for (const [address, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]]) blocked.addSubnet(address, bits, 'ipv4');
for (const [address, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) blocked.addSubnet(address, bits, 'ipv6');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
export function isPublicAddress(address) {
  const family = isIP(address);
  return family === 4 ? !blocked.check(address, 'ipv4') : family === 6 &&
    globalV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
}
function matches(host, pattern) {
  if (pattern.startsWith('*.')) return host.endsWith(pattern.slice(1)) && host !== pattern.slice(2);
  return host === pattern;
}
export function validateAvatarUrl(value, allowlist = AVATAR_HOSTS) {
  if (typeof value !== 'string' || value.length > 4096) throw new Error('Invalid avatar URL');
  const url = new URL(value);
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') ||
      url.hash || isIP(host.replace(/^\[|\]$/g, '')) || !AVATAR_HOSTS.some(p => matches(host, p)) ||
      !allowlist.some(p => matches(host, p.toLowerCase()))) throw new Error('Avatar URL is not an allowed HTTPS TikTok CDN URL');
  return url;
}
export function imageType(bytes) {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
      bytes.toString('ascii', 12, 16) === 'IHDR') return 'image/png';
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 16 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' &&
      ['VP8 ', 'VP8L', 'VP8X'].includes(bytes.toString('ascii', 12, 16))) return 'image/webp';
  throw new Error('Avatar is not PNG, JPEG or WebP');
}

// Fetch accepts the dispatcher interface. Use built-in HTTPS for its transport so DNS is
// pinned to a vetted address, while TLS SNI/certificate validation still use the CDN name.
// This avoids a DNS check/fetch race without introducing an undici dependency.
export function pinnedDispatcher(url, address, request = httpsRequest) {
  return {
    dispatch(options, handler) {
      let response;
      const req = request(url, {
        method: 'GET', agent: false,
        headers: { Accept: 'image/png,image/jpeg,image/webp', 'Accept-Encoding': 'identity' },
        lookup: (_host, opts, callback) => {
          if (opts.all) callback(null, [address]);
          else callback(null, address.address, address.family);
        },
      });
      req.once('error', error => handler.onError(error));
      handler.onConnect(error => req.destroy(error || new Error('Avatar fetch aborted')));
      req.once('response', res => {
        response = res;
        if (handler.onHeaders(res.statusCode, res.rawHeaders, () => res.resume(), res.statusMessage) === false) res.pause();
        res.on('data', chunk => { if (handler.onData(chunk) === false) res.pause(); });
        res.once('end', () => handler.onComplete(res.rawTrailers));
        res.once('error', error => handler.onError(error));
      });
      req.once('close', () => { if (response && !response.complete) response.destroy(); });
      req.end();
      return true;
    },
  };
}
async function resolvePublic(hostname, signal) {
  signal.throwIfAborted();
  let onAbort;
  try {
    const addresses = await Promise.race([
      lookup(hostname, { all: true, verbatim: true }),
      new Promise((_, reject) => {
        onAbort = () => reject(signal.reason);
        signal.addEventListener('abort', onAbort, { once: true });
      }),
    ]);
    if (!addresses.length || addresses.some(x => !isPublicAddress(x.address))) throw new Error('Avatar DNS contains a non-public address');
    return addresses[0];
  } finally { signal.removeEventListener('abort', onAbort); }
}
export async function downloadAvatar(value, allowlist, signal) {
  let url = validateAvatarUrl(value, allowlist);
  for (let redirects = 0; redirects <= 4; redirects++) {
    const address = await resolvePublic(url.hostname, signal);
    const response = await fetch(url, { redirect: 'manual', signal, dispatcher: pinnedDispatcher(url, address) });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      const location = response.headers.get('location');
      if (!location || redirects === 4) throw new Error('Invalid/too many avatar redirects');
      url = validateAvatarUrl(new URL(location, url).href, allowlist);
      continue;
    }
    if (!response.ok || Number(response.headers.get('content-length')) > LIMIT ||
        ![null, 'identity'].includes(response.headers.get('content-encoding'))) {
      await response.body?.cancel();
      throw new Error('Avatar response rejected');
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > LIMIT) throw new Error('Avatar exceeds 2 MB');
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    return { bytes, contentType: imageType(bytes) };
  }
}

export class AvatarCache {
  constructor(directory, allowlist) {
    this.directory = directory;
    this.allowlist = allowlist;
    this.pending = new Map();
    this.controllers = new Set();
    this.closed = false;
  }
  valid(url) { try { validateAvatarUrl(url, this.allowlist); return true; } catch { return false; } }
  async get(userId, source) {
    if (this.closed) throw new Error('Avatar cache closed');
    validateAvatarUrl(source, this.allowlist);
    const key = createHash('sha256').update(`${userId}\n${source}`).digest('hex');
    if (this.pending.has(key)) return this.pending.get(key);
    if (this.pending.size >= 8) throw new Error('Avatar fetch capacity reached');
    const task = this.load(key, source).finally(() => this.pending.delete(key));
    this.pending.set(key, task);
    return task;
  }
  async load(key, source) {
    const filename = join(this.directory, `${key}.img`);
    await mkdir(this.directory, { recursive: true });
    try {
      const info = await stat(filename);
      if (info.size <= LIMIT && Date.now() - info.mtimeMs < 24 * 3600 * 1000) {
        const bytes = await readFile(filename);
        return { bytes, contentType: imageType(bytes) };
      }
    } catch { /* Missing or invalid cache entries are replaced. */ }
    const controller = new AbortController();
    this.controllers.add(controller);
    const timeout = setTimeout(() => controller.abort(new Error('Avatar exceeded 5 seconds')), 5000);
    let temp;
    try {
      const result = await downloadAvatar(source, this.allowlist, controller.signal);
      temp = `${filename}.${randomUUID()}.tmp`;
      await writeFile(temp, result.bytes);
      await rename(temp, filename);
      await this.prune();
      return result;
    } finally {
      clearTimeout(timeout);
      this.controllers.delete(controller);
      if (temp) await unlink(temp).catch(() => {});
    }
  }
  async prune() {
    const entries = await readdir(this.directory);
    const files = (await Promise.all(entries.filter(x => x.endsWith('.img')).map(async name => {
      try { return { name, ...await stat(join(this.directory, name)) }; } catch { return null; }
    }))).filter(Boolean).sort((a, b) => b.mtimeMs - a.mtimeMs);
    let total = 0;
    for (const [index, file] of files.entries()) {
      total += file.size;
      if (index >= 512 || total > 256 * 1024 * 1024) await unlink(join(this.directory, file.name)).catch(() => {});
    }
  }
  async close() {
    this.closed = true;
    for (const controller of this.controllers) controller.abort(new Error('Server shutting down'));
    await Promise.allSettled(this.pending.values());
  }
}
