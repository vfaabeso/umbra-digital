import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyBotSessionMove,
  getBotMove,
  getDifficultMove,
  getEasyMove,
  getMediumMove,
} from "./bot";
import {
  applyMove,
  createInitialGameState,
  createSessionState,
  getLegalMoves,
} from "./engine";
import type { CellIndex, GameState, Mark } from "./types";

type TestOutcome = -1 | 0 | 1;

const oracleCache = new Map<string, TestOutcome>();
let cachedReachableStates: GameState[] | null = null;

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

function getOracleOutcome(state: GameState, botMark: Mark): TestOutcome {
  const key = `${state.board.map((cell) => cell ?? "-").join("")}:${state.currentMark}:${botMark}`;
  const cachedOutcome = oracleCache.get(key);
  if (cachedOutcome !== undefined) {
    return cachedOutcome;
  }

  if (state.status === "won") {
    const outcome = state.winner === botMark ? 1 : -1;
    oracleCache.set(key, outcome);
    return outcome;
  }
  if (state.status === "draw") {
    oracleCache.set(key, 0);
    return 0;
  }

  const outcomes = getLegalMoves(state).flatMap((move) => {
    const result = applyMove(state, move);
    return result.ok ? [getOracleOutcome(result.state, botMark)] : [];
  });
  const outcome =
    state.currentMark === botMark
      ? (Math.max(...outcomes) as TestOutcome)
      : (Math.min(...outcomes) as TestOutcome);
  oracleCache.set(key, outcome);
  return outcome;
}

function getReachableStates(): GameState[] {
  if (cachedReachableStates !== null) {
    return cachedReachableStates;
  }

  const states: GameState[] = [];
  const visited = new Set<string>();
  const visit = (state: GameState) => {
    const key = `${state.board.map((cell) => cell ?? "-").join("")}:${state.currentMark}`;
    if (visited.has(key)) {
      return;
    }
    visited.add(key);
    states.push(state);

    for (const move of getLegalMoves(state)) {
      const result = applyMove(state, move);
      if (result.ok) {
        visit(result.state);
      }
    }
  };

  visit(createInitialGameState());
  cachedReachableStates = states;
  return states;
}

function getForkMoves(state: GameState, mark: Mark): CellIndex[] {
  const turnState = { ...state, currentMark: mark };
  return getLegalMoves(turnState).filter((move) => {
    const result = applyMove(turnState, move);
    if (!result.ok || result.state.status !== "in-progress") {
      return false;
    }

    const winningMoves = getLegalMoves({
      ...result.state,
      currentMark: mark,
    }).filter((winningMove) => {
      const win = applyMove(
        { ...result.state, currentMark: mark },
        winningMove,
      );
      return win.ok && win.state.winner === mark;
    });
    return winningMoves.length >= 2;
  });
}

function getWinningMoves(state: GameState, mark: Mark): CellIndex[] {
  const turnState = { ...state, currentMark: mark };
  return getLegalMoves(turnState).filter((move) => {
    const result = applyMove(turnState, move);
    return result.ok && result.state.winner === mark;
  });
}

function canNeutralizeForkReplies(state: GameState, botMark: Mark): boolean {
  const opponentMark = botMark === "X" ? "O" : "X";
  const forkReplies = getForkMoves(state, opponentMark);
  if (forkReplies.length === 0) {
    return false;
  }

  return forkReplies.every((forkMove) => {
    const afterFork = applyMove(
      { ...state, currentMark: opponentMark },
      forkMove,
    );
    if (!afterFork.ok || afterFork.state.status !== "in-progress") {
      return true;
    }

    return getLegalMoves(afterFork.state).some((botReply) => {
      const afterReply = applyMove(afterFork.state, botReply);
      return (
        afterReply.ok &&
        getOracleOutcome(afterReply.state, botMark) >= 0 &&
        (afterReply.state.status !== "in-progress" ||
          getForkMoves(afterReply.state, opponentMark).length === 0)
      );
    });
  });
}

function getOutcomeAfterMove(
  state: GameState,
  move: CellIndex,
  mark: Mark,
): TestOutcome {
  const result = applyMove(state, move);
  assert.equal(result.ok, true);
  if (!result.ok) {
    return -1;
  }
  return getOracleOutcome(result.state, mark);
}

