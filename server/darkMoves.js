/**
 * Dark-chess move resolution: wasted turns + exploration, slider bump capture,
 * and check-flash when a move is pseudo-legal but leaves the king in check.
 */

import { Chess } from 'chess.js';
import { getVisibleSquaresForViewer } from './dark.js';

/** @param {number} square chess.js 0x88 square index */
function internalSquareToAlgebraic(square) {
  const f = square & 0xf;
  const r = square >> 4;
  return 'abcdefgh'.substring(f, f + 1) + '87654321'.substring(r, r + 1);
}

/** @param {string} sq */
function fileRank(sq) {
  return { file: sq.charCodeAt(0) - 97, rank: parseInt(sq[1], 10) - 1 };
}

/**
 * @param {import('chess.js').Chess} chess
 * @returns {string | null}
 */
function enPassantSquare(chess) {
  const ep = chess.fen().split(' ')[3];
  return ep && ep !== '-' ? ep : null;
}

/**
 * @param {import('chess.js').Chess} chess
 */
export function passTurnWasteMove(chess) {
  /** Prefer null move — preserves `chess` move history (used for captures etc.). `load()` clears history and broke fog paths. */
  if (!chess.inCheck()) {
    chess.move('--');
    return;
  }
  const parts = chess.fen().split(/\s+/);
  const stm = parts[1];
  parts[1] = stm === 'w' ? 'b' : 'w';
  parts[3] = '-';
  let half = parseInt(parts[4], 10) + 1;
  if (half > 150) half = 150;
  parts[4] = String(half);
  if (stm === 'b') {
    const full = parseInt(parts[5], 10) + 1;
    parts[5] = String(full);
  }
  chess.load(parts.join(' '));
}

function sameRay(from, to) {
  const a = fileRank(from);
  const b = fileRank(to);
  const df = b.file - a.file;
  const dr = b.rank - a.rank;
  if (df === 0 && dr === 0) return false;
  if (!(df === 0 || dr === 0 || Math.abs(df) === Math.abs(dr))) return false;
  const stepF = Math.sign(df);
  const stepR = Math.sign(dr);
  let f = a.file + stepF;
  let r = a.rank + stepR;
  while (f >= 0 && f < 8 && r >= 0 && r < 8) {
    const sq = String.fromCharCode(97 + f) + (r + 1);
    if (sq === to) return true;
    f += stepF;
    r += stepR;
  }
  return false;
}

/**
 * First square with a piece walking from `from` toward `to` (exclusive of `from`);
 * if path to `to` is empty, returns { clearTo: true }.
 * If `to` is not on the same ray, returns null.
 */
function scanRay(chess, from, to) {
  if (!sameRay(from, to)) return null;
  const a = fileRank(from);
  const b = fileRank(to);
  const stepF = Math.sign(b.file - a.file);
  const stepR = Math.sign(b.rank - a.rank);
  let f = a.file + stepF;
  let r = a.rank + stepR;
  while (f >= 0 && f < 8 && r >= 0 && r < 8) {
    const sq = String.fromCharCode(97 + f) + (r + 1);
    const p = chess.get(sq);
    if (p) {
      return { hit: sq, piece: p, reachedTo: sq === to };
    }
    if (sq === to) {
      return { clearTo: true };
    }
    f += stepF;
    r += stepR;
  }
  return null;
}

function isSliderType(t) {
  return t === 'r' || t === 'b' || t === 'q';
}

/** Whether `from`→`to` lies on a ray this piece type may use. */
function rayAllowedForPiece(type, from, to) {
  const a = fileRank(from);
  const b = fileRank(to);
  const df = b.file - a.file;
  const dr = b.rank - a.rank;
  if (df === 0 && dr === 0) return false;
  if (type === 'r') {
    return df === 0 || dr === 0;
  }
  if (type === 'b') {
    return df !== 0 && dr !== 0 && Math.abs(df) === Math.abs(dr);
  }
  return true;
}

