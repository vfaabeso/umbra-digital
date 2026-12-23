export type Mark = "X" | "O";
export type Cell = Mark | null;
export type CellIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type WinningLine = readonly [CellIndex, CellIndex, CellIndex];
export type Board = readonly [
  Cell,
  Cell,
  Cell,
  Cell,
  Cell,
  Cell,
  Cell,
  Cell,
  Cell,
];

export type GameMode = "local" | "computer";
export type BotDifficulty = "easy" | "medium" | "difficult";
export type Player = {
  id: string;
  name: string;
  kind: "human" | "bot";
  mark: Mark;
};
export type GameState = {
  board: Board;
  currentMark: Mark;
  status: "in-progress" | "won" | "draw";
  winner: Mark | null;
  winningLine: WinningLine | null;
};
export type RoundSummary = {
  roundNumber: number;
  startingPlayerId: string;
  result: { kind: "win"; winnerId: string } | { kind: "draw" };
};
export type PlayerScore = { wins: number; losses: number; draws: number };
export type SessionScore = Record<string, PlayerScore>;
export type SessionState = {
  players: readonly [Player, Player];
  mode: GameMode;
  difficulty: BotDifficulty | null;
  game: GameState;
  currentRoundNumber: number;
  startingPlayerId: string;
  rounds: readonly RoundSummary[];
  score: SessionScore;
};
export type SessionRecord = SessionState & {
  id: string;
  status: "in-progress" | "completed";
  startedAt: string;
  updatedAt: string;
  completedAt: string | null;
};

export type SessionListItem = {
  id: string;
  players: readonly [Player, Player];
  mode: GameMode;
  difficulty: BotDifficulty | null;
  rounds: readonly RoundSummary[];
  score: SessionScore;
  startedAt: string;
  updatedAt: string;
  completedAt: string | null;
  status: "in-progress" | "completed";
};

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

function otherMark(mark: Mark): Mark {
  return mark === "X" ? "O" : "X";
}

function emptyScore(): PlayerScore {
  return { wins: 0, losses: 0, draws: 0 };
}

export function createInitialGameState(startingMark: Mark): GameState {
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

export function createSessionState(
  players: readonly [Player, Player],
  mode: GameMode,
  difficulty: BotDifficulty | null,
): SessionState {
  return {
    players,
    mode,
    difficulty: mode === "computer" ? difficulty : null,
    game: createInitialGameState(players[0].mark),
    currentRoundNumber: 1,
    startingPlayerId: players[0].id,
    rounds: [],
    score: {
      [players[0].id]: emptyScore(),
      [players[1].id]: emptyScore(),
    },
  };
}

function updateScore(
  score: SessionScore,
  players: readonly [Player, Player],
  winnerId: string | null,
): SessionScore {
  const next: SessionScore = {
    [players[0].id]: { ...score[players[0].id] },
    [players[1].id]: { ...score[players[1].id] },
  };
  if (winnerId === null) {
    next[players[0].id].draws += 1;
    next[players[1].id].draws += 1;
    return next;
  }
  const loser = players.find((player) => player.id !== winnerId);
  if (!loser) throw new Error("Winner must be one of the session players.");
  next[winnerId].wins += 1;
  next[loser.id].losses += 1;
  return next;
}

export type MoveResult =
  | { ok: true; session: SessionState }
  | { ok: false; reason: string };

export function applySessionMove(
  session: SessionState,
  index: number,
): MoveResult {
  if (session.game.status !== "in-progress") {
    return { ok: false, reason: "round-complete" };
  }
  if (!Number.isInteger(index) || index < 0 || index > 8) {
    return { ok: false, reason: "invalid-index" };
  }
  if (session.game.board[index] !== null) {
    return { ok: false, reason: "cell-occupied" };
  }

  const board: [Cell, Cell, Cell, Cell, Cell, Cell, Cell, Cell, Cell] = [
    ...session.game.board,
  ];
  board[index] = session.game.currentMark;
  const winningLine = findWinningLine(board);
  const winner = winningLine ? session.game.currentMark : null;
  const status = winner
    ? "won"
    : board.every((cell) => cell !== null)
      ? "draw"
      : "in-progress";
  const game: GameState = {
    board,
    currentMark: otherMark(session.game.currentMark),
    status,
    winner,
    winningLine,
  };
  if (status === "in-progress") return { ok: true, session: { ...session, game } };

  const winningPlayer = winner
    ? session.players.find((player) => player.mark === winner)
    : null;
  if (winner && !winningPlayer) {
    throw new Error("Winning mark must belong to a session player.");
  }
  const round: RoundSummary = {
    roundNumber: session.currentRoundNumber,
    startingPlayerId: session.startingPlayerId,
    result: winningPlayer
      ? { kind: "win", winnerId: winningPlayer.id }
      : { kind: "draw" },
  };
  return {
    ok: true,
    session: {
      ...session,
      game,
      rounds: [...session.rounds, round],
      score: updateScore(session.score, session.players, winningPlayer?.id ?? null),
    },
  };
}

export function continueSession(session: SessionState): MoveResult {
  if (session.game.status === "in-progress") {
    return { ok: false, reason: "round-in-progress" };
  }
  const nextStarter = session.players.find(
    (player) => player.id !== session.startingPlayerId,
  );
  if (!nextStarter) throw new Error("Starting player must be one of the session players.");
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
