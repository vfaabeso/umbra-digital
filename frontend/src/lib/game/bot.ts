import { applyMove, applySessionMove, getLegalMoves } from "./engine";
import type { SessionMoveResult } from "./engine";
import type {
  BotDifficulty,
  CellIndex,
  GameState,
  SessionState,
} from "./types";

function otherMark(mark: "X" | "O"): "X" | "O" {
  return mark === "X" ? "O" : "X";
}

function selectRandomMove(
  moves: readonly CellIndex[],
  random: () => number,
): CellIndex | null {
  if (moves.length === 0) {
    return null;
  }

  const randomValue = random();
  const moveIndex = Math.min(
    moves.length - 1,
    Math.max(0, Math.floor(randomValue * moves.length)),
  );

  return moves[moveIndex];
}

function getWinningMoves(state: GameState, mark: "X" | "O"): CellIndex[] {
  const turnState = { ...state, currentMark: mark };

  return getLegalMoves(turnState).filter((index) => {
    const result = applyMove(turnState, index);
    return result.ok && result.state.winner === mark;
  });
}

export function getEasyMove(
  state: GameState,
  random: () => number = Math.random,
): CellIndex | null {
  return selectRandomMove(getLegalMoves(state), random);
}

export function getMediumMove(
  state: GameState,
  random: () => number = Math.random,
): CellIndex | null {
  const legalMoves = getLegalMoves(state);
  if (legalMoves.length === 0) {
    return null;
  }

  const winningMoves = getWinningMoves(state, state.currentMark);
  if (winningMoves.length > 0) {
    return selectRandomMove(winningMoves, random);
  }

  const opponentMark = otherMark(state.currentMark);
  const opponentWinningMoves = getWinningMoves(state, opponentMark);
  if (opponentWinningMoves.length > 0) {
    const movesByRemainingThreats = legalMoves.map((move) => {
      const result = applyMove(state, move);
      if (!result.ok) {
        return { move, remainingThreats: Number.POSITIVE_INFINITY };
      }

      return {
        move,
        remainingThreats: getWinningMoves(result.state, opponentMark).length,
      };
    });
    const fewestThreats = Math.min(
      ...movesByRemainingThreats.map(
        ({ remainingThreats }) => remainingThreats,
      ),
    );

    return selectRandomMove(
      movesByRemainingThreats
        .filter(({ remainingThreats }) => remainingThreats === fewestThreats)
        .map(({ move }) => move),
      random,
    );
  }

  const occupiedCells = state.board.filter((cell) => cell !== null).length;
  if (occupiedCells === 1) {
    const opponentFirstMove = state.board.findIndex((cell) => cell !== null);
    if ([0, 2, 6, 8].includes(opponentFirstMove) && legalMoves.includes(4)) {
      return 4;
    }

    if (opponentFirstMove === 4) {
      return selectRandomMove(
        legalMoves.filter((move) => [0, 2, 6, 8].includes(move)),
        random,
      );
    }
  }

  if (legalMoves.includes(4)) {
    return 4;
  }

  const corners = legalMoves.filter((move) => [0, 2, 6, 8].includes(move));
  if (corners.length > 0) {
    return selectRandomMove(corners, random);
  }

  return selectRandomMove(legalMoves, random);
}

type Outcome = -1 | 0 | 1;

const minimaxCache = new Map<string, Outcome>();

function getMinimaxOutcome(state: GameState, botMark: "X" | "O"): Outcome {
  const cacheKey = `${state.board.map((cell) => cell ?? "-").join("")}:${state.currentMark}:${botMark}`;
  const cachedOutcome = minimaxCache.get(cacheKey);
  if (cachedOutcome !== undefined) {
    return cachedOutcome;
  }

  if (state.status === "won") {
    const outcome = state.winner === botMark ? 1 : -1;
    minimaxCache.set(cacheKey, outcome);
    return outcome;
  }

  if (state.status === "draw") {
    minimaxCache.set(cacheKey, 0);
    return 0;
  }

  const outcomes = getLegalMoves(state).map((move) => {
    const result = applyMove(state, move);
    return result.ok ? getMinimaxOutcome(result.state, botMark) : -1;
  });

  const outcome =
    outcomes.length === 0
      ? 0
      : state.currentMark === botMark
        ? (Math.max(...outcomes) as Outcome)
        : (Math.min(...outcomes) as Outcome);
  minimaxCache.set(cacheKey, outcome);
  return outcome;
}

