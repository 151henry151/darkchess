import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { knightPathSquaresForRoute } from '../public/knightRoutes.js';
import { resolveDarkMove, getDarkTargetSquares } from './darkMoves.js';

test('pseudo-legal move that leaves king in check yields check_flash with attackers', () => {
  const chess = new Chess('8/8/8/8/8/5k2/8/4K3 w - - 0 1');
  assert.equal(chess.turn(), 'w');
  const explored = new Set();
  const r = resolveDarkMove(chess, 'e1', 'e2', undefined, explored);
  assert.equal(r.kind, 'check_flash');
  assert.ok(Array.isArray(r.squares));
  assert.ok(r.squares.includes('f3'));
  assert.equal(chess.turn(), 'w');
});

test('illegal piece motion with no pseudo-legal from→to does not check_flash', () => {
  const chess = new Chess();
  const explored = new Set();
  const r = resolveDarkMove(chess, 'b1', 'e4', undefined, explored);
  assert.equal(r.kind, 'error');
});

test('legal opening move returns moved', () => {
  const chess = new Chess();
  const explored = new Set();
  const r = resolveDarkMove(chess, 'e2', 'e4', undefined, explored);
  assert.equal(r.kind, 'moved');
});

test('pinned rook: illegal lateral leaves check_flash on attacker', () => {
  const chess = new Chess('4k3/8/8/8/4r3/8/4R3/4K3 w - - 0 1');
  const explored = new Set();
  const r = resolveDarkMove(chess, 'e2', 'd2', undefined, explored);
  assert.equal(r.kind, 'check_flash');
  assert.ok(r.squares.includes('e4'));
  assert.equal(chess.turn(), 'w');
});

test('getDarkTargetSquares lists forward square when illegal only due to self-check', () => {
  const chess = new Chess('8/8/8/8/6b1/8/4P3/3K3k w - - 0 1');
  assert.deepEqual(chess.moves({ square: 'e2', verbose: true }), []);
  const sqs = getDarkTargetSquares(chess, 'e2');
  assert.ok(sqs.includes('e3'));
});

test('knight move requires knightRoute', () => {
  const chess = new Chess();
  const explored = new Set();
  const r = resolveDarkMove(chess, 'b1', 'c3', undefined, explored, {});
  assert.equal(r.kind, 'error');
});

test('knight move with knightRoute and L-path squares', () => {
  const chess = new Chess();
  const explored = new Set();
  const r = resolveDarkMove(chess, 'b1', 'c3', undefined, explored, { knightRoute: 1 });
  assert.equal(r.kind, 'moved');
  assert.equal(r.knightRoute, 1);
  const path = knightPathSquaresForRoute('b1', 'c3', 1);
  assert.ok(path.includes('c1') && path.includes('c2'));
  assert.ok(path.includes('c3'));
});

test('knight L-path geometry e4–f6', () => {
  const p0 = knightPathSquaresForRoute('e4', 'f6', 0);
  const p1 = knightPathSquaresForRoute('e4', 'f6', 1);
  assert.ok(p0.includes('e5') && p0.includes('e6'));
  assert.ok(p1.includes('f4') && p1.includes('f5'));
});

test('slider targets extend through fog past hidden blockers on the true board', () => {
  const chess = new Chess('4k3/pp6/8/8/4Q3/8/8/4K3 w - - 0 1');
  const explored = new Set();
  const pathVis = new Set(['e4']);
  const sqs = getDarkTargetSquares(chess, 'e4', {
    viewerColor: 'w',
    explored,
    pathVis,
  });
  assert.ok(sqs.includes('e5') && sqs.includes('e6'), 'fog squares along file');
  assert.ok(sqs.includes('e7') && sqs.includes('e8'), 'can aim at back rank through fog');
});
