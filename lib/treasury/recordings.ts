// Recorded runs, for the offline replay. A recording is a plain JSON file under recordings/ that
// holds a snapshot of the treasurer's position and, for each request, every event with its timing.
// Playing one needs nothing but this machine: no chain, no model, no shop.
import fs from 'node:fs';
import path from 'node:path';
import { projectRoot } from './config';
import { getRun, runEvents } from './runs';
import type { TreasuryStatus } from './status';

export type RecordedRun = { prompt: string; source: string; status: string; reply: string; events: { t: number; type: string; data: Record<string, unknown> }[] };
export type Recording = { name: string; title: string; recordedAt: string; simulated: boolean; status: TreasuryStatus; runs: RecordedRun[] };

function dir(): string {
  const d = path.join(projectRoot(), 'recordings');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

const safe = (name: string) => name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

export function listRecordings(): { name: string; title: string; recordedAt: string; network: string; money: string; requests: number; simulated: boolean }[] {
  return fs.readdirSync(dir()).filter((f) => f.endsWith('.json')).map((f) => {
    const r = JSON.parse(fs.readFileSync(path.join(dir(), f), 'utf8')) as Recording;
    return { name: r.name, title: r.title, recordedAt: r.recordedAt, network: r.status.network.label, money: r.status.network.money, requests: r.runs.length, simulated: Boolean(r.simulated) };
  }).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
}

export function loadRecording(name: string): Recording | null {
  const file = path.join(dir(), `${safe(name)}.json`);
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as Recording) : null;
}

export function saveRecording(name: string, title: string, runIds: string[], status: TreasuryStatus, simulated = false): Recording {
  const runs: RecordedRun[] = [];
  for (const id of runIds) {
    const run = getRun(id);
    if (!run) throw new Error(`There is no run ${id}.`);
    const events = runEvents(id);
    const start = events[0]?.at ?? run.created_at;
    runs.push({ prompt: run.prompt, source: run.source, status: run.status, reply: run.reply ?? '', events: events.map((e) => ({ t: e.at - start, type: e.type, data: e.data })) });
  }
  // The snapshot is taken after the runs, so wind the balance and the day's spend back to where they
  // stood before the first of them. The replay then counts forward again as each payment plays.
  let paid = 0;
  for (const run of runs) {
    for (const e of run.events) {
      if (e.type !== 'settled' || e.data.status !== 'confirmed') continue;
      const sent = run.events.find((x) => x.type === 'broadcast' && x.data.requestId === e.data.requestId);
      if (sent) paid += Number(sent.data.amountUsdc);
    }
  }
  const before = {
    ...status,
    pending: [],
    stopped: false,
    usdc: status.usdc === null ? null : (Number(status.usdc) + paid).toFixed(2),
    spent24h: Math.max(0, Number(status.spent24h) - paid).toFixed(2),
  };
  const recording: Recording = { name: safe(name), title, recordedAt: new Date().toISOString(), simulated, status: before, runs };
  fs.writeFileSync(path.join(dir(), `${recording.name}.json`), JSON.stringify(recording, null, 2));
  return recording;
}
