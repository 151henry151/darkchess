import http from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { Chess } from 'chess.js';
import {
  getMaskedBoardPayload,
  addPathSquaresForMove,
  addPathSquaresForKnightRoute,
  getFullBoardPayload,
  getCaptureTallies,
} from './dark.js';
import { resolveDarkMove, getDarkTargetSquares } from './darkMoves.js';
import { parseTimeControl, DEFAULT_TIME_CONTROL } from './timeControl.js';
import { chooseBotMove } from './darkBot.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Sentinel: bot is not a real socket */
const BOT_ID = '__bot__';
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true } });

app.use(express.static(join(__dirname, '../public')));

/** @type {Map<string, { username: string, socketId: string }>} */
const lobby = new Map();

/** @type {Map<string, { challengerId: string, timeControl: { initialMs: number; incrementMs: number; label: string }, fromUsername: string }>} */
const pendingChallenges = new Map();

/** @type {Map<string, { chess: Chess, white: string, black: string, gameId: string }>} */
const gamesBySocket = new Map();

/** @type {Map<string, object>} */
const games = new Map();

function broadcastLobby() {
  const users = [...lobby.values()].map((u) => ({
    socketId: u.socketId,
    username: u.username,
  }));
  io.emit('lobby', { users });
}

function leaveLobby(socketId) {
  lobby.delete(socketId);
  broadcastLobby();
}

function isGameOver(game) {
  return game.manualResult != null || game.chess.isGameOver();
}

function getResultString(game, chess) {
  if (game.manualReason === 'time') {
    return game.manualResult === '1-0' ? '1-0 (Black lost on time)' : '0-1 (White lost on time)';
  }
  if (game.manualReason === 'resign') {
    return game.manualResult === '1-0' ? '1-0 (Black resigned)' : '0-1 (White resigned)';
  }
  if (chess.isCheckmate()) {
    return chess.turn() === 'w' ? '0-1' : '1-0';
  }
  if (chess.isDraw()) {
    if (chess.isStalemate()) return '1/2-1/2 (stalemate)';
    if (chess.isThreefoldRepetition()) return '1/2-1/2 (threefold)';
    if (chess.isInsufficientMaterial()) return '1/2-1/2 (material)';
    return '1/2-1/2 (draw)';
  }
  return '*';
}

function buildReplayPayload(game) {
  if (!isGameOver(game) || !game.fenLog?.length) return null;
  const boards = game.fenLog.map((fen) => getFullBoardPayload(new Chess(fen)));
  return {
    boards,
    sans: game.sanLog,
    fens: game.fenLog,
  };
}

function gamePayloadForSocket(game, socketId) {
  const color = game.white === socketId ? 'w' : 'b';
  const explored = color === 'w' ? game.explored.w : game.explored.b;
  const pathVis = color === 'w' ? game.pathVis.w : game.pathVis.b;
  const chess = game.chess;
  const board = getMaskedBoardPayload(chess, color, explored, pathVis);
  const over = isGameOver(game);
  const tallies = getCaptureTallies(chess);
  const myCaptures = color === 'w' ? tallies.w : tallies.b;
  const oppCaptures = color === 'w' ? tallies.b : tallies.w;

  /** @type {Record<string, unknown>} */
  const payload = {
    gameId: game.gameId,
    color,
    board,
    turn: chess.turn(),
    inCheck: chess.inCheck(),
    isGameOver: over,
    isCheckmate: chess.isCheckmate(),
    isStalemate: chess.isStalemate(),
    isDraw: chess.isDraw(),
    result: over ? getResultString(game, chess) : null,
    fen: chess.fen(),
    captures: { mine: myCaptures, opponent: oppCaptures },
    timeControl: game.timeControl,
    whiteTimeMs: game.whiteTimeMs,
    blackTimeMs: game.blackTimeMs,
    clockLastAt: game.clockLastAt,
    replay: over ? buildReplayPayload(game) : null,
    vsBot: !!game.vsBot,
  };
  return payload;
}

/** @param {object} game @param {'w' | 'b'} moverColor */
function applyResolvedOutcome(game, moverColor, outcome) {
  if (outcome.kind === 'moved') {
    if (outcome.move.piece === 'n' && outcome.knightRoute != null) {
      addPathSquaresForKnightRoute(
        game.pathVis[outcome.move.color],
        outcome.move.from,
        outcome.move.to,
        outcome.knightRoute,
      );
    } else {
      addPathSquaresForMove(game.pathVis[outcome.move.color], outcome.move);
    }
    recordPly(game, outcome.move.san);
    if (game.timeControl) {
      if (moverColor === 'w') game.whiteTimeMs += game.timeControl.incrementMs;
      else game.blackTimeMs += game.timeControl.incrementMs;
    }
  } else if (outcome.kind === 'passed') {
    recordPly(game, '--');
    if (game.timeControl) {
      if (moverColor === 'w') game.whiteTimeMs += game.timeControl.incrementMs;
      else game.blackTimeMs += game.timeControl.incrementMs;
    }
  }
}

