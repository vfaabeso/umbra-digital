export type SessionRound = {
  roundNumber: number;
  startingPlayerId: string;
  result: { kind: "win"; winnerId: string } | { kind: "draw" };
};

export type SessionSummary = {
  id: string;
  players: readonly [
    {
      id: string;
      name: string;
      kind: "human" | "bot";
      mark: "X" | "O";
    },
    {
      id: string;
      name: string;
      kind: "human" | "bot";
      mark: "X" | "O";
    },
  ];
  mode: "local" | "computer";
  difficulty: "easy" | "medium" | "difficult" | null;
  rounds: readonly SessionRound[];
  score: Record<string, { wins: number; losses: number; draws: number }>;
  startedAt: string;
  completedAt: string;
};

export type StartSessionRequest = {
  ownerId: string;
  players: SessionSummary["players"];
  mode: SessionSummary["mode"];
  difficulty: SessionSummary["difficulty"];
};

export type ValidationResult =
  | { ok: true; value: SessionSummary }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && /^\d{4}-\d{2}-\d{2}T/.test(value);
}

function isValidId(value: unknown): value is string {
  return typeof value === "string" && value.length >= 1 && value.length <= 128;
}

export function isValidOwnerId(value: unknown): value is string {
  return isValidId(value);
}

function validatePlayers(
  value: unknown,
): { ok: true; value: SessionSummary["players"] } | { ok: false; error: string } {
  if (!Array.isArray(value) || value.length !== 2) {
    return {
      ok: false,
      error: "Session must contain exactly two participants.",
    };
  }

  const validatedPlayers: SessionSummary["players"] =
    [] as unknown as SessionSummary["players"];
  const mutablePlayers = validatedPlayers as unknown as Array<
    SessionSummary["players"][number]
  >;

  for (const player of value) {
    if (!isRecord(player))
      return { ok: false, error: "Participant is invalid." };
    if (!isValidId(player.id))
      return { ok: false, error: "Participant id is invalid." };
    if (
      typeof player.name !== "string" ||
      player.name.trim().length < 1 ||
      player.name.trim().length > 24 ||
      /[\u0000-\u001F\u007F]/.test(player.name)
    ) {
      return {
        ok: false,
        error:
          "Participant names must contain 1 to 24 characters and no control characters.",
      };
    }
    if (player.kind !== "human" && player.kind !== "bot") {
      return { ok: false, error: "Participant kind is invalid." };
    }
    if (player.mark !== "X" && player.mark !== "O") {
      return { ok: false, error: "Participant mark is invalid." };
    }
    mutablePlayers.push({
      id: player.id,
      name: player.name.trim(),
      kind: player.kind,
      mark: player.mark,
    });
  }

  const [firstPlayer, secondPlayer] = validatedPlayers;
  if (firstPlayer.id === secondPlayer.id)
    return { ok: false, error: "Participant ids must be different." };
  if (firstPlayer.name.toLowerCase() === secondPlayer.name.toLowerCase())
    return { ok: false, error: "Participant names must be different." };
  if (firstPlayer.mark === secondPlayer.mark)
    return { ok: false, error: "Participants must use different marks." };
  if (firstPlayer.mark !== "X" || secondPlayer.mark !== "O") {
    return {
      ok: false,
      error: "Participant marks must be X for Player 1 and O for Player 2.",
    };
  }
  return { ok: true, value: validatedPlayers };
}

export function validateStartSession(value: unknown):
  | { ok: true; value: StartSessionRequest }
  | { ok: false; error: string } {
  if (!isRecord(value))
    return { ok: false, error: "Request body must be a JSON object." };
  if (!isValidId(value.ownerId)) {
    return { ok: false, error: "Local owner id is invalid." };
  }
  const players = validatePlayers(value.players);
  if (!players.ok) return players;
  const mode = value.mode;
  const difficulty = value.difficulty;
  if (mode !== "local" && mode !== "computer") {
    return { ok: false, error: "Game mode is invalid." };
  }
  if (mode === "local") {
    if (difficulty !== null)
      return { ok: false, error: "Local sessions cannot have a bot difficulty." };
    if (players.value.some((player) => player.kind !== "human")) {
      return { ok: false, error: "Local sessions must have two human participants." };
    }
  } else {
    if (difficulty !== "easy" && difficulty !== "medium" && difficulty !== "difficult") {
      return { ok: false, error: "Computer session difficulty is invalid." };
    }
    if (players.value[0].kind !== "human" || players.value[1].kind !== "bot") {
      return {
        ok: false,
        error: "Computer sessions must contain one human and one bot participant.",
      };
    }
  }
  return {
    ok: true,
    value: {
      ownerId: value.ownerId,
      players: players.value,
      mode,
      difficulty,
    },
  };
}

