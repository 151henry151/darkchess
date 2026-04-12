import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import {
  getMaskedBoardPayload,
  addPathSquaresForMove,
  pathSquaresForMove,
} from './dark.js';
import { passTurnWasteMove, resolveDarkMove } from './darkMoves.js';

test('pathVis keeps own move paths visible after chess.load() wipes history', () => {
  const chess = new Chess();
  const pathW = new Set();
  addPathSquaresForMove(pathW, chess.move('e4'));
  chess.move('e5');

  const fen = chess.fen();
  const parts = fen.split(/\s+/);
  const stm = parts[1];
  parts[1] = stm === 'w' ? 'b' : 'w';
  parts[3] = '-';
  let half = parseInt(parts[4], 10) + 1;
  if (half > 150) half = 150;
  parts[4] = String(half);
  if (stm === 'b') {
    parts[5] = String(parseInt(parts[5], 10) + 1);
  }
  chess.load(parts.join(' '));

  assert.equal(chess.history().length, 0);
  const board = getMaskedBoardPayload(chess, 'w', new Set(), pathW);
  assert.notEqual(board.e4.cell, 'hidden', 'e4 must stay lit via pathVis after load() clears history');
  assert.equal(board.e4.cell, 'piece');
});

test('passTurnWasteMove with null move does not clear history', () => {
  const chess = new Chess();
  chess.move('e4');
  chess.move('e5');
  assert.equal(chess.history().length, 2);
  passTurnWasteMove(chess);
  assert.ok(chess.history().length >= 3);
});

test('pawn forward into occupied square: waste turn, explore target, pathVis preserved', () => {
  const chess = new Chess('8/8/8/8/8/4p3/4P3/4K2k w - - 0 1');
  const pathW = new Set(['e2', 'e1']);
  const explored = new Set();
  const r = resolveDarkMove(chess, 'e2', 'e3', undefined, explored);
  assert.equal(r.kind, 'passed');
  assert.ok(explored.has('e3'));
  const board = getMaskedBoardPayload(chess, 'w', explored, pathW);
  assert.equal(board.e3.cell, 'piece');
  assert.equal(board.e1.cell, 'piece');
});

test('slider aims past enemy — captures first blocker and stops there', () => {
  const chess = new Chess('4k3/8/8/8/8/8/4r3/4R2K w - - 0 1');
  const pathW = new Set();
  const explored = new Set();
  const r = resolveDarkMove(chess, 'e1', 'e8', undefined, explored);
  assert.equal(r.kind, 'moved');
  assert.equal(r.move.to, 'e2');
  assert.equal(chess.get('e2')?.type, 'r');
  assert.equal(chess.get('e2')?.color, 'w');
  addPathSquaresForMove(pathW, r.move);
  const board = getMaskedBoardPayload(chess, 'w', explored, pathW);
  assert.equal(board.e2.cell, 'piece');
});

test('many plies: pathVis accumulates so visibility does not reset mid-game', () => {
  const chess = new Chess();
  const pathW = new Set();
  const pathB = new Set();
  const exploredW = new Set();
  const exploredB = new Set();

  const seq = [
    ['w', () => chess.move('e4')],
    ['b', () => chess.move('e5')],
    ['w', () => chess.move('Nf3')],
    ['b', () => chess.move('Nc6')],
    ['w', () => chess.move('Bc4')],
    ['b', () => chess.move('Bc5')],
    ['w', () => chess.move('O-O')],
    ['b', () => chess.move('Nf6')],
  ];

  for (const [who, fn] of seq) {
    const m = fn();
    if (who === 'w') addPathSquaresForMove(pathW, m);
    else addPathSquaresForMove(pathB, m);
  }

  passTurnWasteMove(chess);

  const wBoard = getMaskedBoardPayload(chess, 'w', exploredW, pathW);
  assert.equal(wBoard.e4.cell, 'piece');
  assert.equal(wBoard.g1.cell, 'piece');

  const bBoard = getMaskedBoardPayload(chess, 'b', exploredB, pathB);
  assert.equal(bBoard.e5.cell, 'piece');
});

test('pathSquaresForMove covers knight jump (two squares only)', () => {
  const chess = new Chess();
  const m = chess.move('Nf3');
  const sqs = pathSquaresForMove(m);
  assert.ok(sqs.includes('g1'));
  assert.ok(sqs.includes('f3'));
  assert.equal(sqs.length, 2);
});
