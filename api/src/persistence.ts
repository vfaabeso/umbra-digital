import { MongoClient, type Collection, type Db } from "mongodb";
import type { SessionListItem, SessionRecord, SessionState } from "./game.js";
import type { SessionSummary } from "./validation.js";

export type SessionStore = {
  create(session: SessionRecord): Promise<SessionRecord>;
  get(id: string, ownerId: string): Promise<SessionRecord | null>;
  update(id: string, ownerId: string, session: SessionRecord): Promise<SessionRecord>;
  complete(id: string, ownerId: string, session: SessionRecord): Promise<SessionSummary>;
  listAll(ownerId: string): Promise<SessionListItem[]>;
  delete(id: string, ownerId: string): Promise<boolean>;
};

function toSummary(session: SessionRecord): SessionSummary {
  if (session.completedAt === null) {
    throw new Error("Cannot summarize an incomplete session.");
  }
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

export class MongoSessionStore implements SessionStore {
  private client: MongoClient | null = null;
  private collection: Collection<SessionRecord> | null = null;

  constructor(private readonly uri: string) {}

  private async getCollection(): Promise<Collection<SessionRecord>> {
    if (this.collection) return this.collection;

    this.client = await MongoClient.connect(this.uri, {
      serverSelectionTimeoutMS: 10_000,
    });
    const database: Db = this.client.db();
    this.collection = database.collection<SessionRecord>("sessions");
    await this.collection.createIndex(
      { status: 1, completedAt: -1 },
      { name: "status_completedAt_desc" },
    );
    return this.collection;
  }

  async create(session: SessionRecord): Promise<SessionRecord> {
    const collection = await this.getCollection();
    await collection.insertOne(session);
    return session;
  }

  async get(id: string, ownerId: string): Promise<SessionRecord | null> {
    return (await this.getCollection()).findOne({ id, ownerId });
  }

  async update(
    id: string,
    ownerId: string,
    session: SessionRecord,
  ): Promise<SessionRecord> {
    const collection = await this.getCollection();
    const result = await collection.replaceOne({ id, ownerId }, session);
    if (result.matchedCount !== 1) throw new Error("Session was not found.");
    return session;
  }

  async complete(
    id: string,
    ownerId: string,
    session: SessionRecord,
  ): Promise<SessionSummary> {
    const updated = await this.update(id, ownerId, session);
    return toSummary(updated);
  }

  async listAll(ownerId: string): Promise<SessionListItem[]> {
    const collection = await this.getCollection();
    const sessions = await collection
      .find({ ownerId })
      .sort({ updatedAt: -1, completedAt: -1 })
      .limit(1000)
      .toArray();
    return sessions.map((session) => {
      const status = session.status === "in-progress" ? "in-progress" : "completed";
      return {
        id: session.id,
        players: session.players,
        mode: session.mode,
        difficulty: session.difficulty,
        rounds: session.rounds,
        score: session.score,
        startedAt: session.startedAt,
        updatedAt: session.updatedAt ?? session.completedAt ?? session.startedAt,
        completedAt: status === "completed" ? session.completedAt : null,
        status,
      };
    });
  }

  async delete(id: string, ownerId: string): Promise<boolean> {
    const result = await (await this.getCollection()).deleteOne({ id, ownerId });
    return result.deletedCount === 1;
  }

  async close(): Promise<void> {
    await this.client?.close();
    this.client = null;
    this.collection = null;
  }
}

export function updateSessionRecord(
  record: SessionRecord,
  state: SessionState,
  now = new Date().toISOString(),
): SessionRecord {
  return { ...record, ...state, updatedAt: now };
}
