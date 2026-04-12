import { test } from 'node:test';
import assert from 'node:assert';
import { Chess } from 'chess.js';
import { evaluatePartialBoard, chooseBotMove } from './darkBot.js';

test('evaluatePartialBoard scores own material positively with no vision', () => {
  const chess = new Chess();
  const explored = new Set();
  const pathVis = new Set();
  const s = evaluatePartialBoard(chess, 'w', explored, pathVis);
  assert.ok(s > 0);
});

test('chooseBotMove returns a move when it is the bots turn from the start', () => {
  const chess = new Chess();
  const game = {
    chess,
    explored: { w: new Set(), b: new Set() },
    pathVis: { w: new Set(), b: new Set() },
    botColor: 'w',
  };
  const m = chooseBotMove(game);
  assert.ok(m);
  assert.ok(typeof m.from === 'string' && typeof m.to === 'string');
});