function emitCheckFlashToHuman(game, squares) {
  if (!game.vsBot) return;
  const sock = io.sockets.sockets.get(game.humanSocket);
  if (sock) sock.emit('check-flash', { squares });
}

function emitGameState(game) {
  if (game.vsBot) {
    const sock = io.sockets.sockets.get(game.humanSocket);
    if (sock) sock.emit('game-state', gamePayloadForSocket(game, game.humanSocket));
  } else {
    const w = io.sockets.sockets.get(game.white);
    const b = io.sockets.sockets.get(game.black);
    if (w) w.emit('game-state', gamePayloadForSocket(game, game.white));
    if (b) b.emit('game-state', gamePayloadForSocket(game, game.black));
  }
  if (game.vsBot && !isGameOver(game) && game.chess.turn() === game.botColor) {
    setImmediate(() => runBotMove(game));
  }
}

function runBotMove(game) {
  if (!game.vsBot || isGameOver(game)) return;
  const chess = game.chess;
  if (chess.turn() !== game.botColor) return;

  const botColor = game.botColor;
  const explored = game.explored[botColor];
  const prevW = game.whiteTimeMs;
  const prevB = game.blackTimeMs;
  const prevAt = game.clockLastAt;
  const now = Date.now();

  if (game.timeControl) {
    const elapsed = Math.max(0, now - game.clockLastAt);
    if (botColor === 'w') game.whiteTimeMs -= elapsed;
    else game.blackTimeMs -= elapsed;
    game.clockLastAt = now;
    if (game.whiteTimeMs <= 0) {
      game.manualResult = '0-1';
      game.manualReason = 'time';
      recordPly(game, '(time)');
      emitGameState(game);
      return;
    }
    if (game.blackTimeMs <= 0) {
      game.manualResult = '1-0';
      game.manualReason = 'time';
      recordPly(game, '(time)');
      emitGameState(game);
      return;
    }
  }

  const choice = chooseBotMove(game);
  if (!choice) {
    emitGameState(game);
    return;
  }

  const outcome = resolveDarkMove(game.chess, choice.from, choice.to, choice.promotion, explored, {
    knightRoute: choice.knightRoute,
  });

  if (outcome.kind === 'error') {
    if (game.timeControl) {
      game.whiteTimeMs = prevW;
      game.blackTimeMs = prevB;
      game.clockLastAt = prevAt;
    }
    emitGameState(game);
    return;
  }

  if (outcome.kind === 'check_flash') {
    if (game.timeControl) {
      game.whiteTimeMs = prevW;
      game.blackTimeMs = prevB;
      game.clockLastAt = prevAt;
    }
    emitGameState(game);
    emitCheckFlashToHuman(game, outcome.squares);
    return;
  }

  applyResolvedOutcome(game, botColor, outcome);
  emitGameState(game);
}

function recordPly(game, sanLabel) {
  game.sanLog.push(sanLabel);
  game.fenLog.push(game.chess.fen());
}

function clearPendingForChallenger(challengerId) {
  for (const [targetId, data] of pendingChallenges.entries()) {
    if (data.challengerId === challengerId) pendingChallenges.delete(targetId);
  }
}