/**
 * @param {import('chess.js').Chess} chess
 * @param {string} from
 * @param {string} to
 * @param {string | undefined} promotion
 * @param {Set<string>} exploredSet
 */
function trySlider(chess, from, to, promotion, exploredSet) {
  const piece = chess.get(from);
  if (!piece || !isSliderType(piece.type)) return null;
  if (!rayAllowedForPiece(piece.type, from, to)) return null;

  const scan = scanRay(chess, from, to);
  if (scan === null) return null;

  if (scan.clearTo) {
    try {
      const m = chess.move({ from, to, promotion: promotion?.[0]?.toLowerCase() });
      return m ? { kind: 'moved', move: m } : null;
    } catch {
      return null;
    }
  }

  const { hit, piece: blocker } = scan;
  const turn = chess.turn();

  if (blocker.color === turn) {
    exploredSet.add(hit);
    passTurnWasteMove(chess);
    return { kind: 'passed' };
  }

  const actualTo = hit;
  try {
    const m = chess.move({ from, to: actualTo, promotion: promotion?.[0]?.toLowerCase() });
    return m ? { kind: 'moved', move: m } : null;
  } catch {
    return null;
  }
}

/**
 * @param {import('chess.js').Chess} chess
 * @param {string} from
 * @param {string} to
 * @param {string | undefined} promotion
 * @param {Set<string>} exploredSet
 */
function tryPawnProbes(chess, from, to, promotion, exploredSet) {
  const piece = chess.get(from);
  if (!piece || piece.type !== 'p') return null;

  const turn = chess.turn();
  const fr = fileRank(from);
  const tr = fileRank(to);
  const forward = turn === 'w' ? 1 : -1;
  const df = tr.file - fr.file;
  const dr = tr.rank - fr.rank;

  const ep = enPassantSquare(chess);

  // False diagonal capture (empty), not en passant
  if (Math.abs(df) === 1 && dr === forward) {
    const target = chess.get(to);
    if (!target && to !== ep) {
      exploredSet.add(to);
      passTurnWasteMove(chess);
      return { kind: 'passed' };
    }
  }

  // Forward into occupied square (blocked), same file
  if (df === 0 && dr === forward) {
    const occ = chess.get(to);
    if (occ) {
      exploredSet.add(to);
      passTurnWasteMove(chess);
      return { kind: 'passed' };
    }
  }

  // Double push: blocked on path
  if (df === 0 && dr === 2 * forward) {
    const startRank = turn === 'w' ? 1 : 6;
    if (fr.rank !== startRank) return null;
    const midFile = from[0];
    const midRank = String(parseInt(from[1], 10) + forward);
    const mid = midFile + midRank;
    const midOcc = chess.get(mid);
    const toOcc = chess.get(to);
    if (midOcc) {
      exploredSet.add(mid);
      passTurnWasteMove(chess);
      return { kind: 'passed' };
    }
    if (toOcc) {
      exploredSet.add(to);
      passTurnWasteMove(chess);
      return { kind: 'passed' };
    }
  }

  return null;
}

/**
 * @param {import('chess.js').Chess} chess
 * @param {string} from
 */
function kingSquare(chess, color) {
  const board = chess.board();
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const p = board[row][col];
      if (p && p.type === 'k' && p.color === color) {
        const file = String.fromCharCode(97 + col);
        const rank = 8 - row;
        return file + rank;
      }
    }
  }
  return null;
}

/**
 * Match chess.js pseudo-legal generator to `{ from, to, promotion }`.
 * @param {import('chess.js').Chess} chess
 * @param {string} from
 * @param {string} to
 * @param {string | undefined} promotion
 */
function findPseudoMove(chess, from, to, promotion) {
  const prom = promotion && typeof promotion === 'string' ? promotion[0].toLowerCase() : undefined;
  const moves = chess._moves({ legal: false, square: from });
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    if (internalSquareToAlgebraic(m.from) !== from || internalSquareToAlgebraic(m.to) !== to) continue;
    if (m.promotion) {
      if (m.promotion !== prom) continue;
    } else if (prom) {
      continue;
    }
    return m;
  }
  return null;
}

