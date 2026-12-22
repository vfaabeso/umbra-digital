import { applyMove, getLegalMoves } from "./engine";
import type { CellIndex, GameState } from "./types";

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
