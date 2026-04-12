# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.7.2] - 2026-04-12

### Changed

- Shorten the **Sliders** visibility rule in `README.md` — remove the inaccurate sentence about friendly blockers

## [1.7.1] - 2026-04-11

### Changed

- Relicense the project under **GNU General Public License v3.0**; add full license text in `LICENSE` and set `package.json` `"license"` to `GPL-3.0`

## [1.7.0] - 2026-04-11

### Added

- **Knight L-path choice** — After choosing a knight destination, the two possible L-shaped routes flash (yellow then green), then stay outlined; pick a route by clicking a square unique to one color or using **Yellow path** / **Green path**; `move` accepts `knightRoute` `0` or `1`
- **`public/knightRoutes.js`** — Shared geometry for the two knight traces; server fog uses the chosen route via `addPathSquaresForKnightRoute`

## [1.6.0] - 2026-04-11

### Added

- **Resign** — `resign` socket event and in-game button; set `manualResult` / `manualReason` and append `(resign)` to the game log

### Changed

- **Self-check attempt** — Do not pass the turn or consume clock increment when a pseudo-legal move would leave your king in check; flash attacker squares and leave the position unchanged so you can try another move

## [1.5.1] - 2026-04-11

### Changed

- Extend slider move highlights through **fog** (squares not visible to the viewer): stop rays only at visible pieces or the board edge; `resolveDarkMove` still resolves captures on the true position

## [1.5.0] - 2026-04-11

### Added

- **Play vs computer** — Lobby action `play-bot` with selected time control and optional color (random / white / black); server runs a partial-information bot (`server/darkBot.js`) that evaluates only visible enemy material while resolving moves on the true position
- Emit game state only to the human socket in bot games; trigger bot plies after `game-state` when it is the bot’s turn

## [1.4.0] - 2026-04-11

### Added

- Lobby time control selector (e.g. `10+0`, `3+2`); server parses `M+I` minutes plus increment seconds and runs Fischer-style clocks (deduct elapsed on each ply, add increment to the player who completed the ply; flag on zero)
- Show each side’s captured material (tallies from game history, skipping null moves)
- After the game, send full-board replay data (`fenLog` positions); client shows a “Fog cleared” review strip with slider and step buttons to walk through the whole game
- Add `server/timeControl.js` and `server/timeControl.test.mjs`

### Changed

- Use **relative** asset URLs in `index.html` so the app can be served behind a reverse proxy at a subpath (e.g. **`/darkchess/`**)
- When the page URL path starts with **`/darkchess`**, set Socket.IO client **`path`** to **`/darkchess/socket.io`** (`app.js`)

## [1.3.1] - 2026-04-11

### Fixed

- Keep fog paths visible across wasted turns: store each player’s move-path squares in `pathVis` because `chess.load()` (used when passing in check) clears `chess.history()` and previously erased all path-based visibility
- Use `chess.move('--')` for null moves when not in check so move history stays intact for capture-victim tracking

### Added

- Add `server/game.test.mjs` for path visibility, pawn blocked probe, slider bump capture, and multi-ply scenarios

## [1.3.0] - 2026-04-11

### Changed

- Include pseudo-legal squares that are illegal only due to self-check in dark-chess move highlights so hidden pins are not revealed by the UI
- On attempting such a move, pass the turn with no piece movement, no fog reveal, and red flash on attacking squares; emit updated game state after check-flash

## [1.2.2] - 2026-04-11

### Changed

- Use nearly-black fog squares with a subtle light/dark checkerboard instead of solid black

## [1.2.1] - 2026-04-11

### Changed

- Render fog-of-war squares as solid black with white cell outlines instead of a two-tone fog checkerboard

## [1.2.0] - 2026-04-11

### Changed

- Detect illegal moves into check using pseudo-legal generation and king attack tests (chess.js); flash all squares of enemy pieces that attack the king instead of a single geometric “pinner” guess

## [1.1.0] - 2026-04-11

### Added

- Add dark-chess move resolution: wasted turns that explore a square, rook/bishop/queen long-range capture on first hit, and pin hint flash for illegal moves into check
- Track per-player explored squares from probes and merge into fog visibility
- Emit `check-flash` to the client when a pin hint applies

### Changed

- Extend `request-legal-moves` targets for pawn probes and full slider rays

## [1.0.9] - 2026-04-11

### Fixed

- Restore `chess.board()` in `getMaskedBoardPayload` after visibility refactor

## [1.0.8] - 2026-04-11

### Changed

- Compute fog visibility from each viewer’s own move paths only; stop lighting squares from the opponent’s moves
- Reveal the capture square when the opponent captures one of your pieces

## [1.0.7] - 2026-04-11

### Fixed

- Rename fog square class from `hidden` to `fog` so it is not affected by the global `.hidden { display: none }` rule used for lobby UI

## [1.0.6] - 2026-04-11

### Fixed

- Stop blocking moves while `legal-moves` is still loading; only reject destinations when that list is present and non-empty
- Echo requested square in all `legal-moves` replies so the client can match highlights
- Load Socket.IO via `globalThis.io` and surface a clear error if the client script is missing
- Draw square borders with `border` for a visible grid; add cache-busting query on `style.css` and `app.js`

## [1.0.5] - 2026-04-11

### Added

- Add `request-legal-moves` / `legal-moves` Socket.IO flow so the server returns chess.js legal destinations for a selected square

### Changed

- Highlight all legal destination squares (visible, fog, and captures) after selecting a piece
- Style fog cells with `:not(.hidden)` board colors so mesh and borders stay visible; add per-cell inset borders on the whole board

## [1.0.4] - 2026-04-11

### Changed

- Style fog squares with a light grid and alternating tint so the board mesh stays visible
- Allow selecting a destination on fog squares when a piece is selected; send moves to the server for validation

## [1.0.3] - 2026-04-11

### Changed

- Render the board as eight rank rows in a column so your pieces stay on the bottom (closest to you) for both colors

## [1.0.2] - 2026-04-11

### Changed

- Change default HTTP listen port from 3000 to 3333

## [1.0.1] - 2026-04-11

### Added

- Add detailed README with setup, architecture, visibility rules, and deployment notes

## [1.0.0] - 2026-04-11

### Added

- Add multiplayer dark chess web app with fog-of-war visibility per player
- Add lobby with usernames and challenge flow between online players
- Add Node server using Express, Socket.IO, and chess.js for authoritative rules
- Add “Return to lobby” after a finished game
