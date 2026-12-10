import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const SERVER_DIR = fileURLToPath(new URL('.', import.meta.url));

export function loadConfig(args = process.argv.slice(2)) {
  // config.json is your own (git-ignored) copy of config.example.json
  const own = join(SERVER_DIR, 'config.json');
  const config = JSON.parse(readFileSync(existsSync(own) ? own : join(SERVER_DIR, 'config.example.json'), 'utf8'));
  config.offline = false; // --offline: serve the game only, never connect to TikTok
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--offline') config.offline = true;
    else if (args[i] === '--user' && args[i + 1] && !args[i + 1].startsWith('--')) config.username = args[++i];
    else if (args[i] === '--port' && Number(args[i + 1])) config.port = Number(args[++i]);
    else throw new Error(`Unknown or incomplete argument: ${args[i]}`);
  }
  config.username = String(config.username || '').trim().replace(/^@/, '');
  if (!config.offline && !/^[\w.]{1,64}$/.test(config.username)) throw new Error('Set --user <handle>, or copy server/config.example.json to server/config.json and set username, or use --offline');
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) throw new Error('Invalid port');
  if (!Array.isArray(config.avatarAllowlist) || config.avatarAllowlist.some(x => typeof x !== 'string')) throw new Error('Invalid avatarAllowlist');
  if (config.bounty !== undefined && (typeof config.bounty !== 'object' || config.bounty === null ||
      Object.values(config.bounty).some(v => typeof v !== 'number' || !Number.isFinite(v) || v <= 0))) throw new Error('Invalid bounty: use positive numbers');
  return config;
}

export function log(level, event, fields = {}) {
  console.log(JSON.stringify({ ts: new Date().toISOString(), level, event, ...fields }));
}
