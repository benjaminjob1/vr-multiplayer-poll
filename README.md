# VR Multiplayer Poll

Weekly Sunday VR poll hub for the VR Multiplayer WhatsApp group.

- Sunday VR starts 10:00 UK time
- One poll, both questions:
  - 🎮 What VR game? Multiple answers: Dungeons of Eternity (DoE) 🏰, Battlemarked (Demeo x D&D) ⚔️, Other (comment below) 💬
  - 🎯 Sunday VR - playing tomorrow? Single answer: Yes ✅, Maybe 🤷, No ❌

## Pages

- `index.html` — Vote only, plus results. Vote for both questions, change your vote, and see the vote recorded on this device. Links out to Games and the WhatsApp fallback.
- `games.html` — Game details + request a game, for everyone. Expandable game cards with blurbs and store links (Steam / Meta Quest / PlayStation), and a form to request a game for a future Sunday, with a copy-for-WhatsApp button.
- `fallback.html` — WhatsApp fallback, for everyone. Step-by-step copy run-through (one line at a time) plus the full Poll 1 and Poll 2 line lists with per-line Copy buttons, for posting native WhatsApp polls.
- `manage.html` — Management, for Ben. Edit each game's poll line, tag, blurb and store links, add/remove games, reset to defaults. Also shows the next Sunday date.

## Shared files

- `games.js` — shared data and helpers: default games (with store links), next-Sunday logic, poll questions, copy/toast, nav and game-card rendering.
- `styles.css` — shared dark theme.
- `manifest.webmanifest` — installable web app (name "Sunday VR Poll").
- `preview.jpg` — hero / link-preview image (2240×1120). `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`, `favicon-32.png` — app icons / favicon.

## How data works (important)

This is a static site with no backend. Games, votes and game requests are stored in the browser's localStorage on each person's own device (`vrpoll.games.v1`, `vrpoll.vote.v1`, `vrpoll.requests.v1`), so:

- Edits on the Manage page apply to the Vote, Games and Fallback pages **on the same device/browser**.
- A vote is kept on that device only — there is **no shared group tally** yet. The group tally happens in WhatsApp, and the Vote page has a "Copy my vote for WhatsApp" button to help with that.
- Game requests are device-only too — copy one into WhatsApp so the whole group sees it.
