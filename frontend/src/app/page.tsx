"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { applyBotSessionMove } from "@/lib/game/bot";
import {
  applySessionMove,
  continueSession,
  createSessionState,
} from "@/lib/game/engine";
import type {
  BotDifficulty,
  GameMode,
  Player,
  SessionState,
  SessionSummary,
} from "@/lib/game/types";

const HISTORY_KEY = "umbra-tic-tac-toe-history";

type View = "home" | "setup" | "game";

function loadLocalHistory(): SessionSummary[] {
  try {
    const value = window.localStorage.getItem(HISTORY_KEY);
    return value ? (JSON.parse(value) as SessionSummary[]) : [];
  } catch {
    return [];
  }
}

function getSessionSummary(
  session: SessionState,
  startedAt: string,
): SessionSummary {
  return {
    id: crypto.randomUUID(),
    players: session.players,
    mode: session.mode,
    difficulty: session.difficulty,
    rounds: session.rounds,
    score: session.score,
    startedAt,
    completedAt: new Date().toISOString(),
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
  item: SessionSummary,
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
  const [history, setHistory] = useState<SessionSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState("");
  const [mode, setMode] = useState<GameMode>("local");
  const [playerOneName, setPlayerOneName] = useState("");
  const [playerTwoName, setPlayerTwoName] = useState("");
  const [difficulty, setDifficulty] = useState<BotDifficulty>("medium");
  const [setupErrors, setSetupErrors] = useState<Record<string, string>>({});
  const [session, setSession] = useState<SessionState | null>(null);
  const [sessionStartedAt, setSessionStartedAt] = useState("");
  const [saveStatus, setSaveStatus] = useState<
    "idle" | "saving" | "error" | "saved"
  >("idle");
  const [saveError, setSaveError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [setupAnnouncement, setSetupAnnouncement] = useState("");
  const [selectedSession, setSelectedSession] =
    useState<SessionSummary | null>(null);
  const previousViewRef = useRef<View>("home");
  const homeTitleRef = useRef<HTMLHeadingElement>(null);
  const setupTitleRef = useRef<HTMLHeadingElement>(null);
  const turnStatusRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const summaryDialogRef = useRef<HTMLDivElement>(null);
  const summaryCloseRef = useRef<HTMLButtonElement>(null);
  const historyTriggerRef = useRef<HTMLButtonElement | null>(null);
  const pendingBotAnnouncementRef = useRef("");

  useEffect(() => {
    setHistory(loadLocalHistory());
    const apiUrl = process.env.NEXT_PUBLIC_API_URL;
    if (!apiUrl) {
      setHistoryLoading(false);
      return;
    }

    void fetch(`${apiUrl.replace(/\/$/, "")}/sessions`)
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load saved sessions.");
        const data = (await response.json()) as { sessions?: SessionSummary[] };
        if (Array.isArray(data.sessions)) setHistory(data.sessions);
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

    const timer = window.setTimeout(() => {
      setSession((current) => {
        if (!current) return current;
        const before = current.game.board;
        const move = applyBotSessionMove(current);
        if (!move.ok) return current;
        const movedIndex = move.session.game.board.findIndex(
          (cell, index) => cell !== before[index],
        );
        const row = Math.floor(movedIndex / 3) + 1;
        const column = (movedIndex % 3) + 1;
        const nextPlayer = move.session.players.find(
          (player) => player.mark === move.session.game.currentMark,
        );
        const botAnnouncement = `${bot.name} placed ${bot.mark} in row ${row}, column ${column}.${nextPlayer ? ` ${nextPlayer.name}'s turn.` : ""}`;
        pendingBotAnnouncementRef.current = botAnnouncement;
        setAnnouncement(botAnnouncement);
        return move.session;
      });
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
      setAnnouncement(
        `${winner?.name ?? "Player"} wins round ${session.currentRoundNumber}. ${getWinningLineDescription(session.game.winningLine)}`,
      );
      window.requestAnimationFrame(() => turnStatusRef.current?.focus());
    } else if (session.game.status === "draw") {
      setAnnouncement(`Round ${session.currentRoundNumber} is a draw.`);
      window.requestAnimationFrame(() => turnStatusRef.current?.focus());
    } else if (currentPlayer) {
      if (pendingBotAnnouncementRef.current) {
        pendingBotAnnouncementRef.current = "";
      } else {
        setAnnouncement(
          `Round ${session.currentRoundNumber}. ${currentPlayer.name}'s turn.`,
        );
      }
    }
  }, [session, currentPlayer]);

  useEffect(() => {
    if (!selectedSession) return;
    window.requestAnimationFrame(() => summaryCloseRef.current?.focus());
  }, [selectedSession]);

  function openSessionSummary(
    item: SessionSummary,
    trigger: HTMLButtonElement,
  ) {
    historyTriggerRef.current = trigger;
    setSelectedSession(item);
  }

  function closeSessionSummary() {
    setSelectedSession(null);
    window.requestAnimationFrame(() => historyTriggerRef.current?.focus());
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

  function startGame(event: React.FormEvent<HTMLFormElement>) {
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

    setSessionStartedAt(new Date().toISOString());
    setSession(
      createSessionState(
        players,
        mode,
        mode === "computer" ? difficulty : null,
      ),
    );
    setSaveStatus("idle");
    setSaveError("");
    setView("game");
  }

  function makeHumanMove(index: number) {
    setSession((current) => {
      if (!current) return current;
      const humanTurn = current.players.find(
        (player) => player.mark === current.game.currentMark,
      );
      if (humanTurn?.kind !== "human") return current;
      const move = applySessionMove(current, index);
      if (!move.ok) return current;
      window.requestAnimationFrame(() => turnStatusRef.current?.focus());
      return move.session;
    });
  }

  function handleContinue() {
    setSession((current) => {
      if (!current) return current;
      const next = continueSession(current);
      if (!next.ok) return current;
      setAnnouncement(`Round ${next.session.currentRoundNumber}.`);
      window.requestAnimationFrame(() => {
        boardRef.current
          ?.querySelector<HTMLButtonElement>("button:not(:disabled)")
          ?.focus();
      });
      return next.session;
    });
  }

  async function stopSession() {
    if (!session || saveStatus === "saving") return;
    setSaveStatus("saving");
    setSaveError("");
    const summary = getSessionSummary(
      session,
      sessionStartedAt || new Date().toISOString(),
    );

    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL;
      if (apiUrl) {
        let response: Response;
        try {
          response = await fetch(`${apiUrl.replace(/\/$/, "")}/sessions`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(summary),
          });
        } catch {
          throw new Error(
            "Could not reach the API. Check your connection and try again.",
          );
        }

        if (!response.ok) {
          const data = (await response.json().catch(() => null)) as {
            error?: unknown;
          } | null;
          const apiError = typeof data?.error === "string" ? data.error : null;
          throw new Error(apiError ?? "The API could not save this session.");
        }
      }

      const nextHistory = [summary, ...history].sort((a, b) =>
        b.completedAt.localeCompare(a.completedAt),
      );
      window.localStorage.setItem(HISTORY_KEY, JSON.stringify(nextHistory));
      setHistory(nextHistory);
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
            onClick={() => setView("home")}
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
            onClick={() => setView("home")}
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
            <p>Saved sessions on this device are still available below.</p>
          </div>
        ) : null}

        <div className="history-section">
          <h2>Recent sessions</h2>
          {history.length === 0 ? (
            <div className="empty-history">
              <p>No completed sessions yet.</p>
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
                  aria-label={`Open session summary: ${item.players.map((player) => player.name).join(" and ")}, ${item.rounds.length} ${item.rounds.length === 1 ? "round" : "rounds"}, completed ${formatDate(item.completedAt)}`}
                  aria-haspopup="dialog"
                >
                  <div className="history-main">
                    <div className="history-players">
                      <span>{item.players[0].name}</span>
                      <span className="history-vs" aria-label="versus">vs</span>
                      <span>{item.players[1].name}</span>
                    </div>
                    <p>
                      {item.mode === "computer"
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
                    <time dateTime={item.completedAt}>
                      {formatDate(item.completedAt)}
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
                <p className="eyebrow">Completed session</p>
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
              <time dateTime={selectedSession.completedAt}>
                Completed {formatDate(selectedSession.completedAt)}
              </time>
            </p>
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
    </main>
  );
}
