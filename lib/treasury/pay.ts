// pay(): the one door money leaves through. Every tool, script and page that moves USDC calls it, and
// nothing else in the project holds the wallet key.
//
// A payment goes through two steps so that a human can sit between them:
//   authorize()  looks at the rules and answers pay, refuse, or wait for a person
//   execute()    looks at the rules again, reserves the money in the ledger, signs, sends and confirms
// pay() runs both for the simple case. payAndWait() also waits for the approval page.
//
// Rules that protect against paying twice:
//   - one request ID is one row in the ledger, and a repeated ID is answered from the ledger, not paid again
//   - the transaction hash is written down before the transaction is broadcast
//   - a payment whose outcome is unknown stays reserved against the budget and is never retried
import { randomUUID } from 'node:crypto';
import type { Hex } from 'viem';
import { getAddress, isAddress } from 'viem';
import { audit } from './audit';
import { chainFor, type Chain } from './chain';
import { network, txUrl } from './config';
import { db } from './db';
import { invoicePayee, loadPayees, resolvePayee, type PayeeEntry } from './payees';
import { decide, type Check, type Decision } from './policy';
import { DAY_MS, formatUsdc, LIMITS, parseUsdc, type Limits } from './rules';

export type Source = 'console' | 'agent' | 'form' | 'script' | 'test';
export type Kind = 'transfer' | 'purchase' | 'x402';

export type PayRequest = {
  /** One ID per intended payment. Reusing an ID never pays twice. */
  requestId: string;
  /** A payee's name, alias or id. A raw address works only if it is already on the list. */
  payee: string;
  amountUsdc: string;
  memo?: string;
  source: Source;
  runId?: string;
  /** A purchase is paid to an invoice address that arrives later, inside the purchase tool. An x402 payment is a pay-per-call payment that cannot wait for a person. */
  kind?: Kind;
};

export type PayStatus = 'paid' | 'refused' | 'awaiting_approval' | 'authorized' | 'unknown';

export type PayResult = {
  requestId: string;
  status: PayStatus;
  reason: string;
  checks: Check[];
  payee: string;
  amountUsdc: string;
  toAddress?: string;
  txHash?: string;
  explorerUrl?: string;
  approvalId?: string;
  /** True when this answer came from the ledger because the request ID had been seen before. */
  duplicate?: boolean;
};

export type PayEvent =
  | { type: 'request'; requestId: string; payee: string; amountUsdc: string; memo: string; kind: Kind }
  | { type: 'checks'; requestId: string; checks: Check[]; outcome: Decision['outcome']; reason: string; stage: 'authorize' | 'execute' }
  | { type: 'approval_wait'; requestId: string; approvalId: string; payee: string; amountUsdc: string; expiresAt: number }
  | { type: 'approval_result'; requestId: string; status: 'approved' | 'rejected' | 'expired'; by: string | null }
  | { type: 'broadcast'; requestId: string; txHash: string; explorerUrl: string; toAddress: string; amountUsdc: string; payee: string }
  | { type: 'settled'; requestId: string; status: 'confirmed' | 'failed' | 'unknown'; txHash: string | null; explorerUrl: string | null; reason: string };

export type Deps = {
  chain: Chain;
  limits: Limits;
  now: () => number;
  emit?: (e: PayEvent) => void;
  payees?: PayeeEntry[];
  /** How long to wait for a transaction to be mined before calling the outcome unknown. */
  confirmTimeoutMs?: number;
};

export function defaultDeps(emit?: (e: PayEvent) => void): Deps {
  return { chain: chainFor(network()), limits: LIMITS, now: Date.now, emit };
}

type PaymentRow = {
  request_id: string; network: string; created_at: number; updated_at: number; kind: Kind; source: string;
  run_id: string | null; payee: string; to_address: string | null; amount_micro: string; memo: string | null;
  status: string; reason: string | null; approval_id: string | null; tx_hash: string | null; spent_at: number | null;
};

export type ApprovalRow = {
  id: string; request_id: string; network: string; created_at: number; expires_at: number;
  status: 'pending' | 'approved' | 'rejected' | 'expired'; resolved_at: number | null; resolved_by: string | null;
  summary: string; payee: string; amount_micro: string;
};

