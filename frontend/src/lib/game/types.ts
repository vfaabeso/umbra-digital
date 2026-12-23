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
export type PlayerId = string;

export type Player = {
  id: PlayerId;
  name: string;
  kind: "human" | "bot";
  mark: Mark;
};

export type GameStatus = "in-progress" | "won" | "draw";

export type GameState = {
  board: Board;
  currentMark: Mark;
  status: GameStatus;
  winner: Mark | null;
  winningLine: WinningLine | null;
};

export type RoundSummary = {
  roundNumber: number;
  startingPlayerId: PlayerId;
  result:
    | { kind: "win"; winnerId: PlayerId }
    | { kind: "draw" };
};

export type PlayerScore = {
  wins: number;
  losses: number;
  draws: number;
};

export type SessionScore = Record<PlayerId, PlayerScore>;

export type SessionSummary = {
  id: string;
  players: readonly [Player, Player];
  mode: GameMode;
  difficulty: BotDifficulty | null;
  rounds: readonly RoundSummary[];
  score: SessionScore;
  startedAt: string;
  completedAt: string;
};

export type SessionState = {
  players: readonly [Player, Player];
  mode: GameMode;
  difficulty: BotDifficulty | null;
  game: GameState;
  currentRoundNumber: number;
  startingPlayerId: PlayerId;
  rounds: readonly RoundSummary[];
  score: SessionScore;
};

export type PersistedSession = SessionState & {
  id: string;
  status: "in-progress" | "completed";
  startedAt: string;
  updatedAt: string;
  completedAt: string | null;
};

export type SessionListItem = Omit<SessionSummary, "completedAt"> & {
  status: "in-progress" | "completed";
  updatedAt: string;
  completedAt: string | null;
};