/**
 * If `from`→`to` is pseudo-legal but illegal only because the king would be in check,
 * return squares of enemy pieces that attack the king in that hypothetical position.
 * Otherwise return null.
 *
 * @param {import('chess.js').Chess} chess
 * @param {string} from
 * @param {string} to
 * @param {string | undefined} promotion
 * @returns {string[] | null}
 */
function checkFlashSquaresIfWouldBeInCheck(chess, from, to, promotion) {
  const copy = new Chess(chess.fen());
  const us = copy.turn();
  const them = us === 'w' ? 'b' : 'w';
  const moveObj = findPseudoMove(copy, from, to, promotion);
  if (!moveObj) return null;
  copy._makeMove(moveObj);
  if (!copy._isKingAttacked(us)) return null;
  const ksq = kingSquare(copy, us);
  if (!ksq) return null;
  return copy.attackers(ksq, them);
}

/**
 * Destination squares that are pseudo-legal but illegal because the king would be in check
 * (player must not infer this from missing highlights in dark chess).
 * @param {import('chess.js').Chess} chess
 * @param {string} from
 * @returns {string[]}
 */
function squaresPseudoIllegalDueToCheck(chess, from) {
  const us = chess.turn();
  const pseudo = chess._moves({ legal: false, square: from });
  const out = new Set();
  for (let i = 0; i < pseudo.length; i++) {
    const copy = new Chess(chess.fen());
    copy._makeMove(pseudo[i]);
    if (copy._isKingAttacked(us)) {
      out.add(internalSquareToAlgebraic(pseudo[i].to));
    }
  }
  return [...out];
}

/**
 * @param {import('chess.js').Chess} chess
 * @param {string} from
 * @param {string} to
 * @param {string | undefined} promotion
 * @param {Set<string>} exploredSet
 * @param {{ knightRoute?: 0 | 1 }} [opts] — required for knight moves (which L-path clears fog).
 * @returns {{ kind: 'moved'; move: import('chess.js').Move; knightRoute?: 0 | 1 } | { kind: 'passed' } | { kind: 'check_flash'; squares: string[] } | { kind: 'error'; message: string }}
 * `check_flash` leaves position and side to move unchanged (illegal self-check attempt).
 */
export function resolveDarkMove(chess, from, to, promotion, exploredSet, opts = {}) {
  if (typeof from !== 'string' || typeof to !== 'string' || from.length !== 2 || to.length !== 2) {
    return { kind: 'error', message: 'Bad squares.' };
  }

  const piece = chess.get(from);
  if (!piece) {
    return { kind: 'error', message: 'Empty square.' };
  }
  const turn = chess.turn();
  if (piece.color !== turn) {
    return { kind: 'error', message: 'Not your piece.' };
  }

  if (piece.type === 'n') {
    const kr = opts.knightRoute;
    if (kr !== 0 && kr !== 1) {
      return { kind: 'error', message: 'Choose which way the knight travels.' };
    }
  }

  const slider = trySlider(chess, from, to, promotion, exploredSet);
  if (slider) {
    if (slider.kind === 'moved') return { kind: 'moved', move: slider.move };
    if (slider.kind === 'passed') return { kind: 'passed' };
  }

  const pawnProbe = tryPawnProbes(chess, from, to, promotion, exploredSet);
  if (pawnProbe) {
    return { kind: 'passed' };
  }

  let move;
  try {
    move = chess.move({
      from,
      to,
      promotion: promotion && typeof promotion === 'string' ? promotion[0].toLowerCase() : undefined,
    });
  } catch {
    move = null;
  }

  if (move) {
    return {
      kind: 'moved',
      move,
      knightRoute: piece.type === 'n' ? opts.knightRoute : undefined,
    };
  }

  const flash = checkFlashSquaresIfWouldBeInCheck(chess, from, to, promotion);
  if (flash && flash.length > 0) {
    return { kind: 'check_flash', squares: flash };
  }

  return { kind: 'error', message: 'Illegal move.' };
}

