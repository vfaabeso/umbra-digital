import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { AddressInfo } from "node:net";
import { readApiConfig } from "./config.js";
import { createApp } from "./index.js";
import { type SessionRecord } from "./game.js";
import type { SessionStore } from "./persistence.js";
import type { SessionSummary } from "./validation.js";

const players = [
  { id: "player-1", name: "Ada", kind: "human" as const, mark: "X" as const },
  { id: "player-2", name: "Grace", kind: "human" as const, mark: "O" as const },
] as const;
const ownerId = "local-owner-1";

let baseUrl = "";
let server: ReturnType<ReturnType<typeof createApp>["listen"]>;

function createMemoryStore(): SessionStore {
  const stored = new Map<string, SessionRecord>();
  return {
    async create(session) {
      stored.set(session.id, session);
      return session;
    },
    async get(id, requestedOwnerId) {
      const session = stored.get(id);
      return session?.ownerId === requestedOwnerId ? session : null;
    },
    async update(id, requestedOwnerId, session) {
      if (stored.get(id)?.ownerId !== requestedOwnerId) {
        throw new Error("Session was not found.");
      }
      stored.set(id, session);
      return session;
    },
    async complete(id, requestedOwnerId, session) {
      if (
        stored.get(id)?.ownerId !== requestedOwnerId ||
        session.completedAt === null
      ) {
        throw new Error("Session was not found.");
      }
      stored.set(id, session);
      return toSummary(session);
    },
    async listAll(requestedOwnerId) {
      return [...stored.values()]
        .filter((session) => session.ownerId === requestedOwnerId)
        .sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""))
        .map((session) => ({
          id: session.id,
          players: session.players,
          mode: session.mode,
          difficulty: session.difficulty,
          rounds: session.rounds,
          score: session.score,
          startedAt: session.startedAt,
          status: session.status,
          updatedAt: session.updatedAt,
          completedAt: session.completedAt,
        }));
    },
    async delete(id, requestedOwnerId) {
      if (stored.get(id)?.ownerId !== requestedOwnerId) return false;
      return stored.delete(id);
    },
  };
}

function toSummary(session: SessionRecord): SessionSummary {
  if (!session.completedAt) throw new Error("Session is incomplete.");
  return {
    id: session.id,
    players: session.players,
    mode: session.mode,
    difficulty: session.difficulty,
    rounds: session.rounds,
    score: session.score,
    startedAt: session.startedAt,
    completedAt: session.completedAt,
  };
}

