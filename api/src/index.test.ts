import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { AddressInfo } from "node:net";
import { createApp } from "./index.js";
import type { SessionStore } from "./persistence.js";
import type { SessionSummary } from "./validation.js";

const session: SessionSummary = {
  id: "session-1",
  players: [
    { id: "player-1", name: "Ada", kind: "human", mark: "X" },
    { id: "player-2", name: "Grace", kind: "human", mark: "O" },
  ],
  mode: "local",
  difficulty: null,
  rounds: [
    {
      roundNumber: 1,
      startingPlayerId: "player-1",
      result: { kind: "win", winnerId: "player-1" },
    },
    { roundNumber: 2, startingPlayerId: "player-2", result: { kind: "draw" } },
  ],
  score: {
    "player-1": { wins: 1, losses: 0, draws: 1 },
    "player-2": { wins: 0, losses: 1, draws: 1 },
  },
  startedAt: "2026-12-22T10:00:00.000Z",
  completedAt: "2026-12-22T10:05:00.000Z",
};

let baseUrl = "";
let server: ReturnType<ReturnType<typeof createApp>["listen"]>;

before(async () => {
  const stored = new Map<string, SessionSummary>();
  const store: SessionStore = {
    async save(value) {
      const existing = stored.get(value.id);
      if (existing) return { session: existing, duplicate: true };
      stored.set(value.id, value);
      return { session: value, duplicate: false };
    },
    async list() {
      return [...stored.values()].sort((a, b) =>
        b.completedAt.localeCompare(a.completedAt),
      );
    },
  };

  server = createApp({ store }).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

test("health endpoint responds successfully", async () => {
  const response = await fetch(`${baseUrl}/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("valid session can be saved and retried safely", async () => {
  const first = await fetch(`${baseUrl}/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(session),
  });
  assert.equal(first.status, 201);
  assert.equal((await first.json()).duplicate, false);

  const retry = await fetch(`${baseUrl}/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(session),
  });
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).duplicate, true);

  const list = await fetch(`${baseUrl}/sessions`);
  assert.equal(list.status, 200);
  const body = (await list.json()) as { sessions: SessionSummary[] };
  assert.equal(body.sessions.length, 1);
  assert.equal(body.sessions[0].id, session.id);
});

test("malformed scores are rejected consistently", async () => {
  const invalid = {
    ...session,
    id: "session-invalid",
    score: {
      "player-1": { wins: 2, losses: 0, draws: 1 },
      "player-2": { wins: 0, losses: 1, draws: 1 },
    },
  };
  const response = await fetch(`${baseUrl}/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(invalid),
  });
  assert.equal(response.status, 400);
  const body = (await response.json()) as { code: string };
  assert.equal(body.code, "VALIDATION_ERROR");
});

test("malformed participant names are rejected", async () => {
  const invalid = {
    ...session,
    id: "session-malformed-name",
    players: [
      { id: "player-1", name: "Ada\u0007", kind: "human", mark: "X" },
      { id: "player-2", name: "Grace", kind: "human", mark: "O" },
    ],
  };
  const response = await fetch(`${baseUrl}/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(invalid),
  });
  assert.equal(response.status, 400);
  const body = (await response.json()) as { code: string };
  assert.equal(body.code, "VALIDATION_ERROR");
});

test("impossible round winners are rejected", async () => {
  const invalid = {
    ...session,
    id: "session-impossible-winner",
    rounds: [
      {
        roundNumber: 1,
        startingPlayerId: "player-1",
        result: { kind: "win", winnerId: "unknown-player" },
      },
    ],
  };
  const response = await fetch(`${baseUrl}/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(invalid),
  });
  assert.equal(response.status, 400);
  const body = (await response.json()) as { code: string };
  assert.equal(body.code, "VALIDATION_ERROR");
});

test("oversized JSON bodies are rejected", async () => {
  const response = await fetch(`${baseUrl}/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ padding: "x".repeat(70_000) }),
  });
  assert.equal(response.status, 413);
  const body = (await response.json()) as { code: string };
  assert.equal(body.code, "PAYLOAD_TOO_LARGE");
});

test("database outages use a service-unavailable response", async () => {
  const store: SessionStore = {
    async save() {
      throw new Error("MongoServerSelectionTimeoutError");
    },
    async list() {
      throw new Error("MongoServerSelectionTimeoutError");
    },
  };
  const outageServer = createApp({ store }).listen(0);
  await new Promise<void>((resolve) => outageServer.once("listening", resolve));
  const address = outageServer.address() as AddressInfo;

  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(session),
    });
    assert.equal(response.status, 503);
    const body = (await response.json()) as { code: string };
    assert.equal(body.code, "DATABASE_UNAVAILABLE");
  } finally {
    await new Promise<void>((resolve, reject) => {
      outageServer.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
