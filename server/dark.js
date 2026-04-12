/**
 * Dark chess visibility: each player always sees their own pieces and every
 * square their own moves have traveled. Opponent paths do not light the board.
 * When the opponent captures one of your pieces, the capture square is revealed
 * so you can see the result.
 * Optional **explored** squares come from wasted turns (failed pawn probes, etc.).
 */

import { knightPathSquaresForRoute } from '../public/knightRoutes.js';

export function squareFromRC(row, col) {
  const file = String.fromCharCode(97 + col);
  const rank = 8 - row;
  return file + rank;
}

function fileRank(sq) {
  return { file: sq.charCodeAt(0) - 97, rank: parseInt(sq[1], 10) - 1 };
}

function slidingSquaresBetween(from, to) {
  const a = fileRank(from);
  const b = fileRank(to);
  const df = Math.sign(b.file - a.file);
  const dr = Math.sign(b.rank - a.rank);
  const out = [];
  let f = a.file;
  let r = a.rank;
  while (true) {
    out.push(String.fromCharCode(97 + f) + (r + 1));
    if (f === b.file && r === b.rank) break;
    f += df;
    r += dr;
  }
  return out;
}

/**
 * All squares that become "lit" by this move (paths traveled).
 * @param {import('chess.js').Move} move
 */
export function pathSquaresForMove(move) {
  const squares = new Set();
  const add = (s) => {
    if (s) squares.add(s);
  };
  add(move.from);
  add(move.to);

  if (typeof move.isEnPassant === 'function' && move.isEnPassant()) {
    const capturedSq = move.to[0] + move.from[1];
    add(capturedSq);
  }

  if (typeof move.isKingsideCastle === 'function' && move.isKingsideCastle()) {
    if (move.color === 'w') {
      ['e1', 'f1', 'g1', 'h1'].forEach(add);
    } else {
      ['e8', 'f8', 'g8', 'h8'].forEach(add);
    }
  } else if (typeof move.isQueensideCastle === 'function' && move.isQueensideCastle()) {
    if (move.color === 'w') {
      ['e1', 'd1', 'c1', 'a1', 'b1'].forEach(add);
    } else {
      ['e8', 'd8', 'c8', 'a8', 'b8'].forEach(add);
    }
  }

  const piece = move.piece;

  if (piece === 'n') {
    return [...squares];
  }

  if (piece === 'p') {
    const fr = fileRank(move.from);
    const tr = fileRank(move.to);
    const df = Math.sign(tr.file - fr.file);
    const dr = Math.sign(tr.rank - fr.rank);
    let f = fr.file;
    let r = fr.rank;
    while (f !== tr.file || r !== tr.rank) {
      f += df;
      r += dr;
      add(String.fromCharCode(97 + f) + (r + 1));
    }
    return [...squares];
  }

  if (piece === 'k') {
    return [...squares];
  }

  if (piece === 'b' || piece === 'r' || piece === 'q') {
    slidingSquaresBetween(move.from, move.to).forEach(add);
    return [...squares];
  }

  return [...squares];
}

/** Square where a capture removed the victim piece (standard or en passant). */
function captureVictimSquare(move) {
  if (typeof move.isEnPassant === 'function' && move.isEnPassant()) {
    return move.to[0] + move.from[1];
  }
  if (typeof move.isCapture === 'function' && move.isCapture()) {
    return move.to;
  }
  return null;
}

/**
 * Merge path squares from a move into a persistent per-game set.
 * @param {Set<string>} pathSet
 * @param {import('chess.js').Move} move
 */
export function addPathSquaresForMove(pathSet, move) {
  for (const sq of pathSquaresForMove(move)) {
    pathSet.add(sq);
  }
}

/**
 * Knight fog path: full L (including intermediates) for the chosen route.
 * @param {0 | 1} routeIndex
 */
export function addPathSquaresForKnightRoute(pathSet, from, to, routeIndex) {
  for (const sq of knightPathSquaresForRoute(from, to, routeIndex)) {
    pathSet.add(sq);
  }
}

