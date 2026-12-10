# Contributing to WANTED LIVE

Thanks for helping! Small, focused pull requests are the easiest to review.

## Setup

```bash
npm install
npm test
npm run build
node server/index.js --offline   # then open http://localhost:8787/?sim=20
```

For live reload while you work on the page, run `npm run dev` (Vite on port 5173) next to the server; Vite forwards `/ws`, `/api` and `/avatar` to it.

## Before you open a pull request

- `npm test` passes, and `npm run build` succeeds.
- If you changed game rules, add or update a test in `web/src/model.test.js`. If you changed how TikTok events are handled, add one in `server/test.js`.
- If you changed anything on screen, check it in simulation mode at 1080×1920 and add a screenshot to the pull request. Important UI sits between y≈190 and y≈1440, because TikTok draws its own buttons over the rest.
- All on-screen text is in English.
- Never commit real viewers' names or photos, your own `server/config.json`, or anything in `server/data/`.

## Reporting bugs

Open an issue with what you did, what you expected, what happened, and your Node.js version. For connection problems, include the server's log lines, and remove usernames first.
