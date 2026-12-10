import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { stat, realpath } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocketServer, WebSocket } from 'ws';
import { GiftCatalog } from './catalog.js';
import { AvatarCache } from './avatars.js';
import { EventFeed } from './events.js';
import { SERVER_DIR, loadConfig, log } from './config.js';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.woff2': 'font/woff2' };
const fail = (code, message) => Object.assign(new Error(message), { statusCode: code });
const isLocal = address => address === '::1' || /^127\./.test(address || '') || /^::ffff:127\./i.test(address || '');
function contained(root, filename) {
  const rel = relative(root, filename);
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..\\') && !rel.startsWith('../');
}
async function serveStatic(request, response, pathname, directory) {
  let root;
  try { root = await realpath(directory); } catch { return false; }
  const candidate = resolve(root, `.${pathname}`);
  if (!contained(root, candidate)) throw fail(403, 'Invalid path');
  let filename, info;
  try { filename = await realpath(candidate); info = await stat(filename); } catch { /* fall through to index.html */ }
  if (!info?.isFile()) {
    if (extname(pathname)) return false;
    try { filename = await realpath(join(root, 'index.html')); info = await stat(filename); } catch { return false; }
  }
  if (!contained(root, filename) || !info.isFile()) throw fail(403, 'Invalid path');
  response.writeHead(200, { 'Content-Type': MIME[extname(filename)] || 'application/octet-stream', 'Content-Length': info.size,
    'X-Content-Type-Options': 'nosniff', 'Cache-Control': extname(filename) === '.html' ? 'no-cache' : 'public, max-age=3600' });
  if (request.method === 'HEAD') response.end();
  else {
    const stream = createReadStream(filename);
    stream.on('error', error => response.destroy(error));
    response.on('close', () => stream.destroy());
    stream.pipe(response);
  }
  return true;
}

const config = loadConfig();
const dataDir = join(SERVER_DIR, 'data');
const staticDir = join(dirname(SERVER_DIR.replace(/[\\/]$/, '')), 'web', 'dist');
const avatars = new AvatarCache(join(dataDir, 'avatars'), config.avatarAllowlist);
const catalog = new GiftCatalog(join(dataDir, 'gifts.json'));
const wss = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false });
const status = { type: 'status', connected: false, username: config.username, viewers: 0, offline: config.offline };
const sources = new Map(); // userId → avatar source URL (bounded, newest kept)
let closing = false;

function broadcast(message) {
  if (closing) return;
  const text = JSON.stringify(message);
  for (const socket of wss.clients) {
    if (socket.readyState !== WebSocket.OPEN) continue;
    if (socket.bufferedAmount > 1024 * 1024) { socket.terminate(); continue; }
    socket.send(text);
  }
}
function setStatus(update) { Object.assign(status, update); broadcast(status); }
// keeps the avatar source private to the server; the page only ever sees /avatar/<id>
function remember(user) {
  const list = (user.avatarSources || [user.avatarSource]).filter(u => u && avatars.valid(u));
  if (list.length) {
    const known = sources.get(user.userId);
    sources.delete(user.userId);
    // keep a version that already proved to work; otherwise remember every candidate, best first
    sources.set(user.userId, known?.proven ? known : { list, proven: false });
    if (sources.size > 5000) sources.delete(sources.keys().next().value);
  }
  return { userId: user.userId, nickname: user.nickname, avatarUrl: sources.has(user.userId) ? `/avatar/${encodeURIComponent(user.userId)}` : null };
}
const feed = new EventFeed({ emit: broadcast, remember, catalog: id => catalog.get(id) });

const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const allowedOrigins = new Set((config.allowedOrigins || []).map(String));
const originAllowed = origin => allowedOrigins.has(origin) || LOCAL_ORIGIN.test(origin);
// changes whenever the page is rebuilt; open pages (inside LIVE Studio) reload themselves when it differs
const buildId = () => { try { return String(statSync(join(staticDir, 'index.html')).mtimeMs); } catch { return ''; } };