export function validateMove(value: unknown):
  | { ok: true; value: { index: number; playerId: string } }
  | { ok: false; error: string } {
  if (!isRecord(value))
    return { ok: false, error: "Request body must be a JSON object." };
  if (!Number.isInteger(value.index) || (value.index as number) < 0 || (value.index as number) > 8) {
    return { ok: false, error: "Move index must be an integer from 0 to 8." };
  }
  if (!isValidId(value.playerId)) {
    return { ok: false, error: "Player id is invalid." };
  }
  return { ok: true, value: { index: value.index as number, playerId: value.playerId } };
}

export function validateSession(value: unknown): ValidationResult {
  if (!isRecord(value))
    return { ok: false, error: "Request body must be a JSON object." };

  const id = value.id;
  const players = value.players;
  const mode = value.mode;
  const difficulty = value.difficulty;
  const rounds = value.rounds;
  const score = value.score;
  const startedAt = value.startedAt;
  const completedAt = value.completedAt;

  if (!isValidId(id)) return { ok: false, error: "Session id is invalid." };
  if (!Array.isArray(players) || players.length !== 2) {
    return {
      ok: false,
      error: "Session must contain exactly two participants.",
    };
  }

  const validatedPlayers: SessionSummary["players"] =
    [] as unknown as SessionSummary["players"];
  const mutablePlayers = validatedPlayers as unknown as Array<
    SessionSummary["players"][number]
  >;

  for (const player of players) {
    if (!isRecord(player))
      return { ok: false, error: "Participant is invalid." };
    if (!isValidId(player.id))
      return { ok: false, error: "Participant id is invalid." };
    if (
      typeof player.name !== "string" ||
      player.name.trim().length < 1 ||
      player.name.trim().length > 24 ||
      /[\u0000-\u001F\u007F]/.test(player.name)
    ) {
      return {
        ok: false,
        error:
          "Participant names must contain 1 to 24 characters and no control characters.",
      };
    }
    if (player.kind !== "human" && player.kind !== "bot") {
      return { ok: false, error: "Participant kind is invalid." };
    }
    if (player.mark !== "X" && player.mark !== "O") {
      return { ok: false, error: "Participant mark is invalid." };
    }
    mutablePlayers.push({
      id: player.id,
      name: player.name.trim(),
      kind: player.kind,
      mark: player.mark,
    });
  }

  const [firstPlayer, secondPlayer] = validatedPlayers;
  if (firstPlayer.id === secondPlayer.id) {
    return { ok: false, error: "Participant ids must be different." };
  }
  if (firstPlayer.name.toLowerCase() === secondPlayer.name.toLowerCase()) {
    return { ok: false, error: "Participant names must be different." };
  }
  if (firstPlayer.mark === secondPlayer.mark) {
    return { ok: false, error: "Participants must use different marks." };
  }
  if (firstPlayer.mark !== "X" || secondPlayer.mark !== "O") {
    return {
      ok: false,
      error: "Participant marks must be X for Player 1 and O for Player 2.",
    };
  }

  if (mode !== "local" && mode !== "computer") {
    return { ok: false, error: "Game mode is invalid." };
  }
  if (mode === "local") {
    if (difficulty !== null)
      return {
        ok: false,
        error: "Local sessions cannot have a bot difficulty.",
      };
    if (firstPlayer.kind !== "human" || secondPlayer.kind !== "human") {
      return {
        ok: false,
        error: "Local sessions must have two human participants.",
      };
    }
  } else {
    if (
      difficulty !== "easy" &&
      difficulty !== "medium" &&
      difficulty !== "difficult"
    ) {
      return { ok: false, error: "Computer session difficulty is invalid." };
    }
    if (firstPlayer.kind !== "human" || secondPlayer.kind !== "bot") {
      return {
        ok: false,
        error:
          "Computer sessions must contain one human and one bot participant.",
      };
    }
  }

  if (!Array.isArray(rounds) || rounds.length < 1 || rounds.length > 10000) {
    return {
      ok: false,
      error: "A completed session must contain 1 to 10000 rounds.",
    };
  }

  const validatedRounds: SessionRound[] = [];
  for (let index = 0; index < rounds.length; index += 1) {
    const round = rounds[index];
    if (!isRecord(round))
      return { ok: false, error: `Round ${index + 1} is invalid.` };
    if (round.roundNumber !== index + 1) {
      return {
        ok: false,
        error: "Round numbers must be sequential and start at 1.",
      };
    }

    const startingPlayerId = round.startingPlayerId;
    if (
      startingPlayerId !== validatedPlayers[index % 2].id &&
      startingPlayerId !== validatedPlayers[(index + 1) % 2].id
    ) {
      return {
        ok: false,
        error: `Round ${index + 1} has an unknown starting participant.`,
      };
    }
    const previousStarter =
      index > 0 ? validatedRounds[index - 1].startingPlayerId : null;
    if (previousStarter !== null && startingPlayerId === previousStarter) {
      return {
        ok: false,
        error: "Starting participants must alternate after every round.",
      };
    }

    const result = round.result;
    if (!isRecord(result))
      return { ok: false, error: `Round ${index + 1} has an invalid result.` };
    if (result.kind === "draw") {
      validatedRounds.push({
        roundNumber: index + 1,
        startingPlayerId,
        result: { kind: "draw" },
      });
    } else if (result.kind === "win") {
      if (
        result.winnerId !== firstPlayer.id &&
        result.winnerId !== secondPlayer.id
      ) {
        return {
          ok: false,
          error: `Round ${index + 1} has an unknown winner.`,
        };
      }
      validatedRounds.push({
        roundNumber: index + 1,
        startingPlayerId,
        result: { kind: "win", winnerId: result.winnerId },
      });
    } else {
      return {
        ok: false,
        error: `Round ${index + 1} has an invalid result kind.`,
      };
    }
  }

  const computedScore: Record<
    string,
    { wins: number; losses: number; draws: number }
  > = {
    [firstPlayer.id]: { wins: 0, losses: 0, draws: 0 },
    [secondPlayer.id]: { wins: 0, losses: 0, draws: 0 },
  };

  for (const round of validatedRounds) {
    if (round.result.kind === "draw") {
      computedScore[firstPlayer.id].draws += 1;
      computedScore[secondPlayer.id].draws += 1;
    } else {
      const winnerId = round.result.winnerId;
      const loserId =
        winnerId === firstPlayer.id ? secondPlayer.id : firstPlayer.id;
      computedScore[winnerId].wins += 1;
      computedScore[loserId].losses += 1;
    }
  }

  if (!isRecord(score) || Object.keys(score).length !== 2) {
    return { ok: false, error: "Session totals are invalid." };
  }
  for (const player of validatedPlayers) {
    const submitted = score[player.id];
    if (!isRecord(submitted)) {
      return { ok: false, error: "Session totals are invalid." };
    }

    const submittedScore = submitted as unknown as {
      wins: number;
      losses: number;
      draws: number;
    };
    for (const field of ["wins", "losses", "draws"] as const) {
      if (
        !Number.isInteger(submittedScore[field]) ||
        submittedScore[field] < 0
      ) {
        return {
          ok: false,
          error: "Session totals must be non-negative integers.",
        };
      }
    }

    if (
      submittedScore.wins !== computedScore[player.id].wins ||
      submittedScore.losses !== computedScore[player.id].losses ||
      submittedScore.draws !== computedScore[player.id].draws
    ) {
      return {
        ok: false,
        error: "Session totals do not match the round results.",
      };
    }
  }

  if (!isValidDate(startedAt) || !isValidDate(completedAt)) {
    return { ok: false, error: "Session timestamps are invalid." };
  }
  if (new Date(completedAt).getTime() < new Date(startedAt).getTime()) {
    return {
      ok: false,
      error: "Completion time cannot be before the start time.",
    };
  }

  return {
    ok: true,
    value: {
      id,
      players: validatedPlayers,
      mode,
      difficulty,
      rounds: validatedRounds,
      score: computedScore,
      startedAt,
      completedAt,
    },
  };
}
