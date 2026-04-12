/**
 * Dark-chess bot: chooses moves using an eval that only "sees" what a human would
 * (visible squares from pathVis + explored + own pieces + capture-victim reveals).
 * Move legality still uses the true position via resolveDarkMove / chess.js.
 */

import { Chess } from 'chess.js';
import { resolveDarkMove, getDarkTargetSquares } from './darkMoves.js';
import { knightPathSquaresForRoute } from '../public/knightRoutes.js';
import { getVisibleSquaresForViewer, pathSquaresForMove, squareFromRC } from './dark.js';

const PIECE_VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

function valueOf(type) {
  return PIECE_VALUE[type] ?? 0;
}

/**
 * @param {import('chess.js').Chess} chess
 * @param {'w' | 'b'} botColor
 * @param {Set<string>} explored
 * @param {Set<string>} pathVis
 */
export function evaluatePartialBoard(chess, botColor, explored, pathVis) {
  const visible = getVisibleSquaresForViewer(chess, botColor, explored, pathVis);
  const board = chess.board();
  let score = 0;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const p = board[row][col];
      if (!p) continue;
      const sq = squareFromRC(row, col);
      if (p.color === botColor) {
        score += valueOf(p.type);
      } else if (visible.has(sq)) {
        score -= valueOf(p.type);
      }
    }
  }
  return score;
}

function cloneSet(s) {
  return new Set(s);
}

function promotionChoices(chess, from, to, botColor) {
  const p = chess.get(from);
  if (!p || p.type !== 'p') return [undefined];
  const tr = parseInt(to[1], 10);
  if (botColor === 'w' && tr === 8) return ['q', 'r', 'b', 'n'];
  if (botColor === 'b' && tr === 1) return ['q', 'r', 'b', 'n'];
  return [undefined];
}

/**
 * Pick a move for the bot. Uses only partial visibility for scoring; legality from true game.
 * @param {object} game — same shape as index game (chess, explored, pathVis, botColor)
 * @returns {{ from: string; to: string; promotion?: string; knightRoute?: 0 | 1 } | null}
 */
export function chooseBotMove(game) {
  const chess = game.chess;
  const botColor = game.botColor;
  if (!botColor || chess.turn() !== botColor) return null;

  const explored = game.explored[botColor];
  const basePathVis = game.pathVis[botColor];
  const files = 'abcdefgh';

  let best = -Infinity;
  /** @type {{ from: string; to: string; promotion?: string; knightRoute?: 0 | 1 }[]} */
  const ties = [];

  for (let rank = 1; rank <= 8; rank++) {
    for (let fi = 0; fi < 8; fi++) {
      const from = files[fi] + rank;
      const piece = chess.get(from);
      if (!piece || piece.color !== botColor) continue;

      const targets = getDarkTargetSquares(chess, from, {
        viewerColor: botColor,
        explored,
        pathVis: basePathVis,
      });
      for (const to of targets) {
        for (const promotion of promotionChoices(chess, from, to, botColor)) {
          const copy = new Chess(chess.fen());
          const ex = cloneSet(explored);
          const kr = piece.type === 'n' ? 0 : undefined;
          const outcome = resolveDarkMove(copy, from, to, promotion, ex, { knightRoute: kr });
          if (outcome.kind === 'error') continue;

          const pathVis = cloneSet(basePathVis);
          if (outcome.kind === 'moved') {
            if (outcome.move.piece === 'n' && outcome.knightRoute != null) {
              for (const sq of knightPathSquaresForRoute(from, to, outcome.knightRoute)) {
                pathVis.add(sq);
              }
            } else {
              for (const sq of pathSquaresForMove(outcome.move)) {
                pathVis.add(sq);
              }
            }
          }

          const score = evaluatePartialBoard(copy, botColor, ex, pathVis);

          if (score > best + 0.01) {
            best = score;
            ties.length = 0;
            ties.push({ from, to, promotion });
          } else if (Math.abs(score - best) <= 0.01) {
            ties.push({ from, to, promotion });
          }
        }
      }
    }
  }

  if (ties.length === 0) return null;
  const picked = ties[Math.floor(Math.random() * ties.length)];
  const fp = game.chess.get(picked.from);
  if (fp?.type === 'n') {
    return { ...picked, knightRoute: /** @type {0 | 1} */ (Math.floor(Math.random() * 2)) };
  }
  return picked;
}
