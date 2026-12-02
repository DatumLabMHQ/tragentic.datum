// A run is one request typed into the console (or released from the queue) and everything that
// followed from it. Its events are rows in the database, which is what lets the console poll over
// plain HTTP and what lets a finished run be saved and replayed with the network unplugged.
import { randomUUID } from 'node:crypto';
import { db } from './db';

export type RunEvent = { id: number; at: number; type: string; data: Record<string, unknown> };
export type RunRow = { id: string; created_at: number; network: string; source: string; prompt: string; status: 'running' | 'done' | 'error'; reply: string | null };

export function createRun(networkKey: string, prompt: string, source: string): string {
  const id = `run_${randomUUID().slice(0, 13)}`;
  db().prepare(`INSERT INTO runs (id, created_at, network, source, prompt, status) VALUES (?, ?, ?, ?, ?, 'running')`).run(id, Date.now(), networkKey, source, prompt);
  emitRun(id, 'prompt', { text: prompt, source });
  return id;
}

export function emitRun(runId: string, type: string, data: Record<string, unknown> = {}): void {
  db().prepare('INSERT INTO run_events (run_id, at, type, data) VALUES (?, ?, ?, ?)').run(runId, Date.now(), type, JSON.stringify(data));
}

export function finishRun(runId: string, status: 'done' | 'error', reply: string): void {
  db().prepare('UPDATE runs SET status = ?, reply = ? WHERE id = ?').run(status, reply, runId);
  emitRun(runId, status === 'done' ? 'done' : 'error', { text: reply });
}

export function getRun(runId: string): RunRow | undefined {
  return db().prepare('SELECT * FROM runs WHERE id = ?').get(runId) as RunRow | undefined;
}

export function runEvents(runId: string, afterId = 0): RunEvent[] {
  const rows = db().prepare('SELECT id, at, type, data FROM run_events WHERE run_id = ? AND id > ? ORDER BY id ASC').all(runId, afterId) as { id: number; at: number; type: string; data: string }[];
  return rows.map((r) => ({ id: r.id, at: r.at, type: r.type, data: JSON.parse(r.data) }));
}

export function recentRuns(networkKey: string, limit = 20): RunRow[] {
  return db().prepare('SELECT * FROM runs WHERE network = ? ORDER BY created_at DESC LIMIT ?').all(networkKey, limit) as RunRow[];
}

export function activeRun(networkKey: string): RunRow | undefined {
  return db().prepare(`SELECT * FROM runs WHERE network = ? AND status = 'running' ORDER BY created_at DESC LIMIT 1`).get(networkKey) as RunRow | undefined;
}