function createsFork(state: GameState, botMark: "X" | "O"): boolean {
  return getWinningMoves(state, botMark).length >= 2;
}

function getForkMoves(state: GameState, mark: "X" | "O"): CellIndex[] {
  const turnState = { ...state, currentMark: mark };

  return getLegalMoves(turnState).filter((move) => {
    const result = applyMove(turnState, move);
    return (
      result.ok &&
      result.state.status === "in-progress" &&
      createsFork(result.state, mark)
    );
  });
}

function getResultingState(
  state: GameState,
  move: CellIndex,
): GameState | null {
  const result = applyMove(state, move);
  return result.ok ? result.state : null;
}

function canNeutralizeForkReplies(
  state: GameState,
  botMark: "X" | "O",
  opponentMark: "X" | "O",
): boolean {
  const forkReplies = getForkMoves(state, opponentMark);
  if (forkReplies.length === 0) {
    return false;
  }

  return forkReplies.every((forkMove) => {
    const afterFork = getResultingState(
      { ...state, currentMark: opponentMark },
      forkMove,
    );
    if (afterFork === null || afterFork.status !== "in-progress") {
      return true;
    }

    return getLegalMoves(afterFork).some((botReply) => {
      const afterReply = getResultingState(afterFork, botReply);
      return (
        afterReply !== null &&
        getMinimaxOutcome(afterReply, botMark) >= 0 &&
        (afterReply.status !== "in-progress" ||
          getForkMoves(afterReply, opponentMark).length === 0)
      );
    });
  });
}

