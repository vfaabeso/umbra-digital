import { MongoClient, type Collection, type Db } from "mongodb";
import type { SessionSummary } from "./validation.js";

export type SessionStore = {
  save(
    session: SessionSummary,
  ): Promise<{ session: SessionSummary; duplicate: boolean }>;
  list(): Promise<SessionSummary[]>;
};

export class MongoSessionStore implements SessionStore {
  private client: MongoClient | null = null;
  private collection: Collection<SessionSummary> | null = null;

  constructor(private readonly uri: string) {}

  private async getCollection(): Promise<Collection<SessionSummary>> {
    if (this.collection) return this.collection;

    this.client = await MongoClient.connect(this.uri);
    const database: Db = this.client.db();
    this.collection = database.collection<SessionSummary>("sessions");
    await this.collection.createIndex(
      { completedAt: -1 },
      { name: "completedAt_desc" },
    );
    await this.collection.createIndex(
      { id: 1 },
      { unique: true, name: "session_id_unique" },
    );
    return this.collection;
  }

  async save(
    session: SessionSummary,
  ): Promise<{ session: SessionSummary; duplicate: boolean }> {
    const collection = await this.getCollection();
    try {
      await collection.insertOne(session);
      return { session, duplicate: false };
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === 11000
      ) {
        const existing = await collection.findOne({ id: session.id });
        if (existing) return { session: existing, duplicate: true };
      }
      throw error;
    }
  }

  async list(): Promise<SessionSummary[]> {
    const collection = await this.getCollection();
    return collection.find({}).sort({ completedAt: -1 }).limit(1000).toArray();
  }

  async close(): Promise<void> {
    await this.client?.close();
    this.client = null;
    this.collection = null;
  }
}
