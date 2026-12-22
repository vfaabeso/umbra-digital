import assert from "node:assert/strict";
import { test } from "node:test";
import { getEasyMove, getMediumMove } from "./bot";
import { applyMove, createInitialGameState, getLegalMoves } from "./engine";

function playMoves(moves: readonly number[]) {
  let state = createInitialGameState();

  for (const index of moves) {
    const result = applyMove(state, index);
    if (!result.ok) {
      assert.fail(`Move ${index} was rejected: ${result.reason}`);
    }
    state = result.state;
  }

  return state;
}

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

test("medium bot takes an immediate win before blocking", () => {
  const state = playMoves([0, 3, 1, 4]);

  assert.equal(getMediumMove(state), 2);
});

test("medium bot blocks an immediate opponent win", () => {
  const state = playMoves([3, 0, 8, 1]);

  assert.equal(getMediumMove(state), 2);
});

test("medium bot minimizes immediate opponent wins when it cannot block all", () => {
  const state = playMoves([0, 4, 1, 7, 3]);

  assert.equal(
    getMediumMove(state, () => 0),
    2,
  );
  assert.equal(
    getMediumMove(state, () => 0.999),
    6,
  );
});

test("medium bot follows opening guidance and center preference", () => {
  assert.equal(getMediumMove(createInitialGameState()), 4);
  assert.equal(getMediumMove(playMoves([0])), 4);

  const opponentTookCenter = playMoves([4]);
  assert.equal(
    getMediumMove(opponentTookCenter, () => 0),
    0,
  );
  assert.equal(
    getMediumMove(opponentTookCenter, () => 0.999),
    8,
  );

  assert.equal(getMediumMove(playMoves([1])), 4);
});

test("medium bot chooses random corners, then edges when preferred cells are taken", () => {
  const centerTaken = playMoves([4, 0]);
  assert.equal(
    getMediumMove(centerTaken, () => 0),
    2,
  );
  assert.equal(
    getMediumMove(centerTaken, () => 0.999),
    8,
  );

  const cornersAndCenterTaken = playMoves([0, 2, 4, 3, 6, 8, 5]);
  assert.equal(
    getMediumMove(cornersAndCenterTaken, () => 0),
    1,
  );
  assert.equal(
    getMediumMove(cornersAndCenterTaken, () => 0.999),
    7,
  );
});

test("medium bot returns no move after a round ends", () => {
  const won = playMoves([0, 3, 1, 4, 2]);
  const drawn = playMoves([0, 1, 2, 4, 3, 5, 7, 6, 8]);

  assert.equal(getMediumMove(won), null);
  assert.equal(getMediumMove(drawn), null);
});
