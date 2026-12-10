# WANTED LIVE

[![CI](https://github.com/yehonatanshalit/wanted-live/actions/workflows/ci.yml/badge.svg)](https://github.com/yehonatanshalit/wanted-live/actions/workflows/ci.yml)

An interactive overlay game for TikTok LIVE. A printing press makes a **WANTED poster** for every viewer who takes part: their profile photo in sepia, a silly random crime, and a bounty that grows live as they like, follow and send gifts.

**[▶ Try the demo in your browser](https://yehonatanshalit.github.io/wanted-live/)** (a simulated crowd, nothing to install)

![WANTED LIVE in simulation mode](docs/screenshot.png)

## How it plays

| Viewer action | What happens |
|---|---|
| 💬 Chat (or join while the press is idle) | A free poster is printed |
| ❤️ Like | +$500 to their bounty |
| ➕ Follow | +$100K (once per viewer) |
| 🎁 Gift | +$1,000,000 per coin, a **gold** poster, and it skips the line |

- The last 5 posters hang on a wall under the press.
- A **MOST WANTED** board shows the top 3 bounties.
- When nobody is active, the press prints example posters so the stream never looks empty.
- Sound effects are synthesized in the browser with the Web Audio API (no audio files).

## Requirements

- Node.js 20 or newer
- A TikTok account that can go LIVE (for example with TikTok LIVE Studio)

## Quick start

```bash
npm install
npm test               # game model + server event handling
npm start              # builds the page and starts the server
```

Try it without TikTok, with a simulated crowd:

```bash
npm start -- --offline
# open http://localhost:8787/?sim=20
```

`?sim=N` simulates N viewers, `&every=MS` sets how often they act (default 1800 ms). `?volume=0.5` sets the sound volume from 0 to 1 (`?volume=0` is silent). With `?sim` or `?dev`, keys trigger events by hand: `c` chat, `j` join, `l` like, `f` follow, `g` / `h` / `d` gifts of 1 / 5 / 30 coins (hold Shift for a new viewer).

## Going LIVE

1. Copy `server/config.example.json` to `server/config.json` and set `username` to your TikTok handle (without `@`). Or pass `--user <handle>` instead.
2. Start it: `npm start`. It connects to your LIVE when it starts, and keeps retrying until you are live.
3. In TikTok LIVE Studio add a **Link** source with `http://coin.localtest.me:8787/` at **1080×1920**. (`localtest.me` is a public domain that points to `127.0.0.1`, so the page loads from your own PC.)

Only one server can run on a port, and only one TikTok connection per account should run at a time.

### Options

| Setting | `config.json` | Command line |
|---|---|---|
| TikTok handle | `username` | `--user <handle>` |
| Port (default 8787) | `port` | `--port <n>` |
| Game only, no TikTok | | `--offline` |
| Bounty per like / follow / share / gift coin | `bounty` (`likeBounty`, `followBounty`, `shareBounty`, `coinBounty`) | |
| Hosts allowed for profile photos | `avatarAllowlist` | |
| Other pages allowed to call the server | `allowedOrigins` | |

## How it works

- `server/` (Node): connects to TikTok LIVE through [tiktok-live-connector](https://github.com/zerodytrash/TikTok-Live-Connector), turns chat, likes, follows and gifts into small events, and sends them to the page over a WebSocket. Profile photos are downloaded only from allowlisted TikTok CDN hosts, checked to be real images, and cached in `server/data/` (git-ignored). The page never sees the original photo URLs.
- `web/` (Vite, no framework): `model.js` holds the game rules (queue, bounties, ranks) and is fully unit tested; `crimes.js` is the list of silly crimes (add your own); `poster.js` draws posters on a canvas; `main.js` runs the press animation and the UI.

## Notes

- This is an unofficial fan project. It is not affiliated with, endorsed by or connected to TikTok or ByteDance. tiktok-live-connector reads TikTok's public LIVE data in an unofficial way and may stop working when TikTok changes things.
- Fonts (Rye, Special Elite, Rubik) load from Google Fonts and are under the SIL Open Font License / Apache License 2.0.

## Contributing

Bug reports and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)

---

## בעברית

WANTED LIVE הוא משחק אינטראקטיבי ללייב בטיקטוק. מכבש דפוס מדפיס פוסטר WANTED לכל צופה שמשתתף: תמונת הפרופיל שלו בגווני ספיה, פשע מצחיק אקראי ופרס כספי שגדל בזמן אמת. כתיבה בצ'אט נותנת פוסטר בחינם, לייק מוסיף $500, מעקב מוסיף $100K, וכל מטבע במתנה מוסיף מיליון דולר ופוסטר זהב שעוקף את התור.

להרצה: `npm install`, ואז `npm start -- --user <הכינוי שלך>`. ב-TikTok LIVE Studio מוסיפים מקור מסוג Link עם הכתובת `http://coin.localtest.me:8787/` ברזולוציה 1080×1920. אפשר לנסות בדפדפן בלי להתקין כלום: https://yehonatanshalit.github.io/wanted-live/ . לניסיון מקומי בלי טיקטוק: `npm start -- --offline` ופותחים את `http://localhost:8787/?sim=20`.