/**
 * Squares this viewer can see: own piece squares, accumulated paths of own moves,
 * and squares where the opponent captured this viewer’s pieces.
 *
 * `pathSquares` is cumulative on the server — do not derive own paths from
 * `chess.history()` alone; `chess.load()` clears history on wasted turns.
 *
 * @param {import('chess.js').Chess} chess
 * @param {'w' | 'b'} viewerColor
 * @param {Iterable<string> | null | undefined} exploredSquares — permanently revealed by probes
 * @param {Iterable<string>} pathSquares — squares revealed by this viewer’s own moves
 */
export function getVisibleSquaresForViewer(chess, viewerColor, exploredSquares, pathSquares) {
  const visible = new Set();

  for (const sq of pathSquares) {
    visible.add(sq);
  }

  for (const move of chess.history({ verbose: true })) {
    if (move.color !== viewerColor) {
      const victimSq = captureVictimSquare(move);
      if (victimSq) {
        visible.add(victimSq);
      }
    }
  }

  const board = chess.board();
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const p = board[row][col];
      if (p && p.color === viewerColor) {
        visible.add(squareFromRC(row, col));
      }
    }
  }

  if (exploredSquares) {
    for (const sq of exploredSquares) {
      visible.add(sq);
    }
  }

  return visible;
}

/**
 * @param {import('chess.js').Chess} chess
 * @param {'w' | 'b'} viewerColor
 * @param {Iterable<string> | null | undefined} exploredSquares
 * @param {Iterable<string>} pathSquares
 */
export function getMaskedBoardPayload(chess, viewerColor, exploredSquares, pathSquares) {
  const visible = getVisibleSquaresForViewer(chess, viewerColor, exploredSquares, pathSquares);
  const board = chess.board();

  const squares = {};
  const files = 'abcdefgh';
  for (let rank = 8; rank >= 1; rank--) {
    for (let fi = 0; fi < 8; fi++) {
      const sq = files[fi] + rank;
      const row = 8 - rank;
      const col = fi;
      const p = board[row][col];

      if (p && p.color === viewerColor) {
        squares[sq] = { cell: 'piece', piece: { type: p.type, color: p.color } };
      } else if (!visible.has(sq)) {
        squares[sq] = { cell: 'hidden' };
      } else if (p) {
        squares[sq] = { cell: 'piece', piece: { type: p.type, color: p.color } };
      } else {
        squares[sq] = { cell: 'empty' };
      }
    }
  }

  return squares;
}

/**
 * Full board for post-game replay (no fog).
 * @param {import('chess.js').Chess} chess
 */
export function getFullBoardPayload(chess) {
  const squares = {};
  const files = 'abcdefgh';
  const board = chess.board();
  for (let rank = 8; rank >= 1; rank--) {
    for (let fi = 0; fi < 8; fi++) {
      const sq = files[fi] + rank;
      const row = 8 - rank;
      const col = fi;
      const p = board[row][col];
      if (p) {
        squares[sq] = { cell: 'piece', piece: { type: p.type, color: p.color } };
      } else {
        squares[sq] = { cell: 'empty' };
      }
    }
  }
  return squares;
}

/**
 * Counts of opponent pieces captured (by type, excluding king).
 * @param {import('chess.js').Chess} chess
 */
export function getCaptureTallies(chess) {
  /** @type {Record<string, number>} */
  const w = { p: 0, n: 0, b: 0, r: 0, q: 0 };
  /** @type {Record<string, number>} */
  const b = { p: 0, n: 0, b: 0, r: 0, q: 0 };
  for (const m of chess.history({ verbose: true })) {
    if (m.san === '--') continue;
    if (!m.captured) continue;
    const t = m.captured;
    if (t === 'k') continue;
    if (m.color === 'w' && w[t] !== undefined) w[t]++;
    if (m.color === 'b' && b[t] !== undefined) b[t]++;
  }
  return { w, b };
}
