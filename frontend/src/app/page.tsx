"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { applyBotSessionMove } from "@/lib/game/bot";
import type {
  BotDifficulty,
  GameMode,
  Player,
  PersistedSession,
  SessionListItem,
  SessionSummary,
} from "@/lib/game/types";

const ACTIVE_SESSION_KEY = "umbra-tic-tac-toe-active-session";
const LOCAL_ID_KEY = "umbra-tic-tac-toe-local-id";

type View = "home" | "setup" | "game";

function getApiUrl(): string | null {
  const value = process.env.NEXT_PUBLIC_API_URL?.trim();
  return value ? value.replace(/\/$/, "") : null;
}

function getLocalId(): string {
  const existing = window.localStorage.getItem(LOCAL_ID_KEY);
  if (existing) return existing;

  const localId = crypto.randomUUID();
  window.localStorage.setItem(LOCAL_ID_KEY, localId);
  return localId;
}

function getScopedApiUrl(apiUrl: string, path: string): string {
  const separator = path.includes("?") ? "&" : "?";
  return `${apiUrl}${path}${separator}localId=${encodeURIComponent(getLocalId())}`;
}

async function readApiError(response: Response, fallback: string): Promise<Error> {
  const data = (await response.json().catch(() => null)) as {
    error?: unknown;
  } | null;
  return new Error(typeof data?.error === "string" ? data.error : fallback);
}

function toListItem(session: PersistedSession | SessionSummary): SessionListItem {
  return {
    id: session.id,
    players: session.players,
    mode: session.mode,
    difficulty: session.difficulty,
    rounds: session.rounds,
    score: session.score,
    startedAt: session.startedAt,
    updatedAt: "updatedAt" in session ? session.updatedAt : session.completedAt,
    completedAt: session.completedAt,
    status: "status" in session ? session.status : "completed",
  };
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(value));
}

function getWinningLineDescription(winningLine: readonly number[] | null) {
  if (!winningLine) return "";
  if (winningLine.every((index, position) => index === position * 3))
    return "Winning line: left column.";
  if (winningLine.every((index, position) => index === 1 + position * 3))
    return "Winning line: middle column.";
  if (winningLine.every((index, position) => index === 2 + position * 3))
    return "Winning line: right column.";
  if (winningLine.every((index, position) => index === position))
    return "Winning line: top row.";
  if (winningLine.every((index, position) => index === 3 + position))
    return "Winning line: middle row.";
  if (winningLine.every((index, position) => index === 6 + position))
    return "Winning line: bottom row.";
  if (winningLine.every((index, position) => index === position * 4))
    return "Winning line: diagonal, top left to bottom right.";
  if (winningLine.every((index, position) => index === 2 + position * 2))
    return "Winning line: diagonal, top right to bottom left.";
  return "Winning line.";
}

function getRoundResultDescription(
  item: Pick<SessionSummary, "players">,
  round: SessionSummary["rounds"][number],
) {
  const startingPlayer = item.players.find(
    (player) => player.id === round.startingPlayerId,
  );
  if (round.result.kind === "draw") {
    return `Draw · started by ${startingPlayer?.name ?? "Unknown player"}`;
  }
  const roundResult = round.result;
  const winner = item.players.find(
    (player) => player.id === roundResult.winnerId,
  );
  return `${winner?.name ?? "Unknown player"} wins · started by ${startingPlayer?.name ?? "Unknown player"}`;
}

