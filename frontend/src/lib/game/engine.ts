import type {
  Board,
  BotDifficulty,
  Cell,
  CellIndex,
  GameMode,
  GameState,
  Mark,
  Player,
  PlayerScore,
  RoundSummary,
  SessionScore,
  SessionState,
  WinningLine,
} from "./types";

export const WINNING_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
] as const satisfies readonly WinningLine[];

export type MoveRejectionReason =
  | "invalid-index"
  | "cell-occupied"
  | "round-complete"
  | "not-bot-turn"
  | "difficulty-missing";

export type MoveResult =
  | { ok: true; state: GameState }
  | { ok: false; reason: MoveRejectionReason };

export type SessionMoveResult =
  | { ok: true; session: SessionState }
  | { ok: false; reason: MoveRejectionReason };

export type ContinueResult =
  | { ok: true; session: SessionState }
  | { ok: false; reason: "round-in-progress" };

function otherMark(mark: Mark): Mark {
  return mark === "X" ? "O" : "X";
}

function emptyScore(): PlayerScore {
  return { wins: 0, losses: 0, draws: 0 };
}

export function createInitialGameState(startingMark: Mark = "X"): GameState {
  return {
    board: [null, null, null, null, null, null, null, null, null],
    currentMark: startingMark,
    status: "in-progress",
    winner: null,
    winningLine: null,
  };
}

export function findWinningLine(board: Board): WinningLine | null {
  for (const line of WINNING_LINES) {
    const [first, second, third] = line;
    const mark = board[first];

    if (mark !== null && mark === board[second] && mark === board[third]) {
      return line;
    }
  }

  return null;
}

export function getLegalMoves(state: GameState): CellIndex[] {
  if (state.status !== "in-progress") {
    return [];
  }

  return state.board.flatMap((cell, index) =>
    cell === null ? [index as CellIndex] : [],
  );
}

export function applyMove(state: GameState, index: number): MoveResult {
  if (state.status !== "in-progress") {
    return { ok: false, reason: "round-complete" };
  }

  if (!Number.isInteger(index) || index < 0 || index > 8) {
    return { ok: false, reason: "invalid-index" };
  }

  if (state.board[index] !== null) {
    return { ok: false, reason: "cell-occupied" };
  }

  const nextBoard: [Cell, Cell, Cell, Cell, Cell, Cell, Cell, Cell, Cell] = [
    ...state.board,
  ];
  nextBoard[index] = state.currentMark;

  const winningLine = findWinningLine(nextBoard);
  const winner = winningLine === null ? null : state.currentMark;
  const status =
    winner !== null
      ? "won"
      : nextBoard.every((cell) => cell !== null)
        ? "draw"
        : "in-progress";

  return {
    ok: true,
    state: {
      board: nextBoard,
      currentMark: otherMark(state.currentMark),
      status,
      winner,
      winningLine,
    },
  };
}

export function createSessionState(
  players: readonly [Player, Player],
  mode: GameMode,
  difficulty: BotDifficulty | null = null,
): SessionState {
  const [startingPlayer, secondPlayer] = players;

  if (startingPlayer.id === secondPlayer.id) {
    throw new Error("Session players must have different IDs.");
  }

  if (startingPlayer.mark === secondPlayer.mark) {
    throw new Error("Session players must have different marks.");
  }

  const score: SessionScore = {
    [startingPlayer.id]: emptyScore(),
    [secondPlayer.id]: emptyScore(),
  };

  return {
    players,
    mode,
    difficulty: mode === "computer" ? difficulty : null,
    game: createInitialGameState(startingPlayer.mark),
    currentRoundNumber: 1,
    startingPlayerId: startingPlayer.id,
    rounds: [],
    score,
  };
}

function updateScore(
  score: SessionScore,
  players: readonly [Player, Player],
  winnerId: string | null,
): SessionScore {
  const nextScore: SessionScore = {
    [players[0].id]: { ...score[players[0].id] },
    [players[1].id]: { ...score[players[1].id] },
  };

  if (winnerId === null) {
    nextScore[players[0].id].draws += 1;
    nextScore[players[1].id].draws += 1;
    return nextScore;
  }

  const loser = players.find((player) => player.id !== winnerId);
  if (loser === undefined) {
    throw new Error("Winner must be one of the session players.");
  }

  nextScore[winnerId].wins += 1;
  nextScore[loser.id].losses += 1;
  return nextScore;
}

export function applySessionMove(
  session: SessionState,
  index: number,
): SessionMoveResult {
  const move = applyMove(session.game, index);
  if (!move.ok) {
    return move;
  }

  if (move.state.status === "in-progress") {
    return { ok: true, session: { ...session, game: move.state } };
  }

  const winner =
    move.state.winner === null
      ? null
      : session.players.find((player) => player.mark === move.state.winner);

  if (winner === undefined) {
    throw new Error("Winning mark must belong to a session player.");
  }

  const result: RoundSummary["result"] =
    winner === null ? { kind: "draw" } : { kind: "win", winnerId: winner.id };
  const round: RoundSummary = {
    roundNumber: session.currentRoundNumber,
    startingPlayerId: session.startingPlayerId,
    result,
  };

  return {
    ok: true,
    session: {
      ...session,
      game: move.state,
      rounds: [...session.rounds, round],
      score: updateScore(session.score, session.players, winner?.id ?? null),
    },
  };
}

export function continueSession(session: SessionState): ContinueResult {
  if (session.game.status === "in-progress") {
    return { ok: false, reason: "round-in-progress" };
  }

  const nextStarter = session.players.find(
    (player) => player.id !== session.startingPlayerId,
  );
  if (nextStarter === undefined) {
    throw new Error("Starting player must be one of the session players.");
  }

  return {
    ok: true,
    session: {
      ...session,
      game: createInitialGameState(nextStarter.mark),
      currentRoundNumber: session.currentRoundNumber + 1,
      startingPlayerId: nextStarter.id,
    },
  };
}
