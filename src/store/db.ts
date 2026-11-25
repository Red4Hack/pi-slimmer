import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { homedir } from "node:os";
import { join, dirname } from "node:path";

// One SQLite db: ~/.pi/agent/cache/pi-slimmer.db (kv: config/usage/inventory as JSON, tel: telemetry). PI_SLIMMER_DIR overrides the base (tests).
const DB_PATH = join(process.env.PI_SLIMMER_DIR ?? join(homedir(), ".pi", "agent"), "cache", "pi-slimmer.db");
let db: DatabaseSync | undefined;
export const getDb = (): DatabaseSync => {
  if (!db) {
    mkdirSync(dirname(DB_PATH), { recursive: true });
    db = new DatabaseSync(DB_PATH);
    db.exec("PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL); CREATE TABLE IF NOT EXISTS tel(ts INTEGER, ev TEXT NOT NULL)");
  }
  return db;
};