before(async () => {
  server = createApp({ store: createMemoryStore() }).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

async function startSession() {
  const response = await fetch(`${baseUrl}/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ownerId,
      players,
      mode: "local",
      difficulty: null,
    }),
  });
  assert.equal(response.status, 201);
  return (await response.json()) as { session: SessionRecord };
}

test("health endpoint responds successfully", async () => {
  const response = await fetch(`${baseUrl}/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("configured origin is allowed", async () => {
  const response = await fetch(`${baseUrl}/health`, {
    headers: { Origin: "http://localhost:3000" },
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "http://localhost:3000");
});

test("production configuration requires MongoDB URI", () => {
  assert.throws(
    () => readApiConfig({ NODE_ENV: "production" }),
    /MONGODB_URI is required in production/,
  );
});

test("the backend creates and returns an active session by id", async () => {
  const created = await startSession();
  assert.equal(created.session.status, "in-progress");
  const response = await fetch(
    `${baseUrl}/sessions/${created.session.id}?localId=${ownerId}`,
  );
  assert.equal(response.status, 200);
  const body = (await response.json()) as { session: SessionRecord };
  assert.equal(body.session.id, created.session.id);
  assert.deepEqual(body.session.game.board, [null, null, null, null, null, null, null, null, null]);
});

test("active sessions are listed and can be deleted", async () => {
  const { session } = await startSession();
  const list = await fetch(`${baseUrl}/sessions?localId=${ownerId}`);
  assert.equal(list.status, 200);
  const listed = (await list.json()) as {
    sessions: Array<{ id: string; status: string; completedAt: string | null }>;
  };
  const active = listed.sessions.find((item) => item.id === session.id);
  assert.equal(active?.status, "in-progress");
  assert.equal(active?.completedAt, null);

  const deleted = await fetch(
    `${baseUrl}/sessions/${session.id}?localId=${ownerId}`,
    { method: "DELETE" },
  );
  assert.equal(deleted.status, 204);
  const missing = await fetch(
    `${baseUrl}/sessions/${session.id}?localId=${ownerId}`,
  );
  assert.equal(missing.status, 404);
});

test("local IDs isolate session lists and session access", async () => {
  const { session } = await startSession();
  const otherList = await fetch(`${baseUrl}/sessions?localId=another-local-id`);
  assert.equal(otherList.status, 200);
  const otherBody = (await otherList.json()) as { sessions: SessionSummary[] };
  assert.equal(otherBody.sessions.some((item) => item.id === session.id), false);

  const otherSession = await fetch(
    `${baseUrl}/sessions/${session.id}?localId=another-local-id`,
  );
  assert.equal(otherSession.status, 404);
});

test("session lists require a local ID", async () => {
  const response = await fetch(`${baseUrl}/sessions`);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "LOCAL_ID_REQUIRED");
});

test("moves are validated and persisted by the backend", async () => {
  const { session } = await startSession();
  const move = await fetch(
    `${baseUrl}/sessions/${session.id}/moves?localId=${ownerId}`,
    {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ index: 0, playerId: "player-1" }),
    },
  );
  assert.equal(move.status, 200);
  const moved = (await move.json()) as { session: SessionRecord };
  assert.equal(moved.session.game.board[0], "X");

  const loaded = await fetch(
    `${baseUrl}/sessions/${session.id}?localId=${ownerId}`,
  );
  const loadedBody = (await loaded.json()) as { session: SessionRecord };
  assert.equal(loadedBody.session.game.board[0], "X");
  assert.equal(loadedBody.session.game.currentMark, "O");
});

test("wrong turns and occupied cells are rejected", async () => {
  const { session } = await startSession();
  const wrongTurn = await fetch(
    `${baseUrl}/sessions/${session.id}/moves?localId=${ownerId}`,
    {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ index: 0, playerId: "player-2" }),
    },
  );
  assert.equal(wrongTurn.status, 409);
  assert.equal((await wrongTurn.json()).code, "WRONG_TURN");

  await fetch(`${baseUrl}/sessions/${session.id}/moves?localId=${ownerId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ index: 0, playerId: "player-1" }),
  });
  const occupied = await fetch(
    `${baseUrl}/sessions/${session.id}/moves?localId=${ownerId}`,
    {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ index: 0, playerId: "player-2" }),
    },
  );
  assert.equal(occupied.status, 409);
  assert.equal((await occupied.json()).code, "MOVE_REJECTED");
});

test("completed sessions can be stopped and listed", async () => {
  const { session } = await startSession();
  for (const [index, playerId] of [
    [0, "player-1"], [3, "player-2"], [1, "player-1"], [4, "player-2"], [2, "player-1"],
  ] as const) {
    const response = await fetch(
      `${baseUrl}/sessions/${session.id}/moves?localId=${ownerId}`,
      {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ index, playerId }),
      },
    );
    assert.equal(response.status, 200);
  }
  const stop = await fetch(
    `${baseUrl}/sessions/${session.id}/stop?localId=${ownerId}`,
    { method: "POST" },
  );
  assert.equal(stop.status, 200);
  const summary = (await stop.json()) as { session: SessionSummary };
  assert.equal(summary.session.rounds.length, 1);
  assert.equal(summary.session.score["player-1"].wins, 1);

  const list = await fetch(`${baseUrl}/sessions?localId=${ownerId}`);
  assert.equal(list.status, 200);
  const listed = (await list.json()) as { sessions: SessionSummary[] };
  assert.ok(listed.sessions.some((item) => item.id === session.id));
});

test("database outages use a service-unavailable response", async () => {
  const outageStore: SessionStore = {
    async create() { throw new Error("MongoServerSelectionTimeoutError"); },
    async get() { throw new Error("MongoServerSelectionTimeoutError"); },
    async update() { throw new Error("MongoServerSelectionTimeoutError"); },
    async complete() { throw new Error("MongoServerSelectionTimeoutError"); },
    async listAll() { throw new Error("MongoServerSelectionTimeoutError"); },
    async delete() { throw new Error("MongoServerSelectionTimeoutError"); },
  };
  const outageServer = createApp({ store: outageStore }).listen(0);
  await new Promise<void>((resolve) => outageServer.once("listening", resolve));
  const address = outageServer.address() as AddressInfo;
  try {
    const response = await fetch(
      `http://127.0.0.1:${address.port}/sessions?localId=${ownerId}`,
    );
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, "DATABASE_UNAVAILABLE");
  } finally {
    await new Promise<void>((resolve, reject) => {
      outageServer.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
