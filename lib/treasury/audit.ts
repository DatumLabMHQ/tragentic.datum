// The audit log: one row for every request, every decision and every transaction, written before and
// after each payment. Rows can be added and never changed (the database refuses updates and deletes),
// and each row carries the hash of the one before it, so a missing or edited row breaks the chain.
import { createHash } from 'node:crypto';
import { db } from './db';

export type AuditEvent =
  | 'request' | 'decision' | 'approval_requested' | 'approval_resolved' | 'broadcast' | 'confirmed'
  | 'outcome_unknown' | 'failed' | 'duplicate' | 'kill_switch' | 'tool_call' | 'invoice' | 'delivery' | 'note';

export type AuditInput = {
  network: string;
  event: AuditEvent;
  requestId?: string;
  runId?: string;
  source?: string;
  decision?: string;
  reason?: string;
  payee?: string;
  toAddress?: string;
  amountUsdc?: string;
  txHash?: string;
  /** Extra facts as JSON. Never a key, never a gift card code. */
  detail?: Record<string, unknown>;
};

export type AuditRow = {
  seq: number; at: string; network: string; request_id: string | null; run_id: string | null;
  source: string | null; event: string; decision: string | null; reason: string | null;
  payee: string | null; to_address: string | null; amount_usdc: string | null; tx_hash: string | null;
  detail: string | null; prev_hash: string; hash: string;
};

const GENESIS = '0'.repeat(64);

function digest(prev: string, fields: unknown[]): string {
  return createHash('sha256').update(prev).update(JSON.stringify(fields)).digest('hex');
}

function fieldsOf(r: Omit<AuditRow, 'seq' | 'prev_hash' | 'hash'>): unknown[] {
  return [r.at, r.network, r.request_id, r.run_id, r.source, r.event, r.decision, r.reason, r.payee, r.to_address, r.amount_usdc, r.tx_hash, r.detail];
}

export function audit(input: AuditInput): AuditRow {
  const d = db();
  const row = {
    at: new Date().toISOString(),
    network: input.network,
    request_id: input.requestId ?? null,
    run_id: input.runId ?? null,
    source: input.source ?? null,
    event: input.event,
    decision: input.decision ?? null,
    reason: input.reason ?? null,
    payee: input.payee ?? null,
    to_address: input.toAddress ?? null,
    amount_usdc: input.amountUsdc ?? null,
    tx_hash: input.txHash ?? null,
    detail: input.detail ? JSON.stringify(input.detail) : null,
  };
  const write = d.transaction(() => {
    const last = d.prepare('SELECT hash FROM audit ORDER BY seq DESC LIMIT 1').get() as { hash: string } | undefined;
    const prev = last?.hash ?? GENESIS;
    const hash = digest(prev, fieldsOf(row));
    const info = d.prepare(
      `INSERT INTO audit (at, network, request_id, run_id, source, event, decision, reason, payee, to_address, amount_usdc, tx_hash, detail, prev_hash, hash)
       VALUES (@at, @network, @request_id, @run_id, @source, @event, @decision, @reason, @payee, @to_address, @amount_usdc, @tx_hash, @detail, @prev_hash, @hash)`,
    ).run({ ...row, prev_hash: prev, hash });
    return { seq: Number(info.lastInsertRowid), ...row, prev_hash: prev, hash };
  });
  return write.immediate();
}

export function auditRows(opts: { network?: string; limit?: number; sinceSeq?: number } = {}): AuditRow[] {
  const where: string[] = [];
  const args: Record<string, unknown> = {};
  if (opts.network) { where.push('network = @network'); args.network = opts.network; }
  if (opts.sinceSeq) { where.push('seq > @since'); args.since = opts.sinceSeq; }
  const sql = `SELECT * FROM audit ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY seq DESC ${opts.limit ? 'LIMIT ' + Math.floor(opts.limit) : ''}`;
  return db().prepare(sql).all(args) as AuditRow[];
}

/** Walks the whole log and reports the first row whose hash does not follow from the one before. */
export function verifyAuditChain(): { ok: true; rows: number } | { ok: false; brokenAtSeq: number } {
  const rows = db().prepare('SELECT * FROM audit ORDER BY seq ASC').all() as AuditRow[];
  let prev = GENESIS;
  for (const r of rows) {
    if (r.prev_hash !== prev || r.hash !== digest(prev, fieldsOf(r))) return { ok: false, brokenAtSeq: r.seq };
    prev = r.hash;
  }
  return { ok: true, rows: rows.length };
}

const CSV_COLUMNS = ['seq', 'at', 'network', 'request_id', 'source', 'event', 'decision', 'reason', 'payee', 'to_address', 'amount_usdc', 'tx_hash'] as const;

/** The log as a CSV for the notebook. It has no secrets in it by construction. */
export function auditCsv(network: string): string {
  const rows = db().prepare('SELECT * FROM audit WHERE network = ? ORDER BY seq ASC').all(network) as AuditRow[];
  const cell = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [CSV_COLUMNS.join(','), ...rows.map((r) => CSV_COLUMNS.map((c) => cell(r[c])).join(','))].join('\n') + '\n';
}
