import { getLegalMoves } from "./engine";
import type { CellIndex, GameState } from "./types";

export function getEasyMove(
  state: GameState,
  random: () => number = Math.random,
): CellIndex | null {
  const legalMoves = getLegalMoves(state);

  if (legalMoves.length === 0) {
    return null;
  }

  const randomValue = random();
  const normalizedIndex = Math.min(
    legalMoves.length - 1,
    Math.max(0, Math.floor(randomValue * legalMoves.length)),
  );

  return legalMoves[normalizedIndex];
}
