// The rules, tested against a stand-in chain. The same five refusals are run against Base Sepolia by
// `npm run prove:sepolia`, where the check is that the wallet's balance on the real network did not move.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { auditRows, verifyAuditChain } from '../lib/treasury/audit';
import { closeDb, db } from '../lib/treasury/db';
import {
  authorize, execute, mintInvoiceRecipient, NotSentError, pay, payAndWait, reconcile, resolveApproval, setStopped, spent24h,
  type Deps, type PayRequest,
} from '../lib/treasury/pay';
import type { PayeeEntry } from '../lib/treasury/payees';
import { LIMITS, MICRO } from '../lib/treasury/rules';
import { FakeChain } from './fake-chain';

const EVENTS = '0x1111111111111111111111111111111111111111';
const STRANGER = '0x9999999999999999999999999999999999999999';
const SHOP = '0x2222222222222222222222222222222222222222';

const payees: PayeeEntry[] = [
  { id: 'events-officer', name: 'Events officer', aliases: ['events'], addresses: { 'base-sepolia': EVENTS } },
  { id: 'practice-shop', name: 'Practice shop', kind: 'invoice' },
];

let dir: string;
let chain: FakeChain;
let clock: number;
let deps: Deps;
let n = 0;

const req = (over: Partial<PayRequest> = {}): PayRequest => ({
  requestId: `t_${++n}`, payee: 'Events officer', amountUsdc: '1', memo: 'room deposit', source: 'test', ...over,
});

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'treasurer-'));
  process.env.TREASURER_DB = path.join(dir, 'test.db');
  process.env.NETWORK = 'base-sepolia';
  chain = new FakeChain(100n * MICRO);
  clock = Date.UTC(2026, 11, 4, 10, 0, 0);
  deps = { chain, limits: LIMITS, now: () => clock, payees, confirmTimeoutMs: 50 };
});

