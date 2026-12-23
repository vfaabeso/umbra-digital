import "dotenv/config";
import { randomUUID } from "node:crypto";
import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import { readApiConfig } from "./config.js";
import {
  applySessionMove,
  continueSession,
  createSessionState,
  type SessionRecord,
} from "./game.js";
import {
  MongoSessionStore,
  type SessionStore,
  updateSessionRecord,
} from "./persistence.js";
import {
  isValidOwnerId,
  validateMove,
  validateStartSession,
} from "./validation.js";

export type ApiOptions = { store?: SessionStore };

function isDatabaseUnavailable(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const text = `${error.name} ${error.message}`.toLowerCase();
  return (
    text.includes("mongo") ||
    text.includes("server selection") ||
    text.includes("topology")
  );
}

function sessionNotFound(response: express.Response): void {
  response.status(404).json({ error: "Session not found.", code: "SESSION_NOT_FOUND" });
}

function getOwnerId(request: express.Request): string | null {
  const localId = request.query.localId;
  return isValidOwnerId(localId) ? localId : null;
}

function ownerIdRequired(response: express.Response): void {
  response.status(400).json({
    error: "A valid localId is required.",
    code: "LOCAL_ID_REQUIRED",
  });
}

export function createApp(options: ApiOptions = {}): express.Express {
  const app = express();
  const config = readApiConfig(process.env);
  const store = options.store ?? new MongoSessionStore(config.mongoUri);
  const allowedOrigins = config.frontendOrigins;

  app.use(
    cors({
      methods: ["GET", "POST", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Accept"],
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin.replace(/\/$/, ""))) {
          callback(null, true);
        } else {
          const error = new Error("Origin is not allowed by CORS.") as Error & {
            status: number;
            code: string;
          };
          error.status = 403;
          error.code = "CORS_FORBIDDEN";
          callback(error);
        }
      },
    }),
  );
  app.use(express.json({ limit: "64kb" }));

  app.get("/health", (_request, response) => {
    response.json({ status: "ok" });
  });

  app.post("/sessions", async (request, response, next) => {
    const result = validateStartSession(request.body);
    if (!result.ok) {
      response.status(400).json({ error: result.error, code: "VALIDATION_ERROR" });
      return;
    }

    try {
      const now = new Date().toISOString();
      const state = createSessionState(
        result.value.players,
        result.value.mode,
        result.value.difficulty,
      );
      const session: SessionRecord = {
        id: randomUUID(),
        ownerId: result.value.ownerId,
        ...state,
        status: "in-progress",
        startedAt: now,
        updatedAt: now,
        completedAt: null,
      };
      await store.create(session);
      response.status(201).json({ session });
    } catch (error) {
      next(error);
    }
  });

  app.get("/sessions", async (request, response, next) => {
    const ownerId = getOwnerId(request);
    if (!ownerId) {
      ownerIdRequired(response);
      return;
    }
    try {
      response.json({ sessions: await store.listAll(ownerId) });
    } catch (error) {
      next(error);
    }
  });

  app.get("/sessions/:id", async (request, response, next) => {
    const ownerId = getOwnerId(request);
    if (!ownerId) {
      ownerIdRequired(response);
      return;
    }
    try {
      const session = await store.get(request.params.id, ownerId);
      if (!session) {
        sessionNotFound(response);
        return;
      }
      response.json({ session });
    } catch (error) {
      next(error);
    }
  });

  app.delete("/sessions/:id", async (request, response, next) => {
    const ownerId = getOwnerId(request);
    if (!ownerId) {
      ownerIdRequired(response);
      return;
    }
    try {
      const deleted = await store.delete(request.params.id, ownerId);
      if (!deleted) {
        sessionNotFound(response);
        return;
      }
      response.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  app.post("/sessions/:id/moves", async (request, response, next) => {
    const result = validateMove(request.body);
    if (!result.ok) {
      response.status(400).json({ error: result.error, code: "VALIDATION_ERROR" });
      return;
    }

    const ownerId = getOwnerId(request);
    if (!ownerId) {
      ownerIdRequired(response);
      return;
    }

    try {
      const current = await store.get(request.params.id, ownerId);
      if (!current) {
        sessionNotFound(response);
        return;
      }
      if (current.status === "completed") {
        response.status(409).json({ error: "Session is already completed.", code: "SESSION_COMPLETED" });
        return;
      }
      const currentPlayer = current.players.find(
        (player) => player.mark === current.game.currentMark,
      );
      if (!currentPlayer || currentPlayer.id !== result.value.playerId) {
        response.status(409).json({ error: "It is not this player's turn.", code: "WRONG_TURN" });
        return;
      }
      const moved = applySessionMove(current, result.value.index);
      if (!moved.ok) {
        response.status(409).json({ error: `Move rejected: ${moved.reason}.`, code: "MOVE_REJECTED" });
        return;
      }
      const updated = updateSessionRecord(current, moved.session);
      await store.update(current.id, ownerId, updated);
      response.json({ session: updated });
    } catch (error) {
      next(error);
    }
  });

  app.post("/sessions/:id/continue", async (request, response, next) => {
    const ownerId = getOwnerId(request);
    if (!ownerId) {
      ownerIdRequired(response);
      return;
    }
    try {
      const current = await store.get(request.params.id, ownerId);
      if (!current) {
        sessionNotFound(response);
        return;
      }
      if (current.status === "completed") {
        response.status(409).json({ error: "Session is already completed.", code: "SESSION_COMPLETED" });
        return;
      }
      const nextSession = continueSession(current);
      if (!nextSession.ok) {
        response.status(409).json({ error: "The current round is not complete.", code: "ROUND_IN_PROGRESS" });
        return;
      }
      const updated = updateSessionRecord(current, nextSession.session);
      await store.update(current.id, ownerId, updated);
      response.json({ session: updated });
    } catch (error) {
      next(error);
    }
  });

  app.post("/sessions/:id/stop", async (request, response, next) => {
    const ownerId = getOwnerId(request);
    if (!ownerId) {
      ownerIdRequired(response);
      return;
    }
    try {
      const current = await store.get(request.params.id, ownerId);
      if (!current) {
        sessionNotFound(response);
        return;
      }
      if (current.status === "completed") {
        response.json({ session: current });
        return;
      }
      if (current.game.status === "in-progress") {
        response.status(409).json({ error: "Complete the current round before stopping.", code: "ROUND_IN_PROGRESS" });
        return;
      }
      const completedAt = new Date().toISOString();
      const completed: SessionRecord = {
        ...current,
        status: "completed",
        updatedAt: completedAt,
        completedAt,
      };
      const summary = await store.complete(current.id, ownerId, completed);
      response.json({ session: summary });
    } catch (error) {
      next(error);
    }
  });

  app.use((_request, response) => {
    response.status(404).json({ error: "Endpoint not found.", code: "NOT_FOUND" });
  });

  const errorHandler: ErrorRequestHandler = (error, _request, response, next) => {
    void next;
    if (error instanceof SyntaxError) {
      response.status(400).json({ error: "Request body contains invalid JSON.", code: "INVALID_JSON" });
      return;
    }
    if (typeof error === "object" && error !== null && "status" in error && error.status === 413) {
      response.status(413).json({ error: "Request body exceeds the 64 KB limit.", code: "PAYLOAD_TOO_LARGE" });
      return;
    }
    if (typeof error === "object" && error !== null &&
      (("code" in error && error.code === "CORS_FORBIDDEN") || ("status" in error && error.status === 403))) {
      response.status(403).json({ error: "Origin is not allowed by CORS.", code: "CORS_FORBIDDEN" });
      return;
    }
    const status = isDatabaseUnavailable(error) ? 503 : 500;
    response.status(status).json({
      error: status === 503
        ? "The database is temporarily unavailable. Please try again."
        : "The server could not complete the request.",
      code: status === 503 ? "DATABASE_UNAVAILABLE" : "INTERNAL_ERROR",
    });
  };
  app.use(errorHandler);
  return app;
}

if (process.env.NODE_ENV !== "test") {
  const app = createApp();
  const config = readApiConfig(process.env);
  app.listen(config.port, () => {
    console.log(`API listening on http://localhost:${config.port}`);
  });
}
