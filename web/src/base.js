// Where the local game server lives. Served from this PC (localhost/127.0.0.1/vite) it is same-origin;
// served from the public game domain (https, required by TikTok LIVE Studio) the page talks to the server on this PC.
// same-origin when served by the local server itself (any alias of this PC on its port), or by vite on this PC
const local = ['localhost', '127.0.0.1', '[::1]', ''].includes(location.hostname) || location.port === '8787';
export const SERVER = local ? '' : 'http://127.0.0.1:8787';
export const WS_URL = local
  ? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`
  : 'ws://127.0.0.1:8787/ws';
// A demo build (VITE_DEMO=1, used for the GitHub Pages demo) never talks to a server: the crowd is simulated.
export const DEMO = import.meta.env.VITE_DEMO === '1';
export const absolute = (url) => (url && url.startsWith('/') ? SERVER + url : url);