function assertNoOpponentWin(state: GameState, botMark: Mark): number {
  const opponentMark = botMark === "X" ? "O" : "X";
  if (state.status !== "in-progress") {
    assert.notEqual(state.winner, opponentMark);
    return 1;
  }

  const moves =
    state.currentMark === botMark
      ? [getDifficultMove(state)]
      : getLegalMoves(state);
  let leafCount = 0;

  for (const move of moves) {
    assert.notEqual(move, null);
    if (move === null) {
      continue;
    }
    assert.equal(getLegalMoves(state).includes(move), true);
    const result = applyMove(state, move);
    if (!result.ok) {
      assert.fail(`Move ${move} was rejected: ${result.reason}`);
    }
    leafCount += assertNoOpponentWin(result.state, botMark);
  }

  return leafCount;
}

function findPositionWithOutcomes(
  firstOutcome: TestOutcome,
  secondOutcome: TestOutcome,
): GameState | undefined {
  return getReachableStates().find((state) => {
    const legalMoves = getLegalMoves(state);
    if (legalMoves.length === 0) {
      return false;
    }
    const outcomes = legalMoves.map((move) =>
      getOutcomeAfterMove(state, move, state.currentMark),
    );
    return outcomes.includes(firstOutcome) && outcomes.includes(secondOutcome);
  });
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

test("difficult bot follows tactical priorities and the opening preference", () => {
  assert.equal(getDifficultMove(createInitialGameState()), 4);
  assert.equal(getDifficultMove(playMoves([0])), 4);
  assert.equal(getDifficultMove(playMoves([4])), 0);
  assert.equal(getDifficultMove(playMoves([0, 3, 1, 4])), 2);
  assert.equal(getDifficultMove(playMoves([3, 0, 8, 1])), 2);
});

test("difficult bot uses the only legal move and stops on terminal boards", () => {
  const nearFull = playMoves([0, 1, 2, 4, 3, 5, 7, 6]);
  const won = playMoves([0, 3, 1, 4, 2]);
  const drawn = playMoves([0, 1, 2, 4, 3, 5, 7, 6, 8]);

  assert.equal(getDifficultMove(nearFull), 8);
  assert.equal(getDifficultMove(won), null);
  assert.equal(getDifficultMove(drawn), null);
});

test("difficult bot selects a forced win over a draw and a draw over a loss", () => {
  const forcedWinPosition = findPositionWithOutcomes(1, 0);
  assert.notEqual(forcedWinPosition, undefined);
  if (forcedWinPosition === undefined) {
    return;
  }
  const winningMove = getDifficultMove(forcedWinPosition);
  assert.notEqual(winningMove, null);
  if (winningMove !== null) {
    assert.equal(
      getOutcomeAfterMove(
        forcedWinPosition,
        winningMove,
        forcedWinPosition.currentMark,
      ),
      1,
    );
  }

  const forcedDrawPosition = findPositionWithOutcomes(0, -1);
  assert.notEqual(forcedDrawPosition, undefined);
  if (forcedDrawPosition === undefined) {
    return;
  }
  const drawingMove = getDifficultMove(forcedDrawPosition);
  assert.notEqual(drawingMove, null);
  if (drawingMove !== null) {
    assert.equal(
      getOutcomeAfterMove(
        forcedDrawPosition,
        drawingMove,
        forcedDrawPosition.currentMark,
      ),
      0,
    );
  }
});

test("difficult bot never loses against any legal opponent replies as either mark", () => {
  for (const botMark of ["X", "O"] as const) {
    assert.ok(assertNoOpponentWin(createInitialGameState("X"), botMark) > 0);
  }
});

test("difficult bot chooses a minimax-best move from every reachable position", () => {
  for (const state of getReachableStates()) {
    const legalMoves = getLegalMoves(state);
    if (legalMoves.length === 0) {
      continue;
    }

    const move = getDifficultMove(state);
    assert.notEqual(move, null);
    if (move === null) {
      continue;
    }

    assert.equal(legalMoves.includes(move), true);
    const chosenOutcome = getOutcomeAfterMove(state, move, state.currentMark);
    const bestOutcome = Math.max(
      ...legalMoves.map((candidateMove) =>
        getOutcomeAfterMove(state, candidateMove, state.currentMark),
      ),
    );
    assert.equal(chosenOutcome, bestOutcome);
  }
});

test("difficult bot creates forks when a best-outcome move allows it", () => {
  const state = getReachableStates().find((candidateState) => {
    if (candidateState.status !== "in-progress") {
      return false;
    }
    const botMark = candidateState.currentMark;
    const opponentMark = botMark === "X" ? "O" : "X";
    if (
      getWinningMoves(candidateState, botMark).length > 0 ||
      getWinningMoves(candidateState, opponentMark).length > 0 ||
      getForkMoves(candidateState, opponentMark).length > 0
    ) {
      return false;
    }

    const bestOutcome = Math.max(
      ...getLegalMoves(candidateState).map((move) =>
        getOutcomeAfterMove(candidateState, move, botMark),
      ),
    );
    return getLegalMoves(candidateState).some((move) => {
      if (getOutcomeAfterMove(candidateState, move, botMark) !== bestOutcome) {
        return false;
      }
      const result = applyMove(candidateState, move);
      return result.ok && getWinningMoves(result.state, botMark).length >= 2;
    });
  });

  assert.notEqual(state, undefined);
  if (state !== undefined) {
    const move = getDifficultMove(state);
    assert.notEqual(move, null);
    if (move !== null) {
      const result = applyMove(state, move);
      assert.equal(
        result.ok &&
          getWinningMoves(result.state, state.currentMark).length >= 2,
        true,
      );
    }
  }
});

test("difficult bot prevents available forks when a best-outcome defense exists", () => {
  const state = getReachableStates().find((candidateState) => {
    if (candidateState.status !== "in-progress") {
      return false;
    }
    const botMark = candidateState.currentMark;
    const opponentMark = botMark === "X" ? "O" : "X";
    if (
      getWinningMoves(candidateState, botMark).length > 0 ||
      getWinningMoves(candidateState, opponentMark).length > 0 ||
      getForkMoves(candidateState, opponentMark).length === 0
    ) {
      return false;
    }

    const bestOutcome = Math.max(
      ...getLegalMoves(candidateState).map((move) =>
        getOutcomeAfterMove(candidateState, move, botMark),
      ),
    );
    const bestMoves = getLegalMoves(candidateState).filter(
      (move) =>
        getOutcomeAfterMove(candidateState, move, botMark) === bestOutcome,
    );
    const forkCounts = bestMoves.map((move) => {
      const result = applyMove(candidateState, move);
      return result.ok ? getForkMoves(result.state, opponentMark).length : 0;
    });
    return forkCounts.includes(0) && forkCounts.some((count) => count > 0);
  });

  assert.notEqual(state, undefined);
  if (state !== undefined) {
    const move = getDifficultMove(state);
    assert.notEqual(move, null);
    if (move !== null) {
      const result = applyMove(state, move);
      assert.equal(
        result.ok &&
          getForkMoves(result.state, state.currentMark === "X" ? "O" : "X")
            .length,
        0,
      );
    }
  }
});

test("difficult bot handles positions with multiple opponent fork replies", () => {
  const state = getReachableStates().find(
    (candidateState) =>
      candidateState.status === "in-progress" &&
      getForkMoves(
        candidateState,
        candidateState.currentMark === "X" ? "O" : "X",
      ).length > 1,
  );

  assert.notEqual(state, undefined);
  if (state !== undefined) {
    const move = getDifficultMove(state);
    assert.notEqual(move, null);
    if (move !== null) {
      assert.equal(getLegalMoves(state).includes(move), true);
      assert.equal(
        getOutcomeAfterMove(state, move, state.currentMark),
        Math.max(
          ...getLegalMoves(state).map((candidateMove) =>
            getOutcomeAfterMove(state, candidateMove, state.currentMark),
          ),
        ),
      );
    }
  }
});

test("bot dispatcher selects the requested difficulty", () => {
  const state = playMoves([0, 3, 1, 4]);

  assert.equal(
    getBotMove(state, "easy", () => 0),
    getEasyMove(state, () => 0),
  );
  assert.equal(getBotMove(state, "medium"), getMediumMove(state));
  assert.equal(getBotMove(state, "difficult"), getDifficultMove(state));
});

test("bot session move uses shared session rules and rejects human turns", () => {
  const human = {
    id: "human",
    name: "Human",
    kind: "human",
    mark: "X",
  } as const;
  const bot = {
    id: "bot",
    name: "Computer",
    kind: "bot",
    mark: "O",
  } as const;
  const session = createSessionState([human, bot], "computer", "medium");

  assert.deepEqual(applyBotSessionMove(session), {
    ok: false,
    reason: "not-bot-turn",
  });

  const humanMove = applyMove(session.game, 0);
  assert.equal(humanMove.ok, true);
  if (!humanMove.ok) {
    return;
  }
  const botTurn = {
    ...session,
    game: humanMove.state,
  };
  const botMove = applyBotSessionMove(botTurn);
  assert.equal(botMove.ok, true);
  if (botMove.ok) {
    assert.equal(
      botMove.session.game.board.some((cell) => cell === "O"),
      true,
    );
    assert.equal(botMove.session.game.currentMark, "X");
  }
});

test("difficult bot breaks remaining ties with the lowest cell index", () => {
  const state = getReachableStates().find((candidateState) => {
    if (candidateState.status !== "in-progress") {
      return false;
    }

    const botMark = candidateState.currentMark;
    const opponentMark = botMark === "X" ? "O" : "X";
    if (
      getWinningMoves(candidateState, botMark).length > 0 ||
      getWinningMoves(candidateState, opponentMark).length > 0
    ) {
      return false;
    }

    const bestMoves = getLegalMoves(candidateState).filter(
      (move) =>
        getOutcomeAfterMove(candidateState, move, botMark) ===
        Math.max(
          ...getLegalMoves(candidateState).map((candidateMove) =>
            getOutcomeAfterMove(candidateState, candidateMove, botMark),
          ),
        ),
    );

    return (
      bestMoves.length > 1 &&
      bestMoves.every((move) => ![0, 2, 4, 6, 8].includes(move)) &&
      bestMoves.every((move) => {
        const result = applyMove(candidateState, move);
        return (
          result.ok &&
          getForkMoves(result.state, botMark).length === 0 &&
          getForkMoves(result.state, opponentMark).length === 0
        );
      })
    );
  });

  assert.notEqual(state, undefined);
  if (state !== undefined) {
    const bestMoves = getLegalMoves(state).filter(
      (move) =>
        getOutcomeAfterMove(state, move, state.currentMark) ===
        Math.max(
          ...getLegalMoves(state).map((candidateMove) =>
            getOutcomeAfterMove(state, candidateMove, state.currentMark),
          ),
        ),
    );

    assert.equal(getDifficultMove(state), bestMoves[0]);
  }
});

test("difficult bot chooses a forcing reply against multiple fork threats", () => {
  const state = getReachableStates().find((candidateState) => {
    if (candidateState.status !== "in-progress") {
      return false;
    }
    const botMark = candidateState.currentMark;
    const opponentMark = botMark === "X" ? "O" : "X";
    if (getForkMoves(candidateState, opponentMark).length <= 1) {
      return false;
    }

    const bestOutcome = Math.max(
      ...getLegalMoves(candidateState).map((move) =>
        getOutcomeAfterMove(candidateState, move, botMark),
      ),
    );
    const bestMoves = getLegalMoves(candidateState).filter(
      (move) =>
        getOutcomeAfterMove(candidateState, move, botMark) === bestOutcome,
    );
    const resultingStates = bestMoves.flatMap((move) => {
      const result = applyMove(candidateState, move);
      return result.ok ? [result.state] : [];
    });

    return (
      resultingStates.every(
        (resultingState) =>
          getForkMoves(resultingState, opponentMark).length > 0,
      ) &&
      resultingStates.some(
        (resultingState) =>
          getWinningMoves(resultingState, botMark).length > 0 &&
          canNeutralizeForkReplies(resultingState, botMark),
      )
    );
  });

  assert.notEqual(state, undefined);
  if (state !== undefined) {
    const botMark = state.currentMark;
    const move = getDifficultMove(state);
    assert.notEqual(move, null);
    if (move !== null) {
      const result = applyMove(state, move);
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.ok(getWinningMoves(result.state, botMark).length > 0);
        assert.equal(canNeutralizeForkReplies(result.state, botMark), true);
      }
    }
  }
});
