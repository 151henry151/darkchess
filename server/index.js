import http from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { Chess } from 'chess.js';
import { getMaskedBoardPayload } from './dark.js';
import { resolveDarkMove, getDarkTargetSquares } from './darkMoves.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true } });

app.use(express.static(join(__dirname, '../public')));

/** @type {Map<string, { username: string, socketId: string }>} */
const lobby = new Map();

/** @type {Map<string, { chess: Chess, white: string, black: string, gameId: string }>} */
const gamesBySocket = new Map();

/** @type {Map<string, { chess: Chess, white: string, black: string }>} */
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

function gamePayloadForSocket(game, socketId) {
  const color = game.white === socketId ? 'w' : 'b';
  const explored = color === 'w' ? game.explored.w : game.explored.b;
  const board = getMaskedBoardPayload(game.chess, color, explored);
  const chess = game.chess;
  return {
    gameId: game.gameId,
    color,
    board,
    turn: chess.turn(),
    inCheck: chess.inCheck(),
    isGameOver: chess.isGameOver(),
    isCheckmate: chess.isCheckmate(),
    isStalemate: chess.isStalemate(),
    isDraw: chess.isDraw(),
    result: chess.isGameOver() ? getResultString(chess) : null,
    fen: chess.fen(),
  };
}

function getResultString(chess) {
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

function emitGameState(game) {
  const w = io.sockets.sockets.get(game.white);
  const b = io.sockets.sockets.get(game.black);
  if (w) w.emit('game-state', gamePayloadForSocket(game, game.white));
  if (b) b.emit('game-state', gamePayloadForSocket(game, game.black));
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

  socket.on('challenge', ({ targetSocketId }) => {
    const me = lobby.get(socket.id);
    const target = lobby.get(targetSocketId);
    if (!me || !target || targetSocketId === socket.id) {
      socket.emit('error-msg', { message: 'Cannot challenge that player.' });
      return;
    }
    io.to(targetSocketId).emit('challenge-incoming', {
      fromSocketId: socket.id,
      fromUsername: me.username,
    });
  });

  socket.on('accept-challenge', ({ fromSocketId }) => {
    const me = lobby.get(socket.id);
    const challenger = lobby.get(fromSocketId);
    if (!me || !challenger || fromSocketId === socket.id) {
      socket.emit('error-msg', { message: 'Invalid challenge.' });
      return;
    }

    const white = Math.random() < 0.5 ? fromSocketId : socket.id;
    const black = white === fromSocketId ? socket.id : fromSocketId;
    const gameId = `g_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const chess = new Chess();
    const game = {
      chess,
      white,
      black,
      gameId,
      explored: { w: new Set(), b: new Set() },
    };

    leaveLobby(socket.id);
    leaveLobby(fromSocketId);

    games.set(gameId, game);
    gamesBySocket.set(white, game);
    gamesBySocket.set(black, game);

    io.to(white).emit('game-start', { gameId, color: 'w' });
    io.to(black).emit('game-start', { gameId, color: 'b' });
    emitGameState(game);
  });

  socket.on('return-lobby', () => {
    const game = gamesBySocket.get(socket.id);
    if (!game) {
      socket.emit('error-msg', { message: 'No game to leave.' });
      return;
    }
    if (!game.chess.isGameOver()) {
      socket.emit('error-msg', { message: 'You can return to the lobby after the game ends.' });
      return;
    }
    const { white, black, gameId } = game;
    gamesBySocket.delete(white);
    gamesBySocket.delete(black);
    games.delete(gameId);
    io.to(white).emit('returned-to-lobby');
    io.to(black).emit('returned-to-lobby');
  });

  socket.on('decline-challenge', ({ fromSocketId }) => {
    io.to(fromSocketId).emit('challenge-declined', {});
  });

  socket.on('request-legal-moves', ({ from }) => {
    const replyFrom = typeof from === 'string' ? from : null;
    const game = gamesBySocket.get(socket.id);
    if (!replyFrom || replyFrom.length !== 2) {
      socket.emit('legal-moves', { from: replyFrom, squares: [] });
      return;
    }
    if (!game || game.chess.isGameOver()) {
      socket.emit('legal-moves', { from: replyFrom, squares: [] });
      return;
    }
    const myColor = game.white === socket.id ? 'w' : 'b';
    if (game.chess.turn() !== myColor) {
      socket.emit('legal-moves', { from: replyFrom, squares: [] });
      return;
    }
    const squares = getDarkTargetSquares(game.chess, replyFrom);
    socket.emit('legal-moves', { from: replyFrom, squares });
  });

  socket.on('move', ({ from, to, promotion }) => {
    const game = gamesBySocket.get(socket.id);
    if (!game) {
      socket.emit('error-msg', { message: 'No active game.' });
      return;
    }

    const myColor = game.white === socket.id ? 'w' : 'b';
    if (game.chess.turn() !== myColor) {
      socket.emit('error-msg', { message: 'Not your turn.' });
      return;
    }

    const explored = myColor === 'w' ? game.explored.w : game.explored.b;
    const outcome = resolveDarkMove(game.chess, from, to, promotion, explored);

    if (outcome.kind === 'error') {
      socket.emit('error-msg', { message: outcome.message });
      return;
    }

    if (outcome.kind === 'check_flash') {
      emitGameState(game);
      socket.emit('check-flash', { squares: outcome.squares });
      return;
    }

    emitGameState(game);
  });

  socket.on('disconnect', () => {
    leaveLobby(socket.id);
    const game = gamesBySocket.get(socket.id);
    if (game) {
      const opp = game.white === socket.id ? game.black : game.white;
      gamesBySocket.delete(game.white);
      gamesBySocket.delete(game.black);
      games.delete(game.gameId);
      io.to(opp).emit('opponent-left', {});
    }
  });
});

const PORT = Number(process.env.PORT) || 3333;
server.listen(PORT, () => {
  console.log(`Dark chess listening on http://localhost:${PORT}`);
});