export default function Home() {
  const [view, setView] = useState<View>("home");
  const [history, setHistory] = useState<SessionListItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState("");
  const [mode, setMode] = useState<GameMode>("local");
  const [playerOneName, setPlayerOneName] = useState("");
  const [playerTwoName, setPlayerTwoName] = useState("");
  const [difficulty, setDifficulty] = useState<BotDifficulty>("medium");
  const [setupErrors, setSetupErrors] = useState<Record<string, string>>({});
  const [session, setSession] = useState<PersistedSession | null>(null);
  const [saveStatus, setSaveStatus] = useState<
    "idle" | "saving" | "error" | "saved"
  >("idle");
  const [saveError, setSaveError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [setupAnnouncement, setSetupAnnouncement] = useState("");
  const [selectedSession, setSelectedSession] =
    useState<SessionListItem | null>(null);
  const [deleteCandidate, setDeleteCandidate] =
    useState<SessionListItem | null>(null);
  const previousViewRef = useRef<View>("home");
  const homeTitleRef = useRef<HTMLHeadingElement>(null);
  const setupTitleRef = useRef<HTMLHeadingElement>(null);
  const turnStatusRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const summaryDialogRef = useRef<HTMLDivElement>(null);
  const summaryCloseRef = useRef<HTMLButtonElement>(null);
  const deleteCancelRef = useRef<HTMLButtonElement>(null);
  const historyTriggerRef = useRef<HTMLButtonElement | null>(null);
  const pendingBotAnnouncementRef = useRef("");
  const botMoveInFlightRef = useRef(false);
  const moveInFlightRef = useRef(false);

  useEffect(() => {
    const apiUrl = getApiUrl();
    if (!apiUrl) {
      window.requestAnimationFrame(() => {
        setHistoryError("The API URL is not configured.");
        setHistoryLoading(false);
      });
      return;
    }

    void Promise.all([
      fetch(getScopedApiUrl(apiUrl, "/sessions")),
      Promise.resolve(window.localStorage.getItem(ACTIVE_SESSION_KEY)),
    ])
      .then(async ([historyResponse, activeSessionId]) => {
        if (!historyResponse.ok) {
          throw await readApiError(historyResponse, "Could not load saved sessions.");
        }
        const historyData = (await historyResponse.json()) as {
          sessions?: SessionListItem[];
        };
        if (Array.isArray(historyData.sessions)) setHistory(historyData.sessions);

        if (activeSessionId) {
          const activeResponse = await fetch(
            getScopedApiUrl(apiUrl, `/sessions/${encodeURIComponent(activeSessionId)}`),
          );
          if (activeResponse.ok) {
            const activeData = (await activeResponse.json()) as {
              session?: PersistedSession;
            };
            if (activeData.session?.status === "in-progress") {
              setSession(activeData.session);
              setView("game");
            } else {
              window.localStorage.removeItem(ACTIVE_SESSION_KEY);
            }
          } else if (activeResponse.status === 404) {
            window.localStorage.removeItem(ACTIVE_SESSION_KEY);
          }
        }
      })
      .catch((error: unknown) => {
        setHistoryError(
          error instanceof Error
            ? error.message
            : "Could not load session history.",
        );
      })
      .finally(() => setHistoryLoading(false));
  }, []);

  const currentPlayer = useMemo(() => {
    if (!session) return null;
    return (
      session.players.find(
        (player) => player.mark === session.game.currentMark,
      ) ?? null
    );
  }, [session]);

  useEffect(() => {
    if (!session || session.mode !== "computer") return;
    const bot = session.players.find(
      (player) =>
        player.kind === "bot" && player.mark === session.game.currentMark,
    );
    if (!bot || session.game.status !== "in-progress") return;

    if (botMoveInFlightRef.current) return;
    const timer = window.setTimeout(async () => {
      if (botMoveInFlightRef.current) return;
      const apiUrl = getApiUrl();
      const move = applyBotSessionMove(session);
      if (!apiUrl || !move.ok) return;
      const movedIndex = move.session.game.board.findIndex(
        (cell, index) => cell !== session.game.board[index],
      );
      if (movedIndex < 0) return;
      botMoveInFlightRef.current = true;
      try {
        const response = await fetch(
          getScopedApiUrl(apiUrl, `/sessions/${encodeURIComponent(session.id)}/moves`),
          {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ index: movedIndex, playerId: bot.id }),
          },
        );
        if (!response.ok) throw await readApiError(response, "The bot move was rejected.");
        const data = (await response.json()) as { session?: PersistedSession };
        if (!data.session) throw new Error("The API returned an invalid session.");
        const row = Math.floor(movedIndex / 3) + 1;
        const column = (movedIndex % 3) + 1;
        const nextPlayer = data.session.players.find(
          (player) => player.mark === data.session?.game.currentMark,
        );
        const botAnnouncement = `${bot.name} placed ${bot.mark} in row ${row}, column ${column}.${nextPlayer ? ` ${nextPlayer.name}'s turn.` : ""}`;
        pendingBotAnnouncementRef.current = botAnnouncement;
        setAnnouncement(botAnnouncement);
        setSession(data.session);
        setHistory((current) => [
          toListItem(data.session!),
          ...current.filter((item) => item.id !== data.session!.id),
        ]);
      } catch (error) {
        setSaveStatus("error");
        setSaveError(error instanceof Error ? error.message : "The bot move failed.");
      } finally {
        botMoveInFlightRef.current = false;
      }
    }, 450);

    return () => window.clearTimeout(timer);
  }, [session]);

  useEffect(() => {
    if (view !== "setup" || Object.keys(setupErrors).length === 0) return;
    const firstField = setupErrors.playerOneName
      ? document.getElementById("player-one")
      : document.getElementById("player-two");
    firstField?.focus();
  }, [setupErrors, view]);

  useEffect(() => {
    const previousView = previousViewRef.current;
    if (previousView !== view) {
      if (view === "setup") setupTitleRef.current?.focus();
      else if (view === "home") homeTitleRef.current?.focus();
      else if (view === "game") {
        boardRef.current
          ?.querySelector<HTMLButtonElement>("button:not(:disabled)")
          ?.focus();
      }
    }
    previousViewRef.current = view;
  }, [view]);

  useEffect(() => {
    if (!session) return;
    if (session.game.status === "won") {
      const winner = session.players.find(
        (player) => player.mark === session.game.winner,
      );
      window.requestAnimationFrame(() => {
        setAnnouncement(
          `${winner?.name ?? "Player"} wins round ${session.currentRoundNumber}. ${getWinningLineDescription(session.game.winningLine)}`,
        );
      });
      window.requestAnimationFrame(() => turnStatusRef.current?.focus());
    } else if (session.game.status === "draw") {
      window.requestAnimationFrame(() =>
        setAnnouncement(`Round ${session.currentRoundNumber} is a draw.`),
      );
      window.requestAnimationFrame(() => turnStatusRef.current?.focus());
    } else if (currentPlayer) {
      if (pendingBotAnnouncementRef.current) {
        pendingBotAnnouncementRef.current = "";
      } else {
        window.requestAnimationFrame(() =>
          setAnnouncement(
            `Round ${session.currentRoundNumber}. ${currentPlayer.name}'s turn.`,
          ),
        );
      }
    }
  }, [session, currentPlayer]);

  useEffect(() => {
    if (!selectedSession) return;
    window.requestAnimationFrame(() => summaryCloseRef.current?.focus());
  }, [selectedSession]);

  useEffect(() => {
    if (!deleteCandidate) return;
    window.requestAnimationFrame(() => deleteCancelRef.current?.focus());
  }, [deleteCandidate]);

  function openSessionSummary(
    item: SessionListItem,
    trigger: HTMLButtonElement,
  ) {
    historyTriggerRef.current = trigger;
    setSelectedSession(item);
  }

  function closeSessionSummary() {
    setSelectedSession(null);
    window.requestAnimationFrame(() => historyTriggerRef.current?.focus());
  }

  async function resumeSession(item: SessionListItem) {
    const apiUrl = getApiUrl();
    if (!apiUrl) return;
    try {
      const response = await fetch(
        getScopedApiUrl(apiUrl, `/sessions/${encodeURIComponent(item.id)}`),
      );
      if (!response.ok) throw await readApiError(response, "Could not load this session.");
      const data = (await response.json()) as { session?: PersistedSession };
      if (!data.session || data.session.status !== "in-progress") {
        throw new Error("This session is no longer in progress.");
      }
      window.localStorage.setItem(ACTIVE_SESSION_KEY, data.session.id);
      setSession(data.session);
      setSelectedSession(null);
      setView("game");
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : "Could not load this session.");
    }
  }

  async function replaySession(item: SessionListItem) {
    const apiUrl = getApiUrl();
    if (!apiUrl) return;
    try {
      const response = await fetch(getScopedApiUrl(apiUrl, "/sessions"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          players: item.players,
          mode: item.mode,
          difficulty: item.difficulty,
          ownerId: getLocalId(),
        }),
      });
      if (!response.ok) throw await readApiError(response, "Could not start a rematch.");
      const data = (await response.json()) as { session?: PersistedSession };
      if (!data.session) throw new Error("The API returned an invalid session.");
      window.localStorage.setItem(ACTIVE_SESSION_KEY, data.session.id);
      setSession(data.session);
      setHistory((current) => [toListItem(data.session!), ...current]);
      setSelectedSession(null);
      setView("game");
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : "Could not start a rematch.");
    }
  }

  async function deleteSession(item: SessionListItem) {
    const apiUrl = getApiUrl();
    if (!apiUrl) return;
    try {
      const response = await fetch(
        getScopedApiUrl(apiUrl, `/sessions/${encodeURIComponent(item.id)}`),
        {
        method: "DELETE",
        },
      );
      if (!response.ok) throw await readApiError(response, "Could not delete this session.");
      setHistory((current) => current.filter((value) => value.id !== item.id));
      if (session?.id === item.id) {
        window.localStorage.removeItem(ACTIVE_SESSION_KEY);
        setSession(null);
        setView("home");
      }
      setDeleteCandidate(null);
      closeSessionSummary();
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : "Could not delete this session.");
    }
  }

  function handleSummaryKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeSessionSummary();
      return;
    }
    if (event.key !== "Tab") return;

    const focusable = summaryDialogRef.current?.querySelectorAll<HTMLElement>(
      'button:not(:disabled), [href], [tabindex]:not([tabindex="-1"])',
    );
    if (!focusable || focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function openSetup() {
    setMode("local");
    setSetupAnnouncement("");
    setPlayerOneName("");
    setPlayerTwoName("");
    setDifficulty("medium");
    setSetupErrors({});
    setView("setup");
  }

  function changeMode(nextMode: GameMode) {
    setMode(nextMode);
    setSetupAnnouncement("");
    setSetupErrors((current) => {
      const next = { ...current };
      delete next.playerTwoName;
      return next;
    });
  }

  function clearSetupError(field: "playerOneName" | "playerTwoName") {
    setSetupErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  async function startGame(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors: Record<string, string> = {};
    const firstName = playerOneName.trim();
    const secondName = mode === "computer" ? "Computer" : playerTwoName.trim();

    if (!firstName) errors.playerOneName = "Enter a name for Player 1.";
    else if (firstName.length > 24)
      errors.playerOneName = "Use 24 characters or fewer.";

    if (mode === "local") {
      if (!secondName) errors.playerTwoName = "Enter a name for Player 2.";
      else if (secondName.length > 24)
        errors.playerTwoName = "Use 24 characters or fewer.";
      else if (secondName.toLowerCase() === firstName.toLowerCase())
        errors.playerTwoName = "Player names must be different.";
    }

    setSetupErrors(errors);
    if (Object.keys(errors).length > 0) {
      const errorMessages = Object.values(errors);
      setSetupAnnouncement(errorMessages.join(" "));
      window.requestAnimationFrame(() => {
        const firstField = errors.playerOneName
          ? document.getElementById("player-one")
          : document.getElementById("player-two");
        firstField?.focus();
      });
      return;
    }
    setSetupAnnouncement("");

    const players: readonly [Player, Player] = [
      { id: crypto.randomUUID(), name: firstName, kind: "human", mark: "X" },
      mode === "computer"
        ? { id: crypto.randomUUID(), name: "Computer", kind: "bot", mark: "O" }
        : {
            id: crypto.randomUUID(),
            name: secondName,
            kind: "human",
            mark: "O",
          },
    ];

    const apiUrl = getApiUrl();
    if (!apiUrl) {
      setSetupAnnouncement("The API URL is not configured.");
      return;
    }
    try {
      const response = await fetch(getScopedApiUrl(apiUrl, "/sessions"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          players,
          mode,
          difficulty: mode === "computer" ? difficulty : null,
          ownerId: getLocalId(),
        }),
      });
      if (!response.ok) {
        throw await readApiError(response, "The API could not start this session.");
      }
      const data = (await response.json()) as { session?: PersistedSession };
      if (!data.session) throw new Error("The API returned an invalid session.");
      window.localStorage.setItem(ACTIVE_SESSION_KEY, data.session.id);
      setSession(data.session);
      setHistory((current) => [
        toListItem(data.session!),
        ...current.filter((item) => item.id !== data.session!.id),
      ]);
      setSaveStatus("idle");
      setSaveError("");
      setView("game");
    } catch (error) {
      setSetupAnnouncement(
        error instanceof Error
          ? error.message
          : "Could not start the session. Please try again.",
      );
    }
  }

  async function makeHumanMove(index: number) {
    if (!session || moveInFlightRef.current) return;
    const apiUrl = getApiUrl();
    const humanTurn = session.players.find(
      (player) => player.mark === session.game.currentMark,
    );
    if (!apiUrl || humanTurn?.kind !== "human") return;
    moveInFlightRef.current = true;
    try {
      const response = await fetch(
        getScopedApiUrl(apiUrl, `/sessions/${encodeURIComponent(session.id)}/moves`),
        {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ index, playerId: humanTurn.id }),
        },
      );
      if (!response.ok) throw await readApiError(response, "The move was rejected.");
      const data = (await response.json()) as { session?: PersistedSession };
      if (!data.session) throw new Error("The API returned an invalid session.");
      setSession(data.session);
      setHistory((current) => [
        toListItem(data.session!),
        ...current.filter((item) => item.id !== data.session!.id),
      ]);
      window.requestAnimationFrame(() => turnStatusRef.current?.focus());
    } catch (error) {
      setSaveStatus("error");
      setSaveError(error instanceof Error ? error.message : "The move failed.");
    } finally {
      moveInFlightRef.current = false;
    }
  }

  async function handleContinue() {
    if (!session || moveInFlightRef.current) return;
    const apiUrl = getApiUrl();
    if (!apiUrl) return;
    moveInFlightRef.current = true;
    try {
      const response = await fetch(
        getScopedApiUrl(apiUrl, `/sessions/${encodeURIComponent(session.id)}/continue`),
        {
        method: "POST",
        },
      );
      if (!response.ok) throw await readApiError(response, "Could not continue the session.");
      const data = (await response.json()) as { session?: PersistedSession };
      if (!data.session) throw new Error("The API returned an invalid session.");
      setSession(data.session);
      setHistory((current) => [
        toListItem(data.session!),
        ...current.filter((item) => item.id !== data.session!.id),
      ]);
      setAnnouncement(`Round ${data.session.currentRoundNumber}.`);
      window.requestAnimationFrame(() => {
        boardRef.current
          ?.querySelector<HTMLButtonElement>("button:not(:disabled)")
          ?.focus();
      });
    } catch (error) {
      setSaveStatus("error");
      setSaveError(error instanceof Error ? error.message : "Could not continue the session.");
    } finally {
      moveInFlightRef.current = false;
    }
  }

  async function stopSession() {
    if (!session || saveStatus === "saving") return;
    setSaveStatus("saving");
    setSaveError("");

    try {
      const apiUrl = getApiUrl();
      if (!apiUrl) throw new Error("The API URL is not configured.");
      const response = await fetch(
        getScopedApiUrl(apiUrl, `/sessions/${encodeURIComponent(session.id)}/stop`),
        {
        method: "POST",
        },
      );
      if (!response.ok) throw await readApiError(response, "The API could not save this session.");
      const data = (await response.json()) as { session?: SessionSummary };
      if (!data.session) throw new Error("The API returned an invalid completed session.");
      setHistory((current) =>
        [toListItem(data.session!), ...current.filter((item) => item.id !== data.session!.id)].sort(
          (a, b) =>
            (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt),
        ),
      );
      window.localStorage.removeItem(ACTIVE_SESSION_KEY);
      setSaveStatus("saved");
      setAnnouncement("Session saved. Returned to history.");
      setSession(null);
      setView("home");
    } catch (error) {
      setSaveStatus("error");
      const message =
        error instanceof Error
          ? error.message
          : "Could not save the session. Please try again.";
      setSaveError(message);
    }
  }

  if (view === "setup") {
    return (
      <main className="shell">
        <section className="setup-panel" aria-labelledby="setup-title">
          <button
            className="back-button"
            type="button"
            onClick={() => {
              setSaveStatus("idle");
              setView("home");
            }}
          >
            ← Home
          </button>
          <p className="eyebrow">New match</p>
          <h1 id="setup-title" ref={setupTitleRef} tabIndex={-1}>
            Choose your players
          </h1>
          <form onSubmit={startGame} noValidate>
            <fieldset className="mode-fieldset">
              <legend>Game mode</legend>
              <div className="segmented-control">
                <label>
                  <input
                    type="radio"
                    name="mode"
                    value="local"
                    checked={mode === "local"}
                    onChange={() => changeMode("local")}
                  />
                  <span>Two players</span>
                </label>
                <label>
                  <input
                    type="radio"
                    name="mode"
                    value="computer"
                    checked={mode === "computer"}
                    onChange={() => changeMode("computer")}
                  />
                  <span>Vs computer</span>
                </label>
              </div>
            </fieldset>

            <div className="field-grid">
              <div className="field">
                <label htmlFor="player-one">Player 1 name</label>
                <input
                  id="player-one"
                  value={playerOneName}
                  onChange={(event) => {
                    setPlayerOneName(event.target.value);
                    clearSetupError("playerOneName");
                  }}
                  aria-invalid={Boolean(setupErrors.playerOneName)}
                  aria-describedby={
                    setupErrors.playerOneName ? "player-one-error" : undefined
                  }
                  autoComplete="name"
                  maxLength={24}
                />
                {setupErrors.playerOneName && (
                  <p id="player-one-error" className="field-error">
                    {setupErrors.playerOneName}
                  </p>
                )}
              </div>

              {mode === "local" ? (
                <div className="field">
                  <label htmlFor="player-two">Player 2 name</label>
                  <input
                    id="player-two"
                    value={playerTwoName}
                    onChange={(event) => {
                      setPlayerTwoName(event.target.value);
                      clearSetupError("playerTwoName");
                    }}
                    aria-invalid={Boolean(setupErrors.playerTwoName)}
                    aria-describedby={
                      setupErrors.playerTwoName ? "player-two-error" : undefined
                    }
                    autoComplete="name"
                    maxLength={24}
                  />
                  {setupErrors.playerTwoName && (
                    <p id="player-two-error" className="field-error">
                      {setupErrors.playerTwoName}
                    </p>
                  )}
                </div>
              ) : (
                <div className="field">
                  <span className="field-label">Player 2</span>
                  <div className="fixed-player">Computer · O</div>
                </div>
              )}
            </div>

            {mode === "computer" && (
              <div className="field difficulty-field">
                <label htmlFor="difficulty">Difficulty</label>
                <select
                  id="difficulty"
                  value={difficulty}
                  onChange={(event) =>
                    setDifficulty(event.target.value as BotDifficulty)
                  }
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="difficult">Difficult</option>
                </select>
              </div>
            )}

            <button className="primary-button start-button" type="submit">
              Start game
            </button>
          </form>
          <p className="sr-only" role="alert" aria-live="assertive">
            {setupAnnouncement}
          </p>
        </section>
      </main>
    );
  }

  if (view === "game" && session) {
    const roundEnded = session.game.status !== "in-progress";
    const botThinking = !roundEnded && currentPlayer?.kind === "bot";
    const winner = roundEnded
      ? session.players.find((player) => player.mark === session.game.winner)
      : null;
    const winningLineDescription =
      roundEnded && session.game.status === "won"
        ? getWinningLineDescription(session.game.winningLine)
        : "";
    const roundOutcomeClass =
      session.game.status === "won"
        ? "round-won"
        : session.game.status === "draw"
          ? "round-drawn"
          : "";

    return (
      <main className="game-shell">
        <header className="game-header">
          <button
            className="back-button"
            type="button"
            onClick={() => {
              setSaveStatus("idle");
              setView("home");
            }}
          >
            ← History
          </button>
          <p className="round-label">Round {session.currentRoundNumber}</p>
        </header>
        <section className="game-layout" aria-label="Tic-tac-toe game">
          <aside className="players-panel">
            {session.players.map((player) => {
              const score = session.score[player.id];
              const isActive =
                !roundEnded && player.mark === session.game.currentMark;
              return (
                <article
                  className={`player-score mark-${player.mark.toLowerCase()} ${isActive ? "active" : ""}`}
                  key={player.id}
                >
                  <div className="player-name-row">
                    <span className="mark">{player.mark}</span>
                    <div>
                      <strong>{player.name}</strong>
                      <small>
                        {player.kind === "bot"
                          ? `${session.difficulty} bot`
                          : "Human"}
                      </small>
                    </div>
                  </div>
                  <dl>
                    <div>
                      <dt>W</dt>
                      <dd>{score.wins}</dd>
                    </div>
                    <div>
                      <dt>L</dt>
                      <dd>{score.losses}</dd>
                    </div>
                    <div>
                      <dt>D</dt>
                      <dd>{score.draws}</dd>
                    </div>
                  </dl>
                </article>
              );
            })}
          </aside>

          <div className="board-column">
            <div
              ref={turnStatusRef}
              className={`turn-status ${roundEnded ? "round-ended" : ""} ${roundOutcomeClass}`}
              tabIndex={-1}
            >
              {roundEnded
                ? winner
                  ? `${winner.name} wins Round ${session.currentRoundNumber}`
                  : `Round ${session.currentRoundNumber} is a draw`
                : botThinking
                  ? `${currentPlayer?.name ?? "Computer"} is thinking…`
                  : `${currentPlayer?.name ?? "Player"}'s turn`}
            </div>
            <div
              ref={boardRef}
              className="board"
              role="group"
              aria-label="Tic-tac-toe board"
              aria-busy={botThinking}
            >
              {session.game.board.map((cell, index) => {
                const row = Math.floor(index / 3) + 1;
                const column = (index % 3) + 1;
                const isWinning =
                  session.game.winningLine?.includes(
                    index as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8,
                  ) ?? false;
                return (
                  <button
                    key={index}
                    type="button"
                    className={`board-cell mark-${cell?.toLowerCase() ?? "empty"} ${isWinning ? "winning" : ""}`}
                    onClick={() => makeHumanMove(index)}
                    disabled={
                      roundEnded ||
                      Boolean(cell) ||
                      currentPlayer?.kind !== "human"
                    }
                    aria-label={`Row ${row}, column ${column}: ${cell ?? "empty"}${isWinning ? ", winning line" : ""}`}
                  >
                    {cell && <span aria-hidden="true">{cell}</span>}
                  </button>
                );
              })}
            </div>
            {winningLineDescription && (
              <p className="winning-line-description">
                {winningLineDescription}
              </p>
            )}

            {roundEnded ? (
              <div className="round-actions">
                <button
                  className="primary-button"
                  type="button"
                  onClick={handleContinue}
                >
                  Continue
                </button>
                <button
                  className="secondary-button"
                  type="button"
                  onClick={stopSession}
                  disabled={saveStatus === "saving"}
                  aria-live="polite"
                >
                  {saveStatus === "saving" ? "Saving…" : "Stop"}
                </button>
              </div>
            ) : (
              <p className="game-note">
                First to line up three wins the round.
              </p>
            )}

            {saveStatus === "saving" && (
              <p className="save-progress" role="status">
                Saving session…
              </p>
            )}

            {saveStatus === "error" && (
              <div className="save-error" role="alert">
                <p>{saveError}</p>
                <button type="button" onClick={stopSession}>
                  Try saving again
                </button>
              </div>
            )}
          </div>
        </section>
        <p className="sr-only" aria-live="assertive">
          {announcement}
        </p>
      </main>
    );
  }

  return (
    <main className="shell">
      <section className="home-layout" aria-labelledby="home-title">
        <header className="home-header">
          <div>
            <p className="eyebrow">Umbra Digital</p>
            <h1 id="home-title" ref={homeTitleRef} tabIndex={-1}>
              Tic-Tac-Toe
            </h1>
          </div>
          <button className="primary-button" type="button" onClick={openSetup}>
            Start new game
          </button>
        </header>

        <p className="sr-only" aria-live="polite">
          {announcement}
        </p>

        {historyLoading ? (
          <div className="history-state" role="status">
            Loading saved sessions…
          </div>
        ) : historyError ? (
          <div className="history-state error-state" role="alert">
            <p>{historyError}</p>
            <p>Saved sessions could not be loaded from the backend.</p>
          </div>
        ) : null}

        <div className="history-section">
          <h2>Recent sessions</h2>
          {history.length === 0 ? (
            <div className="empty-history">
              <p>No sessions yet.</p>
              <button className="text-button" type="button" onClick={openSetup}>
                Play the first game
              </button>
            </div>
          ) : (
            <div className="history-list">
              {history.map((item) => (
                <button
                  className="history-row"
                  type="button"
                  key={item.id}
                  onClick={(event) =>
                    openSessionSummary(item, event.currentTarget)
                  }
                  aria-label={`Open session: ${item.players.map((player) => player.name).join(" and ")}, ${item.status === "in-progress" ? "in progress" : `completed ${formatDate(item.completedAt ?? item.updatedAt)}`}`}
                  aria-haspopup="dialog"
                >
                  <div className="history-main">
                    <div className="history-players">
                      <span>{item.players[0].name}</span>
                      <span className="history-vs" aria-label="versus">vs</span>
                      <span>{item.players[1].name}</span>
                    </div>
                    <p>
                      {item.status === "in-progress"
                        ? "In progress · Resume available"
                        : item.mode === "computer"
                        ? `Vs computer · ${item.difficulty}`
                        : "Local two-player"}
                    </p>
                  </div>
                  <dl className="history-stats">
                    {item.players.map((player) => {
                      const score = item.score[player.id];
                      return (
                        <div key={player.id}>
                          <dt>{player.name}</dt>
                          <dd>
                            {score.wins}W / {score.losses}L / {score.draws}D
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                  <div className="history-meta">
                    <span>
                      {item.rounds.length}{" "}
                      {item.rounds.length === 1 ? "round" : "rounds"}
                    </span>
                    <time dateTime={item.completedAt ?? item.updatedAt}>
                      {item.status === "in-progress"
                        ? `Updated ${formatDate(item.updatedAt)}`
                        : formatDate(item.completedAt ?? item.updatedAt)}
                    </time>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>
      {selectedSession && (
        <div
          className="session-dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeSessionSummary();
          }}
        >
          <div
            ref={summaryDialogRef}
            className="session-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="session-summary-title"
            aria-describedby="session-summary-description"
            onKeyDown={handleSummaryKeyDown}
          >
            <div className="session-dialog-header">
              <div>
                <p className="eyebrow">
                  {selectedSession.status === "in-progress"
                    ? "In-progress session"
                    : "Completed session"}
                </p>
                <h2 id="session-summary-title">
                  {selectedSession.players[0].name}
                  {" vs "}
                  {selectedSession.players[1].name}
                </h2>
              </div>
              <button
                ref={summaryCloseRef}
                className="secondary-button"
                type="button"
                onClick={closeSessionSummary}
              >
                Close
              </button>
            </div>
            <p id="session-summary-description" className="session-summary-meta">
              {selectedSession.mode === "computer"
                ? `Computer match · ${selectedSession.difficulty ?? "unknown"} difficulty`
                : "Local two-player match"}
              {" · "}
              <time dateTime={selectedSession.completedAt ?? selectedSession.updatedAt}>
                {selectedSession.status === "in-progress"
                  ? `Updated ${formatDate(selectedSession.updatedAt)}`
                  : `Completed ${formatDate(selectedSession.completedAt ?? selectedSession.updatedAt)}`}
              </time>
            </p>
            <div className="round-actions">
              {selectedSession.status === "in-progress" ? (
                <button
                  className="primary-button"
                  type="button"
                  onClick={() => void resumeSession(selectedSession)}
                >
                  Resume session
                </button>
              ) : (
                <button
                  className="primary-button"
                  type="button"
                  onClick={() => void replaySession(selectedSession)}
                >
                  Play again
                </button>
              )}
              <button
                className="secondary-button"
                type="button"
                onClick={() => setDeleteCandidate(selectedSession)}
              >
                Delete
              </button>
            </div>
            <dl className="session-summary-scores">
              {selectedSession.players.map((player) => {
                const score = selectedSession.score[player.id];
                return (
                  <div key={player.id}>
                    <dt>{player.name}</dt>
                    <dd>
                      {score.wins} wins · {score.losses} losses · {score.draws} draws
                    </dd>
                  </div>
                );
              })}
            </dl>
            <h3 className="round-results-title">Round results</h3>
            {selectedSession.rounds.length === 0 ? (
              <p className="round-results-empty">No round results were recorded.</p>
            ) : (
              <ol className="round-results">
                {selectedSession.rounds.map((round) => (
                  <li key={round.roundNumber}>
                    <strong>Round {round.roundNumber}</strong>
                    <span>
                      {getRoundResultDescription(selectedSession, round)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
      {deleteCandidate && (
        <div
          className="session-dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDeleteCandidate(null);
          }}
        >
          <div
            className="session-dialog confirmation-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-session-title"
            aria-describedby="delete-session-description"
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                setDeleteCandidate(null);
              }
            }}
          >
            <p className="eyebrow">Delete session</p>
            <h2 id="delete-session-title">Delete this session?</h2>
            <p id="delete-session-description">
              This will permanently remove the session between{" "}
              <strong>{deleteCandidate.players[0].name}</strong> and{" "}
              <strong>{deleteCandidate.players[1].name}</strong>.
            </p>
            <div className="round-actions">
              <button
                ref={deleteCancelRef}
                className="secondary-button"
                type="button"
                onClick={() => setDeleteCandidate(null)}
              >
                Cancel
              </button>
              <button
                className="danger-button"
                type="button"
                onClick={() => void deleteSession(deleteCandidate)}
              >
                Delete session
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
