import assert from "node:assert/strict";
import { test } from "node:test";
import {
  WINNING_LINES,
  applyMove,
  applySessionMove,
  continueSession,
  createInitialGameState,
  createSessionState,
  findWinningLine,
} from "./engine";
import type {
  Cell,
  GameState,
  Mark,
  Player,
  SessionState,
  WinningLine,
} from "./types";

const players = [
  { id: "player-1", name: "Player 1", kind: "human", mark: "X" },
  { id: "player-2", name: "Player 2", kind: "human", mark: "O" },
] as const satisfies readonly [Player, Player];

function stateBeforeWinningMove(line: WinningLine, mark: Mark): GameState {
  const board: [Cell, Cell, Cell, Cell, Cell, Cell, Cell, Cell, Cell] = [
    ...createInitialGameState().board,
  ];
  board[line[0]] = mark;
  board[line[1]] = mark;

  return {
    ...createInitialGameState(mark),
    board,
  };
}

function playSessionMoves(
  session: SessionState,
  moves: readonly number[],
): SessionState {
  let currentSession = session;

  for (const index of moves) {
    const result = applySessionMove(currentSession, index);
    if (!result.ok) {
      assert.fail(`Move ${index} was rejected: ${result.reason}`);
    }
    currentSession = result.session;
  }

  return currentSession;
}

test("detects every winning line for either mark through a legal move", () => {
  assert.equal(WINNING_LINES.length, 8);

  for (const mark of ["X", "O"] as const) {
    for (const line of WINNING_LINES) {
      const beforeMove = stateBeforeWinningMove(line, mark);
      assert.equal(findWinningLine(beforeMove.board), null);

      const result = applyMove(beforeMove, line[2]);
      if (!result.ok) {
        assert.fail(`Expected winning move to succeed, got ${result.reason}`);
      }

      assert.equal(result.state.status, "won");
      assert.equal(result.state.winner, mark);
      assert.deepEqual(result.state.winningLine, line);
    }
  }
});

test("rejects invalid and occupied-cell moves without changing the board", () => {
  const initial = createInitialGameState();

  for (const index of [-1, 9, 1.5, Number.NaN]) {
    const result = applyMove(initial, index);
    assert.deepEqual(result, { ok: false, reason: "invalid-index" });
  }

  const firstMove = applyMove(initial, 0);
  if (!firstMove.ok) {
    assert.fail(`Expected first move to succeed, got ${firstMove.reason}`);
  }

  const occupiedMove = applyMove(firstMove.state, 0);
  assert.deepEqual(occupiedMove, { ok: false, reason: "cell-occupied" });
  assert.equal(initial.board[0], null);
  assert.equal(firstMove.state.board[0], "X");
});

test("detects a draw and rejects moves after the round ends", () => {
  const moveIndexes = [0, 1, 2, 4, 3, 5, 7, 6, 8];
  let game = createInitialGameState();

  for (const index of moveIndexes) {
    const result = applyMove(game, index);
    if (!result.ok) {
      assert.fail(`Expected move to succeed, got ${result.reason}`);
    }
    game = result.state;
  }

  assert.equal(game.status, "draw");
  assert.equal(game.winner, null);
  assert.equal(game.winningLine, null);
  assert.deepEqual(applyMove(game, 8), {
    ok: false,
    reason: "round-complete",
  });

  const winningState = stateBeforeWinningMove(WINNING_LINES[0], "X");
  const won = applyMove(winningState, WINNING_LINES[0][2]);
  if (!won.ok) {
    assert.fail(`Expected winning move to succeed, got ${won.reason}`);
  }
  assert.deepEqual(applyMove(won.state, 3), {
    ok: false,
    reason: "round-complete",
  });
});

test("scores completed rounds and alternates the starter", () => {
  let session = createSessionState(players, "local");
  assert.equal(session.game.currentMark, "X");

  assert.deepEqual(continueSession(session), {
    ok: false,
    reason: "round-in-progress",
  });

  session = playSessionMoves(session, [0, 3, 1, 4, 2]);
  assert.deepEqual(session.score["player-1"], {
    wins: 1,
    losses: 0,
    draws: 0,
  });
  assert.deepEqual(session.score["player-2"], {
    wins: 0,
    losses: 1,
    draws: 0,
  });
  assert.deepEqual(session.rounds[0], {
    roundNumber: 1,
    startingPlayerId: "player-1",
    result: { kind: "win", winnerId: "player-1" },
  });

  const continueAfterWin = continueSession(session);
  if (!continueAfterWin.ok) {
    assert.fail(
      `Expected completed round to continue, got ${continueAfterWin.reason}`,
    );
  }
  session = continueAfterWin.session;
  assert.equal(session.startingPlayerId, "player-2");
  assert.equal(session.game.currentMark, "O");
  assert.equal(session.currentRoundNumber, 2);

  session = playSessionMoves(session, [0, 1, 2, 4, 3, 5, 7, 6, 8]);
  assert.equal(session.game.status, "draw");
  assert.deepEqual(session.score["player-1"], {
    wins: 1,
    losses: 0,
    draws: 1,
  });
  assert.deepEqual(session.score["player-2"], {
    wins: 0,
    losses: 1,
    draws: 1,
  });
  assert.deepEqual(session.rounds[1], {
    roundNumber: 2,
    startingPlayerId: "player-2",
    result: { kind: "draw" },
  });

  const continueAfterDraw = continueSession(session);
  if (!continueAfterDraw.ok) {
    assert.fail(
      `Expected drawn round to continue, got ${continueAfterDraw.reason}`,
    );
  }
  assert.equal(continueAfterDraw.session.startingPlayerId, "player-1");
  assert.equal(continueAfterDraw.session.game.currentMark, "X");
});
