/**
 * Dark chess visibility: each player sees their own pieces always,
 * plus every square that has been on any piece's movement path (both sides).
 */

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

/**
 * @param {import('chess.js').Chess} chess
 * @param {'w' | 'b'} viewerColor
 */
export function getMaskedBoardPayload(chess, viewerColor) {
  const pathSquares = new Set();
  for (const move of chess.history({ verbose: true })) {
    for (const sq of pathSquaresForMove(move)) {
      pathSquares.add(sq);
    }
  }

  const board = chess.board();
  const myPieceSquares = new Set();
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const p = board[row][col];
      if (p && p.color === viewerColor) {
        myPieceSquares.add(squareFromRC(row, col));
      }
    }
  }

  const visible = new Set([...pathSquares, ...myPieceSquares]);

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