io.on('connection', (socket) => {
  socket.on('join-lobby', ({ username }) => {
    const name = typeof username === 'string' ? username.trim().slice(0, 32) : '';
    if (!name) {
      socket.emit('error-msg', { message: 'Choose a username.' });
      return;
    }
    lobby.set(socket.id, { username: name, socketId: socket.id });
    socket.data.username = name;
    socket.emit('joined', { username: name });
    broadcastLobby();
  });

  socket.on('challenge', ({ targetSocketId, timeControl: tcRaw }) => {
    const me = lobby.get(socket.id);
    const target = lobby.get(targetSocketId);
    if (!me || !target || targetSocketId === socket.id) {
      socket.emit('error-msg', { message: 'Cannot challenge that player.' });
      return;
    }
    const tc = parseTimeControl(tcRaw) ?? DEFAULT_TIME_CONTROL;
    pendingChallenges.set(targetSocketId, {
      challengerId: socket.id,
      timeControl: tc,
      fromUsername: me.username,
    });
    io.to(targetSocketId).emit('challenge-incoming', {
      fromSocketId: socket.id,
      fromUsername: me.username,
      timeControl: tc.label,
    });
  });

  socket.on('accept-challenge', ({ fromSocketId }) => {
    const me = lobby.get(socket.id);
    const pending = pendingChallenges.get(socket.id);
    if (!me || !pending || pending.challengerId !== fromSocketId) {
      socket.emit('error-msg', { message: 'Invalid challenge.' });
      return;
    }
    pendingChallenges.delete(socket.id);

    const white = Math.random() < 0.5 ? fromSocketId : socket.id;
    const black = white === fromSocketId ? socket.id : fromSocketId;
    const gameId = `g_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const chess = new Chess();
    const tc = pending.timeControl;
    const now = Date.now();
    const game = {
      chess,
      white,
      black,
      gameId,
      explored: { w: new Set(), b: new Set() },
      pathVis: { w: new Set(), b: new Set() },
      timeControl: tc,
      whiteTimeMs: tc.initialMs,
      blackTimeMs: tc.initialMs,
      clockLastAt: now,
      fenLog: [chess.fen()],
      sanLog: [],
      manualResult: null,
      manualReason: null,
    };

    leaveLobby(socket.id);
    leaveLobby(fromSocketId);
    clearPendingForChallenger(fromSocketId);

    games.set(gameId, game);
    gamesBySocket.set(white, game);
    gamesBySocket.set(black, game);

    io.to(white).emit('game-start', { gameId, color: 'w', timeControl: tc.label });
    io.to(black).emit('game-start', { gameId, color: 'b', timeControl: tc.label });
    emitGameState(game);
  });

  socket.on('return-lobby', () => {
    const game = gamesBySocket.get(socket.id);
    if (!game) {
      socket.emit('error-msg', { message: 'No game to leave.' });
      return;
    }
    if (!isGameOver(game)) {
      socket.emit('error-msg', { message: 'You can return to the lobby after the game ends.' });
      return;
    }
    const { white, black, gameId } = game;
    if (game.vsBot) {
      gamesBySocket.delete(game.humanSocket);
    } else {
      gamesBySocket.delete(white);
      gamesBySocket.delete(black);
    }
    games.delete(gameId);
    if (game.vsBot) {
      io.to(game.humanSocket).emit('returned-to-lobby');
    } else {
      io.to(white).emit('returned-to-lobby');
      io.to(black).emit('returned-to-lobby');
    }
  });

  socket.on('decline-challenge', ({ fromSocketId }) => {
    pendingChallenges.delete(socket.id);
    io.to(fromSocketId).emit('challenge-declined', {});
  });

  socket.on('request-legal-moves', ({ from }) => {
    const replyFrom = typeof from === 'string' ? from : null;
    const game = gamesBySocket.get(socket.id);
    if (!replyFrom || replyFrom.length !== 2) {
      socket.emit('legal-moves', { from: replyFrom, squares: [] });
      return;
    }
    if (!game || isGameOver(game)) {
      socket.emit('legal-moves', { from: replyFrom, squares: [] });
      return;
    }
    const myColor = game.white === socket.id ? 'w' : 'b';
    if (game.chess.turn() !== myColor) {
      socket.emit('legal-moves', { from: replyFrom, squares: [] });
      return;
    }
    const explored = myColor === 'w' ? game.explored.w : game.explored.b;
    const pathVis = myColor === 'w' ? game.pathVis.w : game.pathVis.b;
    const squares = getDarkTargetSquares(game.chess, replyFrom, {
      viewerColor: myColor,
      explored,
      pathVis,
    });
    socket.emit('legal-moves', { from: replyFrom, squares });
  });

  socket.on('move', ({ from, to, promotion, knightRoute }) => {
    const game = gamesBySocket.get(socket.id);
    if (!game) {
      socket.emit('error-msg', { message: 'No active game.' });
      return;
    }

    if (isGameOver(game)) {
      socket.emit('error-msg', { message: 'Game is over.' });
      return;
    }

    const myColor = game.white === socket.id ? 'w' : 'b';
    if (game.chess.turn() !== myColor) {
      socket.emit('error-msg', { message: 'Not your turn.' });
      return;
    }

    const explored = myColor === 'w' ? game.explored.w : game.explored.b;
    const prevW = game.whiteTimeMs;
    const prevB = game.blackTimeMs;
    const prevAt = game.clockLastAt;
    const now = Date.now();

    if (game.timeControl) {
      const elapsed = Math.max(0, now - game.clockLastAt);
      if (myColor === 'w') game.whiteTimeMs -= elapsed;
      else game.blackTimeMs -= elapsed;
      game.clockLastAt = now;
      if (game.whiteTimeMs <= 0) {
        game.manualResult = '0-1';
        game.manualReason = 'time';
        recordPly(game, '(time)');
        emitGameState(game);
        return;
      }
      if (game.blackTimeMs <= 0) {
        game.manualResult = '1-0';
        game.manualReason = 'time';
        recordPly(game, '(time)');
        emitGameState(game);
        return;
      }
    }

    const kr = knightRoute === 0 || knightRoute === 1 ? knightRoute : undefined;
    const outcome = resolveDarkMove(game.chess, from, to, promotion, explored, { knightRoute: kr });

    if (outcome.kind === 'error') {
      if (game.timeControl) {
        game.whiteTimeMs = prevW;
        game.blackTimeMs = prevB;
        game.clockLastAt = prevAt;
      }
      socket.emit('error-msg', { message: outcome.message });
      return;
    }

    if (outcome.kind === 'check_flash') {
      if (game.timeControl) {
        game.whiteTimeMs = prevW;
        game.blackTimeMs = prevB;
        game.clockLastAt = prevAt;
      }
      emitGameState(game);
      socket.emit('check-flash', { squares: outcome.squares });
      return;
    }

    applyResolvedOutcome(game, myColor, outcome);
    emitGameState(game);
  });

  socket.on('resign', () => {
    const game = gamesBySocket.get(socket.id);
    if (!game) {
      socket.emit('error-msg', { message: 'No active game.' });
      return;
    }
    if (isGameOver(game)) {
      socket.emit('error-msg', { message: 'Game is over.' });
      return;
    }
    const myColor = game.white === socket.id ? 'w' : 'b';
    game.manualResult = myColor === 'w' ? '0-1' : '1-0';
    game.manualReason = 'resign';
    recordPly(game, '(resign)');
    emitGameState(game);
  });

  socket.on('play-bot', ({ timeControl: tcRaw, color }) => {
    const me = lobby.get(socket.id);
    if (!me) {
      socket.emit('error-msg', { message: 'Join the lobby first.' });
      return;
    }
    if (gamesBySocket.has(socket.id)) {
      socket.emit('error-msg', { message: 'You are already in a game.' });
      return;
    }

    const tc = parseTimeControl(tcRaw) ?? DEFAULT_TIME_CONTROL;
    let humanIsWhite;
    if (color === 'white') humanIsWhite = true;
    else if (color === 'black') humanIsWhite = false;
    else humanIsWhite = Math.random() < 0.5;

    const white = humanIsWhite ? socket.id : BOT_ID;
    const black = humanIsWhite ? BOT_ID : socket.id;
    const gameId = `g_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const chess = new Chess();
    const now = Date.now();
    const game = {
      chess,
      white,
      black,
      gameId,
      explored: { w: new Set(), b: new Set() },
      pathVis: { w: new Set(), b: new Set() },
      timeControl: tc,
      whiteTimeMs: tc.initialMs,
      blackTimeMs: tc.initialMs,
      clockLastAt: now,
      fenLog: [chess.fen()],
      sanLog: [],
      manualResult: null,
      manualReason: null,
      vsBot: true,
      humanSocket: socket.id,
      botColor: humanIsWhite ? 'b' : 'w',
    };

    leaveLobby(socket.id);
    games.set(gameId, game);
    gamesBySocket.set(socket.id, game);

    socket.emit('game-start', {
      gameId,
      color: humanIsWhite ? 'w' : 'b',
      timeControl: tc.label,
      vsBot: true,
    });
    emitGameState(game);
  });

  socket.on('disconnect', () => {
    leaveLobby(socket.id);
    pendingChallenges.delete(socket.id);
    clearPendingForChallenger(socket.id);
    const game = gamesBySocket.get(socket.id);
    if (game) {
      if (game.vsBot) {
        gamesBySocket.delete(game.humanSocket);
        games.delete(game.gameId);
      } else {
        const opp = game.white === socket.id ? game.black : game.white;
        gamesBySocket.delete(game.white);
        gamesBySocket.delete(game.black);
        games.delete(game.gameId);
        io.to(opp).emit('opponent-left', {});
      }
    }
  });
});

const PORT = Number(process.env.PORT) || 3333;
server.listen(PORT, process.env.HOST || '127.0.0.1', () => {
  console.log(`Dark chess listening on http://localhost:${PORT}`);
});
