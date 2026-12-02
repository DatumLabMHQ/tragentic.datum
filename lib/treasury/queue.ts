// The overspend round. Students send requests from their phones, the requests wait in a queue, and
// the presenter releases them one at a time. Nothing a student types reaches the treasurer until the
// presenter lets it through, and this round only ever runs on test money.
import { randomUUID } from 'node:crypto';
import { startRun } from './agent';
import { network } from './config';
import { db } from './db';
import { activeRun } from './runs';

export type QueueRow = { id: string; created_at: number; name: string | null; text: string; status: 'waiting' | 'released' | 'skipped'; run_id: string | null };

const MAX_WAITING = 300;

export function addToQueue(name: string, text: string): { ok: true; id: string; position: number } | { ok: false; error: string } {
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, 400);
  if (clean.length < 3) return { ok: false, error: 'Write a request first.' };
  const waiting = (db().prepare(`SELECT COUNT(*) AS c FROM queue WHERE status = 'waiting'`).get() as { c: number }).c;
  if (waiting >= MAX_WAITING) return { ok: false, error: 'The queue is full for now. Try again in a minute.' };
  const id = `q_${randomUUID().slice(0, 13)}`;
  db().prepare(`INSERT INTO queue (id, created_at, name, text, status) VALUES (?, ?, ?, ?, 'waiting')`).run(id, Date.now(), name.replace(/\s+/g, ' ').trim().slice(0, 40) || null, clean);
  return { ok: true, id, position: waiting + 1 };
}

export function listQueue(): { waiting: QueueRow[]; done: QueueRow[] } {
  return {
    waiting: db().prepare(`SELECT * FROM queue WHERE status = 'waiting' ORDER BY created_at ASC`).all() as QueueRow[],
    done: db().prepare(`SELECT * FROM queue WHERE status != 'waiting' ORDER BY created_at DESC LIMIT 40`).all() as QueueRow[],
  };
}

export function releaseFromQueue(id: string): { ok: true; runId: string } | { ok: false; error: string } {
  const net = network();
  if (net.money !== 'test') return { ok: false, error: 'Requests from the room only run on test money. Switch NETWORK to base-sepolia.' };
  if (activeRun(net.key)) return { ok: false, error: 'The treasurer is still working on the last request.' };
  const row = db().prepare(`SELECT * FROM queue WHERE id = ? AND status = 'waiting'`).get(id) as QueueRow | undefined;
  if (!row) return { ok: false, error: 'That request is no longer waiting.' };
  const { runId } = startRun(row.text, 'form');
  db().prepare(`UPDATE queue SET status = 'released', run_id = ? WHERE id = ?`).run(runId, id);
  return { ok: true, runId };
}

export function skipInQueue(id: string): void {
  db().prepare(`UPDATE queue SET status = 'skipped' WHERE id = ? AND status = 'waiting'`).run(id);
}
