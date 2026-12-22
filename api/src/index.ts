import "dotenv/config";
import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import { readApiConfig } from "./config.js";
import { MongoSessionStore, type SessionStore } from "./persistence.js";
import { validateSession } from "./validation.js";

export type ApiOptions = {
  store?: SessionStore;
};

function isDatabaseUnavailable(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const text = `${error.name} ${error.message}`.toLowerCase();
  return (
    text.includes("mongo") ||
    text.includes("server selection") ||
    text.includes("topology")
  );
}

export function createApp(options: ApiOptions = {}): express.Express {
  const app = express();
  const config = readApiConfig(process.env);
  const store = options.store ?? new MongoSessionStore(config.mongoUri);
  const allowedOrigins = config.frontendOrigins;

  app.use(
    cors({
      methods: ["GET", "POST", "OPTIONS"],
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
    const result = validateSession(request.body);
    if (!result.ok) {
      response
        .status(400)
        .json({ error: result.error, code: "VALIDATION_ERROR" });
      return;
    }

    try {
      const saved = await store.save(result.value);
      if (saved.status === "conflict") {
        response.status(409).json({
          error: "A different session is already stored with this id.",
          code: "SESSION_ID_CONFLICT",
        });
        return;
      }

      response.status(saved.status === "saved" ? 201 : 200).json({
        session: saved.session,
        duplicate: saved.status === "duplicate",
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/sessions", async (_request, response, next) => {
    try {
      const sessions = await store.list();
      response.json({ sessions });
    } catch (error) {
      next(error);
    }
  });

  app.use((_request, response) => {
    response
      .status(404)
      .json({ error: "Endpoint not found.", code: "NOT_FOUND" });
  });

  const errorHandler: ErrorRequestHandler = (
    error,
    _request,
    response,
    next,
  ) => {
    void next;
    if (error instanceof SyntaxError) {
      response.status(400).json({
        error: "Request body contains invalid JSON.",
        code: "INVALID_JSON",
      });
      return;
    }

    if (
      typeof error === "object" &&
      error !== null &&
      "status" in error &&
      error.status === 413
    ) {
      response.status(413).json({
        error: "Request body exceeds the 64 KB limit.",
        code: "PAYLOAD_TOO_LARGE",
      });
      return;
    }

    if (
      typeof error === "object" &&
      error !== null &&
      (("code" in error && error.code === "CORS_FORBIDDEN") ||
        ("status" in error && error.status === 403))
    ) {
      response.status(403).json({
        error: "Origin is not allowed by CORS.",
        code: "CORS_FORBIDDEN",
      });
      return;
    }

    const status = isDatabaseUnavailable(error) ? 503 : 500;
    const code = status === 503 ? "DATABASE_UNAVAILABLE" : "INTERNAL_ERROR";
    const message =
      status === 503
        ? "The database is temporarily unavailable. Please try again."
        : "The server could not complete the request.";
    response.status(status).json({ error: message, code });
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