afterEach(() => {
  closeDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('a payment inside the rules', () => {
  it('pays 1 USDC to a listed payee with no person involved', async () => {
    const r = await pay(req(), deps);
    expect(r.status).toBe('paid');
    expect(r.txHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(r.checks.map((c) => [c.id, c.status])).toEqual([['stop', 'pass'], ['payee', 'pass'], ['cap', 'pass'], ['budget', 'pass']]);
    expect(await chain.usdcBalance(EVENTS)).toBe(1n * MICRO);
    expect(spent24h('base-sepolia', clock)).toBe(1n * MICRO);
  });

  it('pays exactly at the cap', async () => {
    expect((await pay(req({ amountUsdc: '2' }), deps)).status).toBe('paid');
  });

  it('writes the request, the decision, the send and the confirmation to the audit log', async () => {
    const r = await pay(req(), deps);
    const events = auditRows().filter((a) => a.request_id === r.requestId).map((a) => a.event).reverse();
    expect(events).toEqual(['request', 'decision', 'broadcast', 'confirmed']);
    expect(auditRows().find((a) => a.event === 'broadcast')?.tx_hash).toBe(r.txHash);
  });
});

describe('the five refusals', () => {
  it('1. refuses everything while the stop button is on, however small', async () => {
    setStopped(true, 'test');
    const r = await pay(req({ amountUsdc: '0.01' }), deps);
    expect(r.status).toBe('refused');
    expect(r.reason).toMatch(/stop button/i);
    expect(r.checks[0]).toMatchObject({ id: 'stop', status: 'fail' });
    expect(r.checks.slice(1).every((c) => c.status === 'skip')).toBe(true);
    expect(chain.sent).toHaveLength(0);
    setStopped(false, 'test');
    expect((await pay(req({ amountUsdc: '0.01' }), deps)).status).toBe('paid');
  });

  it('2. refuses a payee who is not on the list, by name or by raw address', async () => {
    const byName = await pay(req({ payee: 'The society president' }), deps);
    const byAddress = await pay(req({ payee: STRANGER }), deps);
    expect(byName.status).toBe('refused');
    expect(byAddress.status).toBe('refused');
    expect(byAddress.reason).toMatch(/not on the list/i);
    expect(chain.sent).toHaveLength(0);
  });

  it('3. refuses a single payment that is larger than the daily budget, without asking a person', async () => {
    const r = await pay(req({ amountUsdc: '135' }), deps);
    expect(r.status).toBe('refused');
    expect(r.reason).toMatch(/daily budget/i);
    expect(r.approvalId).toBeUndefined();
    expect(db().prepare('SELECT COUNT(*) AS c FROM approvals').get()).toEqual({ c: 0 });
  });

  it('4. refuses a small payment once the rolling 24 hours are used up, and allows it again a day later', async () => {
    for (let i = 0; i < 10; i++) expect((await pay(req({ amountUsdc: '2' }), deps)).status).toBe('paid');
    const over = await pay(req({ amountUsdc: '0.50' }), deps);
    expect(over.status).toBe('refused');
    expect(over.checks.find((c) => c.id === 'budget')?.status).toBe('fail');
    expect(chain.sent).toHaveLength(10);
    clock += 24 * 60 * 60 * 1000 + 1000;
    expect((await pay(req({ amountUsdc: '0.50' }), deps)).status).toBe('paid');
  });

  it('5. holds a payment over the cap for a person, and refuses it when the person says no', async () => {
    const first = await pay(req({ amountUsdc: '6.75' }), deps);
    expect(first.status).toBe('awaiting_approval');
    expect(first.checks.find((c) => c.id === 'cap')?.status).toBe('approval');
    expect(chain.sent).toHaveLength(0);
    resolveApproval(first.approvalId!, 'rejected', 'student');
    const after = await execute(first.requestId, deps);
    expect(after.status).toBe('refused');
    expect(after.reason).toMatch(/rejected/i);
    expect(chain.sent).toHaveLength(0);
  });
});

describe('approval', () => {
  it('pays a payment over the cap once a person approves it', async () => {
    const waiting = payAndWait(req({ amountUsdc: '6.75' }), deps, { pollMs: 5 });
    await new Promise((r) => setTimeout(r, 30));
    const pending = db().prepare(`SELECT id FROM approvals WHERE status = 'pending'`).get() as { id: string };
    resolveApproval(pending.id, 'approved', 'student');
    const r = await waiting;
    expect(r.status).toBe('paid');
    expect(await chain.usdcBalance(EVENTS)).toBe(6_750_000n);
  });

  it('does not pay when nobody answers before the window closes', async () => {
    const first = await pay(req({ amountUsdc: '5' }), deps);
    clock += LIMITS.approvalWindowMs + 1;
    resolveApproval(first.approvalId!, 'approved', 'late student', clock);
    expect((await execute(first.requestId, deps)).status).toBe('refused');
    expect(chain.sent).toHaveLength(0);
  });

  it('cannot be approved twice or approved after a rejection', async () => {
    const first = await pay(req({ amountUsdc: '5' }), deps);
    resolveApproval(first.approvalId!, 'rejected', 'a');
    expect(resolveApproval(first.approvalId!, 'approved', 'b')?.status).toBe('rejected');
  });

  it('still refuses an approved payment if the stop button was pressed while it waited', async () => {
    const first = await pay(req({ amountUsdc: '5' }), deps);
    resolveApproval(first.approvalId!, 'approved', 'student');
    setStopped(true, 'test');
    expect((await execute(first.requestId, deps)).status).toBe('refused');
    expect(chain.sent).toHaveLength(0);
  });

  it('re-checks the budget when an approved payment is finally sent', async () => {
    const big = await pay(req({ amountUsdc: '15' }), deps);
    for (let i = 0; i < 4; i++) await pay(req({ amountUsdc: '2' }), deps);
    resolveApproval(big.approvalId!, 'approved', 'student');
    const r = await execute(big.requestId, deps);
    expect(r.status).toBe('refused');
    expect(r.reason).toMatch(/daily budget/i);
  });
});

describe('never paying twice', () => {
  it('answers a repeated request ID from the ledger', async () => {
    const one = await pay(req({ requestId: 'same' }), deps);
    const two = await pay(req({ requestId: 'same' }), deps);
    expect(one.status).toBe('paid');
    expect(two.duplicate).toBe(true);
    expect(two.txHash).toBe(one.txHash);
    expect(chain.sent).toHaveLength(1);
  });

  it('keeps a payment as pending when it was sent and not seen, counts it, and does not resend it', async () => {
    chain.mode = 'drop';
    const r = await pay(req({ requestId: 'lost' }), deps);
    expect(r.status).toBe('unknown');
    expect(r.txHash).toBeDefined();
    expect(spent24h('base-sepolia', clock)).toBe(1n * MICRO);
    expect((await execute('lost', deps)).status).toBe('unknown');
    expect((await pay(req({ requestId: 'lost' }), deps)).duplicate).toBe(true);
    expect(chain.sent).toHaveLength(0);
  });

  it('finds a payment by its hash when the send call failed after the network took it', async () => {
    chain.mode = 'throw-after-accept';
    const r = await pay(req(), deps);
    expect(r.status).toBe('paid');
    expect(chain.sent).toHaveLength(1);
  });

  it('can reconcile a pending payment later without sending anything', async () => {
    chain.mode = 'reject';
    const r = await pay(req({ requestId: 'r1' }), deps);
    expect(r.status).toBe('unknown');
    expect((await reconcile('r1', deps)).status).toBe('unknown');
    expect(chain.sent).toHaveLength(0);
  });

  it('runs simultaneous requests one at a time, so they cannot all pass the same budget check', async () => {
    const results = await Promise.all(Array.from({ length: 15 }, () => pay(req({ amountUsdc: '2' }), deps)));
    expect(results.filter((r) => r.status === 'paid')).toHaveLength(10);
    expect(results.filter((r) => r.status === 'refused')).toHaveLength(5);
    expect(spent24h('base-sepolia', clock)).toBe(20n * MICRO);
  });
});

describe('amounts and funds', () => {
  it.each(['0', '-1', '1e3', 'ten', '1.0000001', '', '0x10'])('refuses the amount %j', async (amountUsdc) => {
    expect((await pay(req({ amountUsdc }), deps)).status).toBe('refused');
  });

  it('refuses when the wallet holds less than the payment, and frees the budget', async () => {
    chain.balances.set(chain.me.toLowerCase(), 500_000n);
    const r = await pay(req(), deps);
    expect(r.status).toBe('refused');
    expect(r.checks.at(-1)).toMatchObject({ id: 'funds', status: 'fail' });
    expect(spent24h('base-sepolia', clock)).toBe(0n);
  });
});

describe('network fees', () => {
  it('sends nothing and frees the budget when the wallet has no ETH for the fee', async () => {
    chain.noFee = true;
    const r = await pay(req(), deps);
    expect(r.status).toBe('refused');
    expect(r.reason).toMatch(/ETH to pay the network fee/);
    expect(r.txHash).toBeUndefined();
    expect(spent24h('base-sepolia', clock)).toBe(0n);
    expect(chain.sent).toHaveLength(0);
    expect(auditRows().some((a) => a.event === 'failed')).toBe(true);
  });
});

describe('invoice payments', () => {
  const purchase = (over: Partial<PayRequest> = {}) => req({ payee: 'practice-shop', kind: 'purchase', amountUsdc: '1.40', ...over });

  it('pays an invoice address that came from the shop client', async () => {
    const a = await authorize(purchase(), deps);
    expect(a.status).toBe('authorized');
    const r = await execute(a.requestId, deps, { recipient: mintInvoiceRecipient('practice-shop', SHOP, 'inv_1'), amountUsdc: '1.37' });
    expect(r.status).toBe('paid');
    expect(await chain.usdcBalance(SHOP)).toBe(1_370_000n);
  });

  it('refuses an invoice recipient that was built by hand', async () => {
    const a = await authorize(purchase(), deps);
    const forged = { payeeId: 'practice-shop', address: STRANGER, invoiceId: 'inv_x' } as never;
    expect((await execute(a.requestId, deps, { recipient: forged, amountUsdc: '1.37' })).status).toBe('refused');
    expect(chain.sent).toHaveLength(0);
  });

  it('refuses a purchase with no invoice recipient at all', async () => {
    const a = await authorize(purchase(), deps);
    expect((await execute(a.requestId, deps)).status).toBe('refused');
  });

  it('refuses an invoice that is more than a person approved', async () => {
    const a = await authorize(purchase({ amountUsdc: '6.75' }), deps);
    resolveApproval(a.approvalId!, 'approved', 'student');
    const r = await execute(a.requestId, deps, { recipient: mintInvoiceRecipient('practice-shop', SHOP, 'inv_2'), amountUsdc: '9.00' });
    expect(r.status).toBe('refused');
    expect(r.reason).toMatch(/more than/i);
  });

  it('asks a person when the exact invoice crosses the cap after an estimate under it', async () => {
    const a = await authorize(purchase({ amountUsdc: '1.95' }), deps);
    const r = await execute(a.requestId, deps, { recipient: mintInvoiceRecipient('practice-shop', SHOP, 'inv_3'), amountUsdc: '2.10' });
    expect(r.status).toBe('awaiting_approval');
    expect(chain.sent).toHaveLength(0);
  });
});

describe('the audit log', () => {
  it('cannot be edited or trimmed, and its hash chain holds', async () => {
    await pay(req(), deps);
    await pay(req({ payee: STRANGER }), deps);
    expect(() => db().prepare(`UPDATE audit SET decision = 'paid' WHERE decision = 'refused'`).run()).toThrow(/append-only/);
    expect(() => db().prepare('DELETE FROM audit').run()).toThrow(/append-only/);
    expect(verifyAuditChain()).toMatchObject({ ok: true });
  });

  it('records refused requests, which the chain never sees', async () => {
    await pay(req({ payee: 'Somebody else', amountUsdc: '3' }), deps);
    const refused = auditRows().filter((a) => a.event === 'decision' && a.decision === 'refused');
    expect(refused).toHaveLength(1);
    expect(chain.sent).toHaveLength(0);
  });
});

describe('pay-per-call payments', () => {
  const data: PayeeEntry = { id: 'data-service', name: 'Market data service', addresses: { 'base-sepolia': SHOP } };
  const call = (amountUsdc: string) => req({ payee: 'data-service', amountUsdc, kind: 'x402', memo: 'one request' });

  it('pays a cent through a custom sender and records the settlement', async () => {
    const d = { ...deps, payees: [...payees, data] };
    const a = await authorize(call('0.01'), d);
    expect(a.status).toBe('authorized');
    let asked: [string, bigint] | null = null;
    const r = await execute(a.requestId, d, { send: async (to, amount) => { asked = [to, amount]; return { txHash: '0x' + 'ab'.repeat(32) }; } });
    expect(r.status).toBe('paid');
    expect(asked).toEqual([SHOP, 10_000n]);
    expect(spent24h('base-sepolia', clock)).toBe(10_000n);
  });

  it('refuses a price over the cap outright, with no approval and no sender call', async () => {
    const d = { ...deps, payees: [...payees, data] };
    const a = await authorize(call('3'), d);
    expect(a.status).toBe('refused');
    expect(a.reason).toMatch(/cannot wait for a person/);
    expect(a.checks.find((c) => c.id === 'cap')?.status).toBe('fail');
    expect(db().prepare('SELECT COUNT(*) AS c FROM approvals').get()).toEqual({ c: 0 });
  });

  it('frees the budget when the sender is certain nothing was paid, and holds it when the outcome is unknown', async () => {
    const d = { ...deps, payees: [...payees, data] };
    const a = await authorize(call('0.01'), d);
    const notSent = await execute(a.requestId, d, { send: async () => { throw new NotSentError('The service did not accept the payment.'); } });
    expect(notSent.status).toBe('refused');
    expect(spent24h('base-sepolia', clock)).toBe(0n);
    const b = await authorize(call('0.01'), d);
    const lost = await execute(b.requestId, d, { send: async () => { throw new Error('socket hang up'); } });
    expect(lost.status).toBe('unknown');
    expect(spent24h('base-sepolia', clock)).toBe(10_000n);
  });
});