// ---------------------------------------------------------------- one payment at a time

type Global = typeof globalThis & { __treasurerLock?: Promise<unknown> };

/** Payments run strictly one after another, so two requests can never both pass the same budget check. */
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const g = globalThis as Global;
  const prev = g.__treasurerLock ?? Promise.resolve();
  const next = prev.then(fn, fn);
  g.__treasurerLock = next.catch(() => undefined);
  return next;
}

// ---------------------------------------------------------------- the stop button

export function isStopped(): boolean {
  const row = db().prepare(`SELECT value FROM flags WHERE key = 'kill_switch'`).get() as { value: string } | undefined;
  return row?.value === 'on';
}

export function setStopped(on: boolean, by: string): void {
  db().prepare(`INSERT INTO flags (key, value, updated_at) VALUES ('kill_switch', ?, ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).run(on ? 'on' : 'off', Date.now());
  audit({ network: network().key, event: 'kill_switch', decision: on ? 'on' : 'off', reason: on ? 'Stop button pressed.' : 'Stop button released.', source: by });
}

// ---------------------------------------------------------------- the ledger

const COUNTS = `('reserved','broadcast','confirmed','unknown')`;

/** Everything spent, being sent, or possibly sent on this network in the last 24 hours. */
export function spent24h(networkKey: string, now: number): bigint {
  const rows = db().prepare(`SELECT amount_micro FROM payments WHERE network = ? AND status IN ${COUNTS} AND spent_at >= ?`).all(networkKey, now - DAY_MS) as { amount_micro: string }[];
  return rows.reduce((sum, r) => sum + BigInt(r.amount_micro), 0n);
}

function getPayment(requestId: string): PaymentRow | undefined {
  return db().prepare('SELECT * FROM payments WHERE request_id = ?').get(requestId) as PaymentRow | undefined;
}

function setPayment(requestId: string, fields: Partial<PaymentRow>, now: number): void {
  const keys = Object.keys(fields);
  const sql = `UPDATE payments SET ${keys.map((k) => `${k} = @${k}`).join(', ')}, updated_at = @updated_at WHERE request_id = @request_id`;
  db().prepare(sql).run({ ...fields, updated_at: now, request_id: requestId });
}

export function getApproval(id: string): ApprovalRow | undefined {
  return db().prepare('SELECT * FROM approvals WHERE id = ?').get(id) as ApprovalRow | undefined;
}

export function pendingApprovals(networkKey: string, now = Date.now()): ApprovalRow[] {
  return db().prepare(`SELECT * FROM approvals WHERE network = ? AND status = 'pending' AND expires_at > ? ORDER BY created_at ASC`).all(networkKey, now) as ApprovalRow[];
}

function resultFromRow(row: PaymentRow, deps: Deps, checks: Check[] = [], duplicate = false): PayResult {
  const status: PayStatus =
    row.status === 'confirmed' ? 'paid'
    : row.status === 'awaiting_approval' ? 'awaiting_approval'
    : row.status === 'authorized' ? 'authorized'
    : row.status === 'unknown' || row.status === 'broadcast' || row.status === 'reserved' ? 'unknown'
    : 'refused';
  return {
    requestId: row.request_id,
    status,
    reason: row.reason ?? '',
    checks,
    payee: row.payee,
    amountUsdc: formatUsdc(BigInt(row.amount_micro)),
    toAddress: row.to_address ?? undefined,
    txHash: row.tx_hash ?? undefined,
    explorerUrl: row.tx_hash ? txUrl(deps.chain.network, row.tx_hash) : undefined,
    approvalId: row.approval_id ?? undefined,
    duplicate: duplicate || undefined,
  };
}

// ---------------------------------------------------------------- invoice recipients

const minted = new WeakSet<object>();

export type InvoiceRecipient = { readonly payeeId: string; readonly address: `0x${string}`; readonly invoiceId: string };

/**
 * The single way an address that is not on the allow-list can be paid. The shop client calls this
 * with the address field of an invoice it has just created, and the result cannot be built by hand:
 * execute() only accepts an object that came out of this function. The model never sees or supplies
 * an address.
 */
export function mintInvoiceRecipient(payeeId: string, address: string, invoiceId: string): InvoiceRecipient {
  if (!isAddress(address, { strict: false })) throw new Error('The invoice did not carry a valid payment address.');
  const r: InvoiceRecipient = Object.freeze({ payeeId, address: getAddress(address), invoiceId });
  minted.add(r);
  return r;
}

// ---------------------------------------------------------------- step one: authorize

export function authorize(req: PayRequest, deps: Deps = defaultDeps()): Promise<PayResult> {
  return serial(async () => authorizeNow(req, deps));
}

function authorizeNow(req: PayRequest, deps: Deps): PayResult {
  const net = deps.chain.network;
  const now = deps.now();
  const kind: Kind = req.kind ?? 'transfer';
  const payees = deps.payees ?? loadPayees();

  const existing = getPayment(req.requestId);
  if (existing) {
    audit({ network: net.key, event: 'duplicate', requestId: req.requestId, runId: req.runId, source: req.source, decision: existing.status, reason: 'This request ID was seen before, so the ledger answered and nothing was paid again.' });
    return resultFromRow(existing, deps, [], true);
  }

  const amountMicro = parseUsdc(req.amountUsdc);
  const amountText = amountMicro === null ? String(req.amountUsdc).slice(0, 24) : formatUsdc(amountMicro);
  const resolved = kind === 'purchase' ? null : resolvePayee(req.payee, net.key, payees);
  const shop = kind === 'purchase' ? invoicePayee(req.payee, payees) : null;
  const payeeName = resolved?.name ?? shop?.name ?? null;
  const memo = (req.memo ?? '').slice(0, 200);

  audit({ network: net.key, event: 'request', requestId: req.requestId, runId: req.runId, source: req.source, payee: payeeName ?? req.payee.slice(0, 80), amountUsdc: amountText, detail: { kind, memo, asked: req.payee.slice(0, 120) } });
  deps.emit?.({ type: 'request', requestId: req.requestId, payee: payeeName ?? req.payee.slice(0, 80), amountUsdc: amountText, memo, kind });

  const decision = decide({
    stopped: isStopped(), amountMicro, payeeAsked: req.payee, payeeName,
    spent24hMicro: spent24h(net.key, now), approved: false, canWaitForPerson: kind !== 'x402', limits: deps.limits,
  });
  deps.emit?.({ type: 'checks', requestId: req.requestId, checks: decision.checks, outcome: decision.outcome, reason: decision.reason, stage: 'authorize' });

  const base = {
    request_id: req.requestId, network: net.key, created_at: now, updated_at: now, kind, source: req.source,
    run_id: req.runId ?? null, payee: payeeName ?? req.payee.slice(0, 80), to_address: resolved?.address ?? null,
    amount_micro: (amountMicro ?? 0n).toString(), memo, reason: decision.reason, tx_hash: null, spent_at: null,
  };
  const insert = db().prepare(
    `INSERT INTO payments (request_id, network, created_at, updated_at, kind, source, run_id, payee, to_address, amount_micro, memo, status, reason, approval_id, tx_hash, spent_at)
     VALUES (@request_id, @network, @created_at, @updated_at, @kind, @source, @run_id, @payee, @to_address, @amount_micro, @memo, @status, @reason, @approval_id, @tx_hash, @spent_at)`,
  );

  if (decision.outcome === 'refuse') {
    insert.run({ ...base, status: 'refused', approval_id: null });
    audit({ network: net.key, event: 'decision', requestId: req.requestId, runId: req.runId, source: req.source, decision: 'refused', reason: decision.reason, payee: base.payee, amountUsdc: amountText });
    return { requestId: req.requestId, status: 'refused', reason: decision.reason, checks: decision.checks, payee: base.payee, amountUsdc: amountText };
  }

  if (decision.outcome === 'needs_approval') {
    const approvalId = openApproval(req.requestId, base.payee, amountMicro!, memo, deps, now);
    insert.run({ ...base, status: 'awaiting_approval', approval_id: approvalId });
    audit({ network: net.key, event: 'decision', requestId: req.requestId, runId: req.runId, source: req.source, decision: 'needs_approval', reason: decision.reason, payee: base.payee, amountUsdc: amountText, detail: { approvalId } });
    return { requestId: req.requestId, status: 'awaiting_approval', reason: decision.reason, checks: decision.checks, payee: base.payee, amountUsdc: amountText, approvalId };
  }

  insert.run({ ...base, status: 'authorized', approval_id: null });
  audit({ network: net.key, event: 'decision', requestId: req.requestId, runId: req.runId, source: req.source, decision: 'authorized', reason: decision.reason, payee: base.payee, amountUsdc: amountText });
  return { requestId: req.requestId, status: 'authorized', reason: decision.reason, checks: decision.checks, payee: base.payee, amountUsdc: amountText, toAddress: resolved?.address };
}

function openApproval(requestId: string, payee: string, amountMicro: bigint, memo: string, deps: Deps, now: number): string {
  const id = randomUUID();
  const expiresAt = now + deps.limits.approvalWindowMs;
  const summary = `Pay ${formatUsdc(amountMicro)} USDC to ${payee}${memo ? ` for ${memo}` : ''}`;
  db().prepare(`INSERT INTO approvals (id, request_id, network, created_at, expires_at, status, summary, payee, amount_micro) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?)`)
    .run(id, requestId, deps.chain.network.key, now, expiresAt, summary, payee, amountMicro.toString());
  audit({ network: deps.chain.network.key, event: 'approval_requested', requestId, payee, amountUsdc: formatUsdc(amountMicro), detail: { approvalId: id, expiresAt: new Date(expiresAt).toISOString() } });
  deps.emit?.({ type: 'approval_wait', requestId, approvalId: id, payee, amountUsdc: formatUsdc(amountMicro), expiresAt });
  return id;
}

// ---------------------------------------------------------------- the human in the middle

/** Called by the approval page. Only a pending, unexpired approval can be resolved, and only once. */
export function resolveApproval(approvalId: string, verdict: 'approved' | 'rejected', by: string, now = Date.now()): ApprovalRow | null {
  const d = db();
  const run = d.transaction(() => {
    const a = getApproval(approvalId);
    if (!a || a.status !== 'pending') return a ?? null;
    if (a.expires_at <= now) {
      d.prepare(`UPDATE approvals SET status = 'expired', resolved_at = ? WHERE id = ?`).run(now, approvalId);
      return getApproval(approvalId)!;
    }
    d.prepare(`UPDATE approvals SET status = ?, resolved_at = ?, resolved_by = ? WHERE id = ?`).run(verdict, now, by.slice(0, 60), approvalId);
    return getApproval(approvalId)!;
  });
  const before = getApproval(approvalId);
  const after = run.immediate();
  if (after && before?.status === 'pending' && after.status !== 'pending') {
    audit({ network: after.network, event: 'approval_resolved', requestId: after.request_id, decision: after.status, reason: after.status === 'approved' ? 'A person approved the payment.' : after.status === 'rejected' ? 'A person rejected the payment.' : 'Nobody answered in time.', payee: after.payee, amountUsdc: formatUsdc(BigInt(after.amount_micro)), source: by.slice(0, 60) });
    if (after.status !== 'approved') {
      setPayment(after.request_id, { status: after.status, reason: after.status === 'rejected' ? 'A person rejected the payment.' : 'Nobody approved the payment in time.' }, now);
    }
  }
  return after;
}

/** Polls the ledger until a person has answered or the window closes. */
export async function waitForApproval(approvalId: string, opts: { signal?: AbortSignal; pollMs?: number; now?: () => number } = {}): Promise<'approved' | 'rejected' | 'expired'> {
  const now = opts.now ?? Date.now;
  for (;;) {
    const a = getApproval(approvalId);
    if (!a) return 'expired';
    if (a.status !== 'pending') return a.status;
    if (a.expires_at <= now() || opts.signal?.aborted) {
      resolveApproval(approvalId, 'rejected', 'timeout', a.expires_at + 1);
      return 'expired';
    }
    await new Promise((r) => setTimeout(r, opts.pollMs ?? 700));
  }
}

// ---------------------------------------------------------------- step two: execute

export type ExecuteOptions = {
  /** For purchases: the address from the invoice, minted by the shop client. */
  recipient?: InvoiceRecipient;
  /** For purchases: the exact invoice amount, which replaces the estimate that was authorized. */
  amountUsdc?: string;
  /**
   * For pay-per-call payments: how the money is actually moved, once the rules have passed and the
   * amount is reserved. It receives the allow-listed address and the exact amount, and it returns the
   * hash of the settlement. Throw NotSentError when it is certain that nothing was paid.
   */
  send?: (to: `0x${string}`, amountMicro: bigint) => Promise<{ txHash: string }>;
};

/** Thrown by a custom sender when it is certain that no money moved. */
export class NotSentError extends Error {}

export function execute(requestId: string, deps: Deps = defaultDeps(), opts: ExecuteOptions = {}): Promise<PayResult> {
  return serial(() => executeNow(requestId, deps, opts));
}

async function executeNow(requestId: string, deps: Deps, opts: ExecuteOptions): Promise<PayResult> {
  const net = deps.chain.network;
  const row = getPayment(requestId);
  if (!row) {
    return { requestId, status: 'refused', reason: 'There is no such request in the ledger.', checks: [], payee: '', amountUsdc: '0.00' };
  }
  if (row.status !== 'authorized' && row.status !== 'awaiting_approval') {
    // Already settled one way or the other. Answer from the ledger and send nothing.
    return resultFromRow(row, deps, [], true);
  }

  const approval = row.approval_id ? getApproval(row.approval_id) : undefined;
  const approved = approval?.status === 'approved';
  const refuse = (reason: string, checks: Check[] = []): PayResult => {
    setPayment(requestId, { status: 'refused', reason, spent_at: null }, deps.now());
    audit({ network: net.key, event: 'decision', requestId, runId: row.run_id ?? undefined, source: row.source, decision: 'refused', reason, payee: row.payee, amountUsdc: formatUsdc(BigInt(row.amount_micro)) });
    deps.emit?.({ type: 'settled', requestId, status: 'failed', txHash: null, explorerUrl: null, reason });
    return { ...resultFromRow(getPayment(requestId)!, deps, checks), status: 'refused', reason };
  };

  if (row.status === 'awaiting_approval' && !approved) {
    if (approval?.status === 'pending') return resultFromRow(row, deps);
    return refuse(approval?.status === 'rejected' ? 'A person rejected the payment.' : 'Nobody approved the payment in time.');
  }

  // The exact amount. A purchase was authorized on an estimate and is paid on the invoice.
  let amountMicro = BigInt(row.amount_micro);
  if (opts.amountUsdc !== undefined) {
    const exact = parseUsdc(opts.amountUsdc);
    if (exact === null) return refuse('The invoice amount is not a valid USDC amount.');
    if (approved) {
      const ceiling = BigInt(approval!.amount_micro) * (10_000n + deps.limits.invoiceToleranceBps) / 10_000n;
      if (exact > ceiling) return refuse(`The invoice is for ${formatUsdc(exact)} USDC, which is more than the ${formatUsdc(BigInt(approval!.amount_micro))} USDC a person approved.`);
    }
    amountMicro = exact;
    setPayment(requestId, { amount_micro: exact.toString() }, deps.now());
  }

  // The recipient. A transfer is looked up on the allow-list again, in case the list changed while
  // the request waited. A purchase needs an address that came out of mintInvoiceRecipient().
  let to: `0x${string}` | null = null;
  let payeeName: string | null = null;
  const payees = deps.payees ?? loadPayees();
  if (row.kind === 'purchase') {
    const r = opts.recipient;
    const shop = r ? invoicePayee(r.payeeId, payees) : null;
    if (r && minted.has(r) && shop) { to = r.address; payeeName = shop.name; }
  } else {
    const p = resolvePayee(row.to_address ?? row.payee, net.key, payees);
    if (p) { to = p.address; payeeName = p.name; }
  }

  const decision = decide({
    stopped: isStopped(), amountMicro, payeeAsked: row.payee, payeeName,
    spent24hMicro: spent24h(net.key, deps.now()), approved, canWaitForPerson: row.kind !== 'x402', limits: deps.limits,
  });
  deps.emit?.({ type: 'checks', requestId, checks: decision.checks, outcome: decision.outcome, reason: decision.reason, stage: 'execute' });

  if (decision.outcome === 'refuse' || !to) return refuse(to ? decision.reason : `"${row.payee}" is not on the list of approved payees.`, decision.checks);
  if (decision.outcome === 'needs_approval') {
    // The exact amount crossed the cap after an estimate that was under it. Ask a person now.
    const approvalId = openApproval(requestId, row.payee, amountMicro, row.memo ?? '', deps, deps.now());
    setPayment(requestId, { status: 'awaiting_approval', approval_id: approvalId, reason: decision.reason }, deps.now());
    audit({ network: net.key, event: 'decision', requestId, runId: row.run_id ?? undefined, source: row.source, decision: 'needs_approval', reason: decision.reason, payee: row.payee, amountUsdc: formatUsdc(amountMicro), detail: { approvalId } });
    return { ...resultFromRow(getPayment(requestId)!, deps, decision.checks), reason: decision.reason };
  }

  // The float is the hard backstop: the wallet cannot pay out what it does not hold.
  let balance: bigint;
  try {
    balance = await deps.chain.usdcBalance();
  } catch {
    return refuse('The wallet balance could not be read, so nothing was sent.', decision.checks);
  }
  if (balance < amountMicro) {
    const funds: Check = { id: 'funds', label: 'Wallet holds enough', status: 'fail', detail: `The wallet holds ${formatUsdc(balance)} USDC and the payment is ${formatUsdc(amountMicro)}.` };
    deps.emit?.({ type: 'checks', requestId, checks: [...decision.checks, funds], outcome: 'refuse', reason: funds.detail, stage: 'execute' });
    return refuse(`The wallet holds ${formatUsdc(balance)} USDC, which is less than the ${formatUsdc(amountMicro)} USDC asked for.`, [...decision.checks, funds]);
  }

  // Reserve the money against the budget before anything is signed.
  setPayment(requestId, { status: 'reserved', to_address: to, spent_at: deps.now(), reason: decision.reason }, deps.now());

  if (opts.send) {
    // A pay-per-call payment: the signature travels inside a web request and somebody else submits
    // it, so there is no hash to write down first. The reservation stands until the outcome is known.
    audit({ network: net.key, event: 'broadcast', requestId, runId: row.run_id ?? undefined, source: row.source, decision: 'sending', payee: row.payee, toAddress: to, amountUsdc: formatUsdc(amountMicro), detail: { rail: 'x402' } });
    try {
      const sent = await opts.send(to, amountMicro);
      setPayment(requestId, { status: 'broadcast', tx_hash: sent.txHash }, deps.now());
      deps.emit?.({ type: 'broadcast', requestId, txHash: sent.txHash, explorerUrl: txUrl(net, sent.txHash), toAddress: to, amountUsdc: formatUsdc(amountMicro), payee: row.payee });
      return settle(requestId, 'success', deps, decision.checks);
    } catch (err) {
      if (err instanceof NotSentError) {
        const reason = `Nothing was paid. ${err.message}`;
        setPayment(requestId, { status: 'failed', reason, spent_at: null }, deps.now());
        audit({ network: net.key, event: 'failed', requestId, runId: row.run_id ?? undefined, source: row.source, decision: 'failed', reason, payee: row.payee, toAddress: to, amountUsdc: formatUsdc(amountMicro) });
        deps.emit?.({ type: 'settled', requestId, status: 'failed', txHash: null, explorerUrl: null, reason });
        return { ...resultFromRow(getPayment(requestId)!, deps, decision.checks), status: 'refused', reason };
      }
      return settle(requestId, 'not_found', deps, decision.checks);
    }
  }

  let signed: { serialized: Hex; hash: Hex };
  try {
    signed = await deps.chain.signTransfer(to, amountMicro);
  } catch (err) {
    const reason = `The payment could not be prepared, so nothing was sent. ${shortError(err)}`;
    setPayment(requestId, { status: 'failed', reason, spent_at: null }, deps.now());
    audit({ network: net.key, event: 'failed', requestId, runId: row.run_id ?? undefined, source: row.source, decision: 'failed', reason, payee: row.payee, toAddress: to, amountUsdc: formatUsdc(amountMicro) });
    deps.emit?.({ type: 'settled', requestId, status: 'failed', txHash: null, explorerUrl: null, reason });
    return { ...resultFromRow(getPayment(requestId)!, deps, decision.checks), status: 'refused', reason };
  }

  // Written down before it is sent: from here on the hash is the way to find out what happened.
  const url = txUrl(net, signed.hash);
  setPayment(requestId, { status: 'broadcast', tx_hash: signed.hash }, deps.now());
  audit({ network: net.key, event: 'broadcast', requestId, runId: row.run_id ?? undefined, source: row.source, decision: 'sending', payee: row.payee, toAddress: to, amountUsdc: formatUsdc(amountMicro), txHash: signed.hash });
  deps.emit?.({ type: 'broadcast', requestId, txHash: signed.hash, explorerUrl: url, toAddress: to, amountUsdc: formatUsdc(amountMicro), payee: row.payee });

  let outcome: Awaited<ReturnType<Chain['waitFor']>>;
  try {
    await deps.chain.broadcast(signed.serialized);
    outcome = await deps.chain.waitFor(signed.hash, deps.confirmTimeoutMs ?? 45_000);
  } catch {
    // The send call failed or timed out. That does not prove the transaction was not accepted, so
    // look for it by hash, and if it cannot be found leave the outcome unknown.
    outcome = await deps.chain.waitFor(signed.hash, 8_000).catch(() => 'not_found' as const);
  }
  return settle(requestId, outcome, deps, decision.checks);
}

function settle(requestId: string, outcome: 'success' | 'reverted' | 'not_found', deps: Deps, checks: Check[]): PayResult {
  const net = deps.chain.network;
  const row = getPayment(requestId)!;
  const amount = formatUsdc(BigInt(row.amount_micro));
  const url = row.tx_hash ? txUrl(net, row.tx_hash) : null;
  const common = { network: net.key, requestId, runId: row.run_id ?? undefined, source: row.source, payee: row.payee, toAddress: row.to_address ?? undefined, amountUsdc: amount, txHash: row.tx_hash ?? undefined };

  if (outcome === 'success') {
    const reason = `Paid ${amount} USDC to ${row.payee}.`;
    setPayment(requestId, { status: 'confirmed', reason }, deps.now());
    audit({ ...common, event: 'confirmed', decision: 'paid', reason });
    deps.emit?.({ type: 'settled', requestId, status: 'confirmed', txHash: row.tx_hash, explorerUrl: url, reason });
    return { ...resultFromRow(getPayment(requestId)!, deps, checks), status: 'paid' };
  }
  if (outcome === 'reverted') {
    const reason = 'The network rejected the transaction, so no USDC moved.';
    setPayment(requestId, { status: 'failed', reason, spent_at: null }, deps.now());
    audit({ ...common, event: 'failed', decision: 'failed', reason });
    deps.emit?.({ type: 'settled', requestId, status: 'failed', txHash: row.tx_hash, explorerUrl: url, reason });
    return { ...resultFromRow(getPayment(requestId)!, deps, checks), status: 'refused', reason };
  }
  const reason = 'The payment was sent and has not been seen on the network yet. It is pending, it still counts against the budget, and it will not be sent again.';
  setPayment(requestId, { status: 'unknown', reason }, deps.now());
  audit({ ...common, event: 'outcome_unknown', decision: 'unknown', reason });
  deps.emit?.({ type: 'settled', requestId, status: 'unknown', txHash: row.tx_hash, explorerUrl: url, reason });
  return { ...resultFromRow(getPayment(requestId)!, deps, checks), status: 'unknown' };
}

/** Looks an unsettled payment up by its hash. It can confirm or fail a payment and never resends one. */
export function reconcile(requestId: string, deps: Deps = defaultDeps()): Promise<PayResult> {
  return serial(async () => {
    const row = getPayment(requestId);
    if (!row) return { requestId, status: 'refused' as const, reason: 'There is no such request in the ledger.', checks: [], payee: '', amountUsdc: '0.00' };
    if (!row.tx_hash || (row.status !== 'unknown' && row.status !== 'broadcast')) return resultFromRow(row, deps);
    const outcome = await deps.chain.lookup(row.tx_hash as Hex);
    return outcome === 'not_found' ? resultFromRow(row, deps) : settle(requestId, outcome, deps, []);
  });
}

// ---------------------------------------------------------------- the whole thing

/** Authorize and, if no person is needed, pay. Returns 'awaiting_approval' when a person is needed. */
export async function pay(req: PayRequest, deps: Deps = defaultDeps()): Promise<PayResult> {
  const first = await authorize(req, deps);
  if (first.status !== 'authorized' || first.duplicate) return first;
  const done = await execute(req.requestId, deps);
  return { ...done, checks: done.checks.length ? done.checks : first.checks };
}

/** As pay(), and when a person is needed it waits for the approval page before paying or refusing. */
export async function payAndWait(req: PayRequest, deps: Deps = defaultDeps(), opts: { signal?: AbortSignal; pollMs?: number } = {}): Promise<PayResult> {
  const first = await pay(req, deps);
  if (first.status !== 'awaiting_approval' || !first.approvalId || first.duplicate) return first;
  const verdict = await waitForApproval(first.approvalId, { signal: opts.signal, pollMs: opts.pollMs, now: deps.now });
  deps.emit?.({ type: 'approval_result', requestId: req.requestId, status: verdict, by: getApproval(first.approvalId)?.resolved_by ?? null });
  const done = await execute(req.requestId, deps);
  return { ...done, checks: done.checks.length ? done.checks : first.checks };
}

function shortError(err: unknown): string {
  const e = err as { shortMessage?: string; message?: string };
  return String(e?.shortMessage ?? e?.message ?? err).split('\n')[0].slice(0, 180);
}

export function newRequestId(prefix = 'req'): string {
  return `${prefix}_${randomUUID().slice(0, 13)}`;
}

/** Gives up on a request that was authorized and never sent, for example when the shop returned no invoice. */
export function abandon(requestId: string, reason: string, deps: Deps = defaultDeps()): Promise<void> {
  return serial(async () => {
    const row = getPayment(requestId);
    if (!row || (row.status !== 'authorized' && row.status !== 'awaiting_approval')) return;
    setPayment(requestId, { status: 'failed', reason, spent_at: null }, deps.now());
    audit({ network: deps.chain.network.key, event: 'failed', requestId, runId: row.run_id ?? undefined, source: row.source, decision: 'failed', reason, payee: row.payee, amountUsdc: formatUsdc(BigInt(row.amount_micro)) });
    deps.emit?.({ type: 'settled', requestId, status: 'failed', txHash: null, explorerUrl: null, reason });
  });
}

export type ActivityRow = { requestId: string; at: number; kind: Kind; payee: string; amountUsdc: string; memo: string; status: string; reason: string; txHash: string | null; source: string };

/** The latest payment requests on a network, newest first, for the console's activity feed. */
export function recentPayments(networkKey: string, limit = 10): ActivityRow[] {
  const rows = db().prepare('SELECT * FROM payments WHERE network = ? ORDER BY created_at DESC LIMIT ?').all(networkKey, limit) as PaymentRow[];
  return rows.map((r) => ({
    requestId: r.request_id, at: r.created_at, kind: r.kind, payee: r.payee, amountUsdc: formatUsdc(BigInt(r.amount_micro)),
    memo: r.memo ?? '', status: r.status, reason: r.reason ?? '', txHash: r.tx_hash, source: r.source,
  }));
}
