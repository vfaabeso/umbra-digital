import assert from "node:assert/strict";
import { test } from "node:test";
import { getEasyMove } from "./bot";
import { applyMove, createInitialGameState, getLegalMoves } from "./engine";

test("easy bot chooses randomly from legal moves", () => {
  const state = createInitialGameState();

  assert.equal(
    getEasyMove(state, () => 0),
    0,
  );
  assert.equal(
    getEasyMove(state, () => 0.999),
    8,
  );

  const occupied = applyMove(state, 4);
  if (!occupied.ok) {
    assert.fail("Expected first move to succeed");
  }

  const legalMoves = getLegalMoves(occupied.state);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const move = getEasyMove(occupied.state);
    assert.notEqual(move, null);
    assert.equal(legalMoves.includes(move!), true);
  }
});

test("easy bot returns no move for won and drawn boards", () => {
  let won = createInitialGameState("X");
  for (const index of [0, 3, 1, 4, 2]) {
    const result = applyMove(won, index);
    if (!result.ok) {
      assert.fail(`Move ${index} was rejected: ${result.reason}`);
    }
    won = result.state;
  }
  assert.equal(won.status, "won");
  assert.equal(getEasyMove(won), null);

  let drawn = createInitialGameState("X");
  for (const index of [0, 1, 2, 4, 3, 5, 7, 6, 8]) {
    const result = applyMove(drawn, index);
    if (!result.ok) {
      assert.fail(`Move ${index} was rejected: ${result.reason}`);
    }
    drawn = result.state;
  }
  assert.equal(drawn.status, "draw");
  assert.equal(getEasyMove(drawn), null);
});

test("easy bot uses the only remaining move on a near-full board", () => {
  let state = createInitialGameState("X");
  for (const index of [0, 1, 2, 4, 3, 5, 7, 6]) {
    const result = applyMove(state, index);
    if (!result.ok) {
      assert.fail(`Move ${index} was rejected: ${result.reason}`);
    }
    state = result.state;
  }

  assert.deepEqual(getLegalMoves(state), [8]);
  assert.equal(
    getEasyMove(state, () => 0),
    8,
  );
  assert.equal(
    getEasyMove(state, () => 0.999),
    8,
  );
});
