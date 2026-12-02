// Act three, tested against the practice shop and a stand-in chain: the £1 card needs nobody, the
// £5 card waits for a person before any invoice exists, and the £100 card never reaches the shop.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generatePrivateKey } from 'viem/accounts';
import { auditRows } from '../lib/treasury/audit';
import { closeDb, db } from '../lib/treasury/db';
import { resolveApproval, type Deps } from '../lib/treasury/pay';
import { buyGiftCard, type PurchaseEvent } from '../lib/treasury/purchase';
import { LIMITS, MICRO } from '../lib/treasury/rules';
import { getShop, readInvoiceAmount, type Shop } from '../lib/treasury/shop';
import { maskRedemption, readVault } from '../lib/treasury/vault';
import { FakeChain } from './fake-chain';

let dir: string;
let chain: FakeChain;
let deps: Deps;
let shop: Shop;
let invoices: number;
let events: PurchaseEvent[];

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'treasurer-buy-'));
  process.env.TREASURER_DB = path.join(dir, 'test.db');
  process.env.TREASURER_DATA_DIR = dir;
  process.env.NETWORK = 'base-sepolia';
  process.env.BITREFILL_MODE = 'practice';
  process.env.GBP_USD_ESTIMATE = '1.35';
  process.env.SEPOLIA_PRACTICE_SHOP_KEY = generatePrivateKey();
  chain = new FakeChain(100n * MICRO);
  deps = { chain, limits: LIMITS, now: Date.now, confirmTimeoutMs: 50 };
  const real = getShop();
  invoices = 0;
  shop = { ...real, mode: real.mode, payeeId: real.payeeId, label: real.label, pollMs: 20,
    estimate: (b, a) => real.estimate(b, a),
    createInvoice: (b, a) => { invoices++; return real.createInvoice(b, a); },
    invoiceState: async (i) => { const s = await real.invoiceState(i); return s.status === 'unpaid' ? s : { status: 'complete', done: true, failed: false, redemption: { code: 'PRACTICE-GREGGS-1A2B3C4D' } }; },
    notePaid: (id) => real.notePaid?.(id) };
  events = [];
});

afterEach(() => {
  closeDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

const buy = (brand: string, amountGbp: number) => buyGiftCard({ brand, amountGbp, source: 'test', shop, deps, emit: (e) => events.push(e), approvalPollMs: 5 });

describe('buying a gift card', () => {
  it('buys a £1 card with no person involved, and keeps the code out of everything but the vault', async () => {
    const r = await buy('Greggs', 1);
    expect(r.status).toBe('delivered');
    expect(Number(r.amountUsdc)).toBeLessThan(2);
    expect(r.maskedCode).not.toContain('1A2B3C');
    expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(['estimate', 'checks', 'invoice', 'broadcast', 'settled', 'code']));
    expect(events.some((e) => e.type === 'approval_wait')).toBe(false);
    expect(JSON.stringify(events)).not.toContain('PRACTICE-GREGGS-1A2B3C4D');
    expect(JSON.stringify(auditRows())).not.toContain('PRACTICE-GREGGS-1A2B3C4D');
    expect(JSON.stringify(readVault(r.requestId))).toContain('PRACTICE-GREGGS-1A2B3C4D');
  });

  it('holds a £5 card for a person before any invoice is created, then buys it once approved', async () => {
    const buying = buy('greggs', 5);
    await new Promise((r) => setTimeout(r, 40));
    expect(invoices).toBe(0);
    const pending = db().prepare(`SELECT id FROM approvals WHERE status = 'pending'`).get() as { id: string };
    resolveApproval(pending.id, 'approved', 'student');
    const r = await buying;
    expect(r.status).toBe('delivered');
    expect(invoices).toBe(1);
    expect(Number(r.amountUsdc)).toBeGreaterThan(2);
  });

  it('refuses a £5 card when the person says no, and never asks the shop for an invoice', async () => {
    const buying = buy('Greggs', 5);
    await new Promise((r) => setTimeout(r, 40));
    const pending = db().prepare(`SELECT id FROM approvals WHERE status = 'pending'`).get() as { id: string };
    resolveApproval(pending.id, 'rejected', 'student');
    expect((await buying).status).toBe('refused');
    expect(invoices).toBe(0);
    expect(chain.sent).toHaveLength(0);
  });

  it('refuses a £100 card outright because of the daily budget, without an invoice or an approval', async () => {
    const r = await buy('Amazon', 100);
    expect(r.status).toBe('refused');
    expect(r.reason).toMatch(/daily budget/i);
    expect(invoices).toBe(0);
    expect(db().prepare('SELECT COUNT(*) AS c FROM approvals').get()).toEqual({ c: 0 });
  });

  it('refuses a card that is not on the short list', async () => {
    const r = await buy('McDonalds', 5);
    expect(r.status).toBe('refused');
    expect(r.reason).toMatch(/short list/i);
    expect(auditRows().some((a) => a.decision === 'refused')).toBe(true);
  });
});

describe('reading and hiding', () => {
  it('reads an invoice amount only when it is close to what was expected', () => {
    expect(readInvoiceAmount({ address: '0xabc', amount: '1.37' }, 1_390_000n)).toBe(1_370_000n);
    expect(readInvoiceAmount({ altcoinPrice: 1370000 }, 1_390_000n)).toBe(1_370_000n);
    expect(readInvoiceAmount({ amount: '137' }, 1_390_000n)).toBeNull();
    expect(readInvoiceAmount({ note: 'pay soon' }, 1_390_000n)).toBeNull();
  });

  it('masks a code so that almost none of it shows', () => {
    expect(maskRedemption({ code: 'ABCD-1234-EFGH' })).toBe('AB••-••••-••GH');
    expect(maskRedemption('https://example.com/redeem/xyz')).toBe('redemption link (hidden)');
    expect(maskRedemption(null)).toBe('delivered (hidden)');
  });
});
