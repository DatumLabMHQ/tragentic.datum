// One SQLite file holds the ledger, the audit log, approvals, runs and the request queue.
// SQLite is synchronous here, so a budget check and the row that reserves the money happen in one
// step with nothing able to run in between.
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './config';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS audit (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  network TEXT NOT NULL,
  request_id TEXT,
  run_id TEXT,
  source TEXT,
  event TEXT NOT NULL,
  decision TEXT,
  reason TEXT,
  payee TEXT,
  to_address TEXT,
  amount_usdc TEXT,
  tx_hash TEXT,
  detail TEXT,
  prev_hash TEXT NOT NULL,
  hash TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit
BEGIN SELECT RAISE(ABORT, 'the audit log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit
BEGIN SELECT RAISE(ABORT, 'the audit log is append-only'); END;

CREATE TABLE IF NOT EXISTS payments (
  request_id TEXT PRIMARY KEY,
  network TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  kind TEXT NOT NULL,
  source TEXT NOT NULL,
  run_id TEXT,
  payee TEXT NOT NULL,
  to_address TEXT,
  amount_micro TEXT NOT NULL,
  memo TEXT,
  status TEXT NOT NULL,
  reason TEXT,
  approval_id TEXT,
  tx_hash TEXT,
  spent_at INTEGER
);
CREATE INDEX IF NOT EXISTS payments_spend ON payments (network, spent_at);

CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL,
  network TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL,
  resolved_at INTEGER,
  resolved_by TEXT,
  summary TEXT NOT NULL,
  payee TEXT NOT NULL,
  amount_micro TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS flags (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  network TEXT NOT NULL,
  source TEXT NOT NULL,
  prompt TEXT NOT NULL,
  status TEXT NOT NULL,
  reply TEXT
);
CREATE TABLE IF NOT EXISTS run_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  type TEXT NOT NULL,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS run_events_run ON run_events (run_id, id);

CREATE TABLE IF NOT EXISTS queue (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  name TEXT,
  text TEXT NOT NULL,
  status TEXT NOT NULL,
  run_id TEXT
);
`;

type Global = typeof globalThis & { __treasurerDb?: Map<string, Database.Database> };

export function dbPath(): string {
  return process.env.TREASURER_DB ?? path.join(dataDir(), 'treasurer.db');
}

/** One connection per file for the life of the process, shared by every route and tool. */
export function db(): Database.Database {
  const g = globalThis as Global;
  g.__treasurerDb ??= new Map();
  const file = dbPath();
  let handle = g.__treasurerDb.get(file);
  if (!handle) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    handle = new Database(file);
    handle.pragma('journal_mode = WAL');
    handle.pragma('busy_timeout = 5000');
    handle.exec(SCHEMA);
    g.__treasurerDb.set(file, handle);
  }
  return handle;
}

/** Tests open a fresh file each time and close it afterwards. */
export function closeDb(): void {
  const g = globalThis as Global;
  for (const h of g.__treasurerDb?.values() ?? []) h.close();
  g.__treasurerDb?.clear();
}