const server = createServer(async (request, response) => {
  try {
    if (closing) throw fail(503, 'Shutting down');
    const origin = request.headers.origin;
    if (origin) {
      if (!originAllowed(origin)) throw fail(403, 'Origin not allowed');
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Vary', 'Origin');
      if (request.method === 'OPTIONS') {
        response.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, HEAD', 'Access-Control-Allow-Private-Network': 'true', 'Access-Control-Max-Age': '600' });
        response.end();
        return;
      }
      if (!['GET', 'HEAD'].includes(request.method) && !LOCAL_ORIGIN.test(origin)) throw fail(403, 'Cross-site writes are not allowed');
    }
    const url = new URL(request.url, 'http://localhost');
    let pathname;
    try { pathname = decodeURIComponent(url.pathname); } catch { throw fail(400, 'Invalid URL encoding'); }
    if (pathname.includes('\0') || pathname.includes('\\')) throw fail(400, 'Invalid path');
    if (['GET', 'HEAD'].includes(request.method) && pathname.startsWith('/avatar/')) {
      const userId = pathname.slice('/avatar/'.length);
      const entry = sources.get(userId);
      if (!entry) throw fail(404, 'Avatar unavailable');
      let result;
      for (const source of [...entry.list]) {
        try {
          result = await avatars.get(userId, source);
          entry.list = [source];
          entry.proven = true;
          break;
        } catch (error) {
          // a bigger version that TikTok refuses is dropped; the thumbnail is tried next
          if (entry.list.length > 1) entry.list = entry.list.filter(u => u !== source);
          else log('warn', 'avatar_unavailable', { userId, error: error.message });
        }
      }
      if (!result) throw fail(404, 'Avatar unavailable');
      response.writeHead(200, { 'Content-Type': result.contentType, 'Content-Length': result.bytes.length,
        'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=600' });
      response.end(request.method === 'HEAD' ? undefined : result.bytes);
    } else if (request.method === 'POST' && pathname === '/api/test-event') {
      // rehearsal only: inject a fake viewer event from this PC
      if (!isLocal(request.socket.remoteAddress)) throw fail(403, 'localhost only');
      let raw = '';
      for await (const chunk of request) { raw += chunk; if (raw.length > 4096) throw fail(413, 'Too large'); }
      let e;
      try { e = JSON.parse(raw); } catch { throw fail(400, 'Expected JSON'); }
      const name = String(e.nickname || 'Test').slice(0, 64);
      const user = { userId: `test_${name}`, nickname: name, avatarUrl: null };
      const type = ['join', 'chat', 'like', 'follow', 'share', 'gift'].includes(e.type) ? e.type : null;
      if (!type) throw fail(400, 'Invalid type');
      const coins = Math.min(Math.max(1, Math.floor(Number(e.coins) || 1)), 100000);
      broadcast({ type, user, test: true, ...(type === 'chat' ? { text: String(e.text || '1').slice(0, 200) } : {}),
        ...(type === 'like' ? { count: Math.min(Math.max(1, Number(e.count) || 1), 1000) } : {}),
        ...(type === 'gift' ? { coins, count: 1, unit: coins, giftName: String(e.giftName || 'Test gift').slice(0, 64) } : {}) });
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end('{"ok":true}');
    } else if (!pathname.startsWith('/api/') && pathname !== '/ws' && ['GET', 'HEAD'].includes(request.method) &&
        await serveStatic(request, response, pathname, staticDir)) {
      // streamed
    } else throw fail(404, 'Not found');
  } catch (error) {
    if (!error.statusCode) log('error', 'http_error', { error: error.message });
    if (!response.headersSent && !response.destroyed) {
      response.writeHead(error.statusCode || 500, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify({ error: error.statusCode ? error.message : 'Internal server error' }));
    } else if (!response.destroyed) response.destroy();
  }
});
server.requestTimeout = 15000;
server.headersTimeout = 10000;
server.on('clientError', (_error, socket) => socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'));
server.on('upgrade', (request, socket, head) => {
  if (closing || request.url?.split('?')[0] !== '/ws') { socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n'); return; }
  if (request.headers.origin && !originAllowed(request.headers.origin)) { socket.destroy(); return; }
  socket.on('error', () => {});
  wss.handleUpgrade(request, socket, head, ws => wss.emit('connection', ws, request));
});
wss.on('connection', socket => {
  socket.alive = true;
  socket.on('pong', () => { socket.alive = true; });
  socket.on('error', () => {});
  socket.send(JSON.stringify({ type: 'hello', status: { ...status }, bounty: config.bounty || {}, build: buildId() }));
});
const heartbeat = setInterval(() => {
  for (const socket of wss.clients) {
    if (!socket.alive) { socket.terminate(); continue; }
    socket.alive = false;
    socket.ping();
  }
}, 30000);

// ---- TikTok LIVE connection: reconnects forever, one connection at a time ----
const abort = new AbortController();
async function runLive() {
  const { TikTokLiveConnection, ControlEvent, WebcastEvent } = await import('tiktok-live-connector');
  let backoff = 2000;
  while (!abort.signal.aborted) {
    let active = true, connectedAt = 0, ended, connectTimer;
    const disconnected = new Promise(r => { ended = r; });
    const onAbort = () => ended('shutdown');
    abort.signal.addEventListener('abort', onAbort, { once: true });
    // extended gift info needs a paid signing plan and makes connect FAIL; prices come from the public catalogue instead
    const connection = new TikTokLiveConnection(config.username, { processInitialData: false, enableExtendedGiftInfo: false });
    const on = (event, handler) => connection.on(event, data => {
      if (!active) return;
      try { handler(data); } catch (error) { log('warn', 'event_skipped', { event, error: error.message }); }
    });
    on(ControlEvent.ERROR, data => log('warn', 'tiktok_error', { error: String(data?.exception?.message || data?.info || 'Connector error') }));
    on(ControlEvent.DISCONNECTED, () => ended('disconnected'));
    on(WebcastEvent.STREAM_END, () => ended('stream_end'));
    on(WebcastEvent.MEMBER, data => feed.member(data));
    on(WebcastEvent.CHAT, data => feed.chat(data));
    on(WebcastEvent.LIKE, data => feed.like(data));
    on(WebcastEvent.FOLLOW, data => feed.follow(data));
    on(WebcastEvent.SHARE, data => feed.share(data));
    on(WebcastEvent.GIFT, data => { const e = feed.gift(data); if (e) log('info', 'gift', { userId: e.user.userId, coins: e.coins, gift: e.giftName }); });
    on(WebcastEvent.ROOM_USER, data => setStatus({ viewers: Math.max(0, Number(data.viewerCount) || 0) }));
    try {
      log('info', 'tiktok_connecting', { username: config.username });
      const result = await Promise.race([
        connection.connect().then(() => 'connected'), disconnected,
        new Promise(r => { connectTimer = setTimeout(() => r('connect_timeout'), 45000); }),
      ]);
      clearTimeout(connectTimer);
      if (result === 'connected' && !abort.signal.aborted) {
        connectedAt = Date.now();
        setStatus({ connected: true });
        log('info', 'tiktok_connected', { username: config.username });
        await disconnected;
      }
    } catch (error) {
      log('warn', 'tiktok_connect_failed', { error: error.message });
    } finally {
      active = false;
      clearTimeout(connectTimer);
      abort.signal.removeEventListener('abort', onAbort);
      setStatus({ connected: false, viewers: 0 });
      await Promise.race([connection.disconnect().catch(() => {}), delay(2000)]);
    }
    if (abort.signal.aborted) break;
    if (connectedAt && Date.now() - connectedAt >= 30000) backoff = 2000;
    await delay(backoff, undefined, { signal: abort.signal }).catch(() => {});
    backoff = Math.min(30000, backoff * 2); // waiting for the creator to go LIVE: retry at most every 30 s
  }
}

async function shutdown(signal) {
  if (closing) return;
  log('info', 'shutdown', { signal });
  closing = true;
  abort.abort();
  clearInterval(heartbeat);
  catalog.stop();
  for (const socket of wss.clients) socket.terminate();
  server.close();
  server.closeAllConnections();
  await avatars.close();
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
// one bad event or socket must never take the show down
process.on('uncaughtException', error => log('error', 'uncaught', { error: error?.message }));
process.on('unhandledRejection', error => log('error', 'unhandled', { error: error?.message || String(error) }));

server.on('error', error => { log('error', 'listen_failed', { error: error.message }); process.exitCode = 1; });
server.listen(config.port, config.host || '127.0.0.1', () => {
  log('info', 'server_listening', { port: config.port, username: config.username, offline: config.offline });
  if (!config.offline) {
    void Promise.race([catalog.start(), delay(30000)]).then(() => runLive())
      .catch(error => log('error', 'live_failed', { error: error.message }));
  }
});