export function getDifficultMove(state: GameState): CellIndex | null {
  const legalMoves = getLegalMoves(state);
  if (legalMoves.length === 0) {
    return null;
  }

  const botMark = state.currentMark;
  const opponentMark = otherMark(botMark);
  const scoredMoves = legalMoves.map((move) => {
    const result = applyMove(state, move);
    return {
      move,
      outcome: result.ok
        ? getMinimaxOutcome(result.state, botMark)
        : (-1 as Outcome),
    };
  });
  const bestOutcome = Math.max(...scoredMoves.map(({ outcome }) => outcome));
  let candidates = scoredMoves
    .filter(({ outcome }) => outcome === bestOutcome)
    .map(({ move }) => move);

  const immediateWins = candidates.filter((move) => {
    const result = applyMove(state, move);
    return result.ok && result.state.winner === botMark;
  });
  if (immediateWins.length > 0) {
    return immediateWins[0];
  }

  const opponentWinningMoves = getWinningMoves(state, opponentMark);
  if (opponentWinningMoves.length > 0) {
    const completeBlocks = candidates.filter((move) => {
      const result = applyMove(state, move);
      return (
        result.ok && getWinningMoves(result.state, opponentMark).length === 0
      );
    });

    if (completeBlocks.length > 0) {
      candidates = completeBlocks;
    } else {
      const fewestThreats = Math.min(
        ...candidates.map((move) => {
          const result = applyMove(state, move);
          return result.ok
            ? getWinningMoves(result.state, opponentMark).length
            : Number.POSITIVE_INFINITY;
        }),
      );
      candidates = candidates.filter((move) => {
        const result = applyMove(state, move);
        return (
          result.ok &&
          getWinningMoves(result.state, opponentMark).length === fewestThreats
        );
      });
    }
  }

  const forkMoves = candidates.filter((move) => {
    const result = applyMove(state, move);
    return result.ok && createsFork(result.state, botMark);
  });
  if (forkMoves.length > 0) {
    return forkMoves[0];
  }

  const existingForkReplies = getForkMoves(state, opponentMark);
  const candidatesWithForkReplies = candidates.flatMap((move) => {
    const result = getResultingState(state, move);
    return result === null
      ? []
      : [{ move, state: result, replies: getForkMoves(result, opponentMark) }];
  });
  const hasForkThreat =
    existingForkReplies.length > 0 ||
    candidatesWithForkReplies.some(({ replies }) => replies.length > 0);
  const forkPreventions = hasForkThreat
    ? candidatesWithForkReplies
        .filter(({ replies }) => replies.length === 0)
        .map(({ move }) => move)
    : [];
  if (forkPreventions.length > 0) {
    return forkPreventions[0];
  }

  if (existingForkReplies.length > 1) {
    const forcingDefenses = candidatesWithForkReplies.filter(
      ({ move, state: nextState }) => {
        const createsImmediateThreat =
          getWinningMoves(nextState, botMark).length > 0;
        return (
          createsImmediateThreat &&
          canNeutralizeForkReplies(nextState, botMark, opponentMark)
        );
      },
    );
    if (forcingDefenses.length > 0) {
      return forcingDefenses[0].move;
    }

    const fewestForkReplies = Math.min(
      ...candidatesWithForkReplies.map(({ replies }) => replies.length),
    );
    const fewerForkReplies = candidatesWithForkReplies.filter(
      ({ replies }) => replies.length === fewestForkReplies,
    );
    const mostWinningThreats = Math.max(
      ...fewerForkReplies.map(
        ({ state: nextState }) => getWinningMoves(nextState, botMark).length,
      ),
    );
    const bestMultipleThreatResponse = fewerForkReplies.find(
      ({ state: nextState }) =>
        getWinningMoves(nextState, botMark).length === mostWinningThreats,
    );
    if (bestMultipleThreatResponse !== undefined) {
      return bestMultipleThreatResponse.move;
    }
  }

  const occupiedCount = state.board.filter((cell) => cell !== null).length;
  if (occupiedCount === 1) {
    const firstMove = state.board.findIndex((cell) => cell !== null);
    if ([0, 2, 6, 8].includes(firstMove) && candidates.includes(4)) {
      return 4;
    }

    if (firstMove === 4) {
      const corners = candidates.filter((move) => [0, 2, 6, 8].includes(move));
      if (corners.length > 0) {
        return corners[0];
      }
    }
  }

  if (candidates.includes(4)) {
    return 4;
  }

  const opponentCorners = state.board.flatMap((mark, index) =>
    mark === opponentMark && [0, 2, 6, 8].includes(index)
      ? [index as CellIndex]
      : [],
  );
  const oppositeCorners: Partial<Record<CellIndex, CellIndex>> = {
    0: 8,
    2: 6,
    6: 2,
    8: 0,
  };
  const oppositeMoves = opponentCorners.flatMap((corner) => {
    const opposite = oppositeCorners[corner];
    return opposite !== undefined && candidates.includes(opposite)
      ? [opposite]
      : [];
  });
  if (oppositeMoves.length > 0) {
    return oppositeMoves[0];
  }

  const corners = candidates.filter((move) => [0, 2, 6, 8].includes(move));
  if (corners.length > 0) {
    return corners[0];
  }

  return candidates[0];
}

export function getBotMove(
  state: GameState,
  difficulty: BotDifficulty,
  random: () => number = Math.random,
): CellIndex | null {
  if (difficulty === "easy") {
    return getEasyMove(state, random);
  }

  if (difficulty === "medium") {
    return getMediumMove(state, random);
  }

  return getDifficultMove(state);
}

export function applyBotSessionMove(session: SessionState): SessionMoveResult {
  const bot = session.players.find(
    (player) =>
      player.kind === "bot" && player.mark === session.game.currentMark,
  );

  if (bot === undefined) {
    return {
      ok: false,
      reason: "not-bot-turn",
    };
  }

  if (session.difficulty === null) {
    return {
      ok: false,
      reason: "difficulty-missing",
    };
  }

  const move = getBotMove(session.game, session.difficulty);
  if (move === null) {
    return {
      ok: false,
      reason: "round-complete",
    };
  }

  return applySessionMove(session, move);
}