/** All 64 squares — used when no visibility context (tests, full-information mode). */
const FULL_BOARD_VISIBILITY = (() => {
  const s = new Set();
  const files = 'abcdefgh';
  for (let fi = 0; fi < 8; fi++) {
    for (let r = 1; r <= 8; r++) {
      s.add(files[fi] + r);
    }
  }
  return s;
})();

/**
 * Targets the UI may click: chess-legal plus dark-chess extras for this position.
 * Slider rays extend through **fog** (squares not visible to the viewer) so the player
 * can aim past hidden blockers; resolution still uses the true board in `resolveDarkMove`.
 *
 * @param {import('chess.js').Chess} chess
 * @param {string} from
 * @param {{ viewerColor: 'w' | 'b'; explored: Set<string>; pathVis: Set<string> } | null | undefined} [vis] — omit for full-board visibility (same ray blocking as the true position).
 */
export function getDarkTargetSquares(chess, from, vis) {
  const piece = chess.get(from);
  if (!piece || piece.color !== chess.turn()) return [];

  const visible =
    vis != null
      ? getVisibleSquaresForViewer(chess, vis.viewerColor, vis.explored, vis.pathVis)
      : FULL_BOARD_VISIBILITY;

  const out = new Set();
  for (const m of chess.moves({ square: from, verbose: true })) {
    out.add(m.to);
  }

  for (const sq of squaresPseudoIllegalDueToCheck(chess, from)) {
    out.add(sq);
  }

  const turn = piece.color;
  const fr = fileRank(from);

  if (piece.type === 'p') {
    const forward = turn === 'w' ? 1 : -1;
    for (const df of [-1, 1]) {
      const tf = fr.file + df;
      const tr = fr.rank + forward;
      if (tf >= 0 && tf < 8 && tr >= 0 && tr < 8) {
        const sq = String.fromCharCode(97 + tf) + (tr + 1);
        if (!chess.get(sq) && sq !== enPassantSquare(chess)) {
          out.add(sq);
        }
      }
    }
    const oneF = fr.file;
    const oneR = fr.rank + forward;
    if (oneR >= 0 && oneR < 8) {
      const sq = String.fromCharCode(97 + oneF) + (oneR + 1);
      if (chess.get(sq)) out.add(sq);
    }
    const startRank = turn === 'w' ? 1 : 6;
    if (fr.rank === startRank) {
      const midR = fr.rank + forward;
      const toR = fr.rank + 2 * forward;
      const mid = String.fromCharCode(97 + fr.file) + (midR + 1);
      const toSq = String.fromCharCode(97 + fr.file) + (toR + 1);
      if (chess.get(mid)) out.add(mid);
      if (!chess.get(mid) && chess.get(toSq)) out.add(toSq);
    }
  }

  if (piece.type === 'q' || piece.type === 'r' || piece.type === 'b') {
    for (const df of [-1, 0, 1]) {
      for (const dr of [-1, 0, 1]) {
        if (df === 0 && dr === 0) continue;
        if (piece.type === 'r' && df !== 0 && dr !== 0) continue;
        if (piece.type === 'b' && (df === 0 || dr === 0)) continue;
        let f = fr.file + df;
        let r = fr.rank + dr;
        while (f >= 0 && f < 8 && r >= 0 && r < 8) {
          const sq = String.fromCharCode(97 + f) + (r + 1);
          const occ = chess.get(sq);
          const sqVisible = visible.has(sq);

          if (!sqVisible) {
            out.add(sq);
            f += df;
            r += dr;
            continue;
          }

          out.add(sq);
          if (!occ) {
            f += df;
            r += dr;
            continue;
          }
          if (occ.color === turn) break;
          break;
        }
      }
    }
  }

  return [...out];
}
