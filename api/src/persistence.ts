import { MongoClient, type Collection, type Db } from "mongodb";
import type { SessionSummary } from "./validation.js";

export type SessionSaveResult =
  | { status: "saved"; session: SessionSummary }
  | { status: "duplicate"; session: SessionSummary }
  | { status: "conflict"; session: SessionSummary };

export type SessionStore = {
  save(session: SessionSummary): Promise<SessionSaveResult>;
  list(): Promise<SessionSummary[]>;
};

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => key !== "_id")
      .sort();
    return `{${keys
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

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

  async save(session: SessionSummary): Promise<SessionSaveResult> {
    const collection = await this.getCollection();
    try {
      await collection.insertOne(session);
      return { status: "saved", session };
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === 11000
      ) {
        const existing = await collection.findOne({ id: session.id });
        if (existing) {
          const matches = canonicalJson(existing) === canonicalJson(session);
          return matches
            ? { status: "duplicate", session: existing }
            : { status: "conflict", session: existing };
        }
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
