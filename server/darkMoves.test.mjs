import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { resolveDarkMove } from './darkMoves.js';

test('pseudo-legal move that leaves king in check yields check_flash with attackers', () => {
  const chess = new Chess('8/8/8/8/8/5k2/8/4K3 w - - 0 1');
  const explored = new Set();
  const r = resolveDarkMove(chess, 'e1', 'e2', undefined, explored);
  assert.equal(r.kind, 'check_flash');
  assert.ok(Array.isArray(r.squares));
  assert.ok(r.squares.includes('f3'));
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
});
