# Dark Chess

A **multiplayer web chess** game where each player’s view of the board is **partially hidden**: you always see your own pieces, but you only discover the rest of the board along **paths that pieces have actually traveled**. Standard chess rules apply; the server is authoritative for legality and game state.

## Credits

**Charlie Bishop** conceived **Dark Chess**—the original inspiration and the rules as played here. This repository’s author collaborated with Charlie to refine the design, wrote the prompts used to implement the software, and stayed in consultation with him throughout development.

## Features

- **Fog-of-war board** — You always see your pieces and squares your own moves have crossed. Opponent moves do not reveal the board for you. Enemy pieces appear only on squares you can see (including the square when they capture your piece).
- **Lobby** — Choose a short username and see who else is online.
- **Vs computer** — Play a bot that uses the same fog-of-war visibility rules as a human (heuristic one-ply move choice; legality uses the full position on the server).
- **Challenges** — Invite any other lobby member to a game; the other player accepts or declines.
- **Random colors** — White and black are assigned at random when a match starts.
- **Time controls** — When you challenge someone, pick a standard `minutes+increment` control (e.g. `10+0`, `3+2`). Clocks run on the server: your remaining time ticks while it is your turn; each completed move adds the increment to your clock; running out of time loses the game.
- **Captured pieces** — During play, see how many pieces each side has taken from the opponent (material counts by type).
- **Post-game review** — When the game ends, the fog lifts: use the replay controls to step through the full position history and see what happened off the visible paths.
- **Full chess rules** — Check, checkmate, stalemate, castling, en passant, promotion, and draws (including insufficient material and threefold repetition where applicable), validated with [chess.js](https://github.com/jhlywa/chess.js).
- **Post-game** — After the game ends, use **Return to lobby** to play again. If your opponent disconnects, you are notified and returned to the lobby.
- **Resign** — End the game and concede during play.

## How visibility works

The server keeps the **true** position and, per player, a **persistent set of path squares** for moves they have played (wasted turns use `chess.load()` or null moves; path memory does not depend on `chess.history()` alone). For each player it sends a **masked** view:

1. **Your pieces** — Every square occupied by your own army is always visible (and you always see those pieces).
2. **Your traveled squares** — Only squares that lie on **your** moves’ paths (cumulative) become visible. Your opponent’s moves do **not** light the board for you. Path rules per move:
   - Pawns — each step (including the middle square of a two-step advance).
   - Knights — you choose which of the two valid L-shaped routes the knight uses; **every square on that L** (including jumped intermediates) becomes visible.
   - Sliding pieces — every square along the ray from start to end, inclusive.
   - Kings — start and end; **castling** includes the full king and rook paths.
   - **En passant** — the captured pawn’s square is on your path when you take en passant.
3. **Captures against you** — If the opponent captures your piece, the capture square is revealed so you can see what’s there afterward.
4. **What you see on a visible square** — If the square is empty, you see an empty square; if any piece is there, you see that piece (including an enemy only when that square is visible to you).

5. **Probes (wasted turns)** — If you try to push a pawn into a blocked square, or make a diagonal “capture” onto an empty square (that isn’t en passant), you **lose the turn** without moving, but that **destination square stays explored** for you for the rest of the game.

6. **Sliders** — If you aim a rook, bishop, or queen at a distant square and an enemy piece blocks the path, your move **captures that first piece** and stops there.

7. **Illegal move into check** — Destinations that would leave your king in check still **appear as normal highlights** (you cannot infer a hidden pin from missing dots). If you **attempt** such a move, it fails **without passing the turn** or changing the clocks, **fog does not clear**, and enemy squares that would attack your king in that hypothetical position **flash red** a few times (same legality test as chess engines).

Every square has a light **cell border** so the mesh stays visible in fog. After you select one of your pieces, the server sends **dark-chess targets** (legal moves, pseudo-legal “into check” squares, probes, and full rays for sliders); destinations are **highlighted**. The server still validates every attempt.

## Requirements

- **Node.js** 18 or newer (the project uses ESM via `"type": "module"` in `package.json`).

## Install

```bash
git clone https://github.com/151henry151/darkchess.git
cd darkchess
npm install
```

## Run locally

```bash
npm start
```

Open **http://localhost:3333** in the browser. The default HTTP port is **3333** unless you set `PORT`:

```bash
PORT=8080 npm start
```

### Try it with two players

Open two browser windows (or a normal window and a private window), enter different usernames, and challenge from one side and accept from the other. Both clients must use the **same server URL** so they share one lobby.

## Scripts

| Command       | Purpose |
|---------------|---------|
| `npm start`   | Start the Express + Socket.IO server (`server/index.js`). |
| `npm test`    | Lightweight smoke check that server modules load. |

## Architecture

| Piece | Role |
|-------|------|
| **Express** | Serves static files from `public/` (HTML, CSS, client JS). |
| **Socket.IO** | Real-time lobby updates, challenges, game rooms, and moves. |
| **chess.js** | Single source of truth for the position; all moves go through the server. |
| **`server/dark.js`** | Builds per-player masked boards from the full position and move history. |

### Repository layout

```
darkchess/
├── server/
│   ├── index.js    # HTTP server, Socket.IO handlers, lobby and games
│   └── dark.js     # Visibility paths and masked square payload
├── public/
│   ├── index.html
│   ├── app.js      # Client UI and Socket.IO client
│   └── style.css
├── package.json
├── CHANGELOG.md
└── prompt.md       # Original design notes
```

## Configuration

| Variable | Meaning |
|----------|---------|
| `PORT`   | HTTP listen port (default `3333`). |

## Deploying

This is a **state-in-memory** app: lobbies and games live in the Node process. For production:

- Run **one** Node process (or use sticky sessions if you scale horizontally so each game stays on one instance).
- Set `PORT` to the value your host expects.
- Prefer **HTTPS** in production; configure your host or reverse proxy accordingly. Socket.IO will use the same host as the page if the client is served from the app.

### Reverse proxy at a subpath (e.g. `https://hromp.com/darkchess/`)

From **v1.3.1**, static assets use **relative** URLs and the Socket.IO client uses **`path: '/darkchess/socket.io'`** when the page is under **`/darkchess`**. Proxy **`/darkchess/`** to the Node server (same **`PORT`**); Nginx should forward **`/darkchess/socket.io/`** to the app’s **`/socket.io/`** (see **`my-webserver-setup`**: `nginx/conf.d/00-hromp.com.conf`, unit file **`scripts/darkchess.service`**).

## License

This program is free software: you can redistribute it and/or modify it under the terms of the **GNU General Public License** as published by the Free Software Foundation, either **version 3** of the License, or (at your option) any later version. See the [`LICENSE`](LICENSE) file for the full text.

Third-party libraries (e.g. [chess.js](https://github.com/jhlywa/chess.js), [Express](https://expressjs.com/), [Socket.IO](https://socket.io/)) remain under their respective licenses.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).


## Production maintenance — 2026-10-22

Production is enabled as darkchess.service at https://hromp.com/darkchess/, using Node 24.22.1 and 127.0.0.1:17334 behind nginx. Use the patched runtime for npm ci and npm test. The /dark-chess/ landing page links to the lobby. Existing game state is preserved.

## Release 1.7.3

This release records the source and dependency lockfile already deployed on hromp.com. The server binds to `127.0.0.1` by default; set `HOST` only when an explicit alternative bind address is needed. Run `npm ci` and `npm test` before deployment.

Validation on 2026-12-12: the existing test suite passes. `npm ci` reports three high-severity dependency advisories in this deployed lockfile; this snapshot preserves the deployed versions rather than introducing a dependency upgrade.
