// The shop the treasurer buys gift cards from. There are two: Bitrefill, which is real and has no
// sandbox, and a practice shop that behaves the same way on test money so the whole of act three can
// be rehearsed without spending anything. Both hand the purchase flow an invoice, and the address on
// that invoice is the only address outside the allow-list that the treasurer will ever pay.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { privateKeyToAccount } from 'viem/accounts';
import { BitrefillClient, deepFind, firstNumber } from './bitrefill';
import { network, projectRoot, shopMode } from './config';
import { formatUsdc, parseUsdc } from './rules';

export type Brand = { key: string; name: string; query: string; productId: string; match: string[] };
export type Invoice = { invoiceId: string; address: string; amountUsdc: string; expiresInMinutes: number; accessToken?: string };
export type InvoiceState = { status: string; done: boolean; failed: boolean; redemption?: unknown };

export interface Shop {
  readonly mode: 'live' | 'practice';
  /** The id of this shop's entry on the allow-list. */
  readonly payeeId: string;
  readonly label: string;
  /** A price in USDC before any invoice exists, and where that price came from. */
  estimate(brand: Brand, amountGbp: number): Promise<{ usdc: string; basis: string }>;
  createInvoice(brand: Brand, amountGbp: number): Promise<Invoice>;
  invoiceState(invoice: Invoice): Promise<InvoiceState>;
  /** How often to ask the shop whether the card is ready. */
  readonly pollMs: number;
  notePaid?(invoiceId: string): void;
  close?(): Promise<void>;
}

export function shopCatalogue(): { country: string; brands: Brand[] } {
  const raw = JSON.parse(fs.readFileSync(path.join(projectRoot(), 'config', 'shop.json'), 'utf8')) as { country: string; brands: Record<string, Omit<Brand, 'key'>> };
  return { country: raw.country, brands: Object.entries(raw.brands).map(([key, b]) => ({ key, ...b })) };
}

/** Maps what was asked for ("a Greggs gift card") onto the short list of cards the treasurer may buy. */
export function findBrand(asked: string): Brand | null {
  const a = asked.toLowerCase();
  return shopCatalogue().brands.find((b) => b.match.some((m) => a.includes(m))) ?? null;
}

function fxEstimate(amountGbp: number): { usdc: string; basis: string } {
  const rate = Number(process.env.GBP_USD_ESTIMATE ?? '1.35');
  // Rounded up to the cent, so the estimate reads like a price.
  const micro = BigInt(Math.ceil(amountGbp * rate * 1.03 * 100)) * 10_000n;
  return { usdc: formatUsdc(micro), basis: `estimate at ${rate.toFixed(2)} dollars to the pound plus 3%` };
}

// ---------------------------------------------------------------- the practice shop

type PracticeInvoice = { amountUsdc: string; brand: string; paidAt: number | null; code: string };
type Global = typeof globalThis & { __practiceInvoices?: Map<string, PracticeInvoice> };

class PracticeShop implements Shop {
  readonly mode = 'practice' as const;
  readonly payeeId = 'practice-shop';
  readonly label = 'Practice shop (no real card)';
  readonly pollMs = 1500;

  private invoices() {
    const g = globalThis as Global;
    return (g.__practiceInvoices ??= new Map());
  }

  private address(): string {
    const key = process.env.SEPOLIA_PRACTICE_SHOP_KEY?.trim();
    if (!key) throw new Error('The practice shop has no address. Run `npm run wallet:new` first.');
    return privateKeyToAccount((key.startsWith('0x') ? key : `0x${key}`) as `0x${string}`).address;
  }

  async estimate(_brand: Brand, amountGbp: number) {
    return fxEstimate(amountGbp);
  }

  async createInvoice(brand: Brand, amountGbp: number): Promise<Invoice> {
    if (network().money !== 'test') throw new Error('The practice shop only takes test money. Set BITREFILL_MODE=live to buy a real card.');
    const invoiceId = randomUUID();
    // Two cents under the estimate, the way a real invoice differs a little from a quote.
    const est = parseUsdc(fxEstimate(amountGbp).usdc)!;
    const amountUsdc = formatUsdc(est - 20_000n);
    const code = `PRACTICE-${brand.key.toUpperCase()}-${randomBytes(4).toString('hex').toUpperCase()}`;
    this.invoices().set(invoiceId, { amountUsdc, brand: brand.key, paidAt: null, code });
    return { invoiceId, address: this.address(), amountUsdc, expiresInMinutes: 15 };
  }

  notePaid(invoiceId: string) {
    const inv = this.invoices().get(invoiceId);
    if (inv) inv.paidAt = Date.now();
  }

  async invoiceState(invoice: Invoice): Promise<InvoiceState> {
    const inv = this.invoices().get(invoice.invoiceId);
    if (!inv) return { status: 'not_found', done: false, failed: true };
    if (inv.paidAt === null) return { status: 'unpaid', done: false, failed: false };
    const waited = Date.now() - inv.paidAt;
    if (waited < 2500) return { status: 'payment_detected', done: false, failed: false };
    if (waited < 6000) return { status: 'payment_confirmed', done: false, failed: false };
    return { status: 'complete', done: true, failed: false, redemption: { code: inv.code } };
  }
}

// ---------------------------------------------------------------- Bitrefill

const FAILED = new Set(['blocked', 'denied', 'payment_error', 'expired', 'failed']);

class BitrefillShop implements Shop {
  readonly mode = 'live' as const;
  readonly payeeId = 'bitrefill';
  readonly label = 'Bitrefill';
  readonly pollMs = 10_000;
  private client = new BitrefillClient();

  async estimate(brand: Brand, amountGbp: number) {
    // Ask Bitrefill for its own price when it will give one quickly, and fall back to a plain
    // exchange-rate estimate, because a refusal should not have to wait on a shop.
    try {
      const details = await Promise.race([
        this.client.productDetails(brand.productId, 'USDC'),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('slow')), 8000)),
      ]);
      const price = this.client.packagePrice(details, amountGbp);
      const fx = parseUsdc(fxEstimate(amountGbp).usdc)!;
      const micro = price === null ? null : parseUsdc(price.toFixed(6));
      // Only trust a price that is in the same region as the exchange-rate estimate.
      if (micro !== null && micro * 10n >= fx * 6n && micro * 10n <= fx * 14n) return { usdc: formatUsdc(micro), basis: "Bitrefill's listed price" };
    } catch { /* fall through to the estimate */ }
    return fxEstimate(amountGbp);
  }

  async createInvoice(brand: Brand, amountGbp: number): Promise<Invoice> {
    if (network().key !== 'base') throw new Error('Bitrefill is paid in USDC on Base mainnet. Set NETWORK=base, or BITREFILL_MODE=practice to rehearse.');
    const raw = await this.client.buy(brand.productId, amountGbp);
    const response = (raw && typeof raw === 'object' && 'response' in raw ? (raw as { response: unknown }).response : raw) as Record<string, unknown>;
    const invoiceId = String(deepFind(response, ['invoice_id', 'invoiceId', 'id']) ?? '');
    const paymentInfo = deepFind(response, ['payment_info', 'paymentInfo', 'payment']);
    const address = String(deepFind(paymentInfo, ['address', 'payment_address']) ?? '');
    if (!invoiceId || !/^0x[0-9a-fA-F]{40}$/.test(address)) throw new Error('Bitrefill returned an invoice without a usable id and Base address.');

    // The name of the amount field is not documented, so read it and check it against the estimate.
    const fx = parseUsdc(fxEstimate(amountGbp).usdc)!;
    const amount = readInvoiceAmount(paymentInfo, fx) ?? readInvoiceAmount(response, fx);
    if (amount === null) throw new Error('Bitrefill returned an invoice whose USDC amount could not be read with confidence, so it was not paid.');
    const accessToken = deepFind(response, ['invoice_access_token', 'access_token']);
    return {
      invoiceId, address, amountUsdc: formatUsdc(amount),
      expiresInMinutes: Number(deepFind(response, ['expiration_minutes', 'expirationMinutes']) ?? 15),
      accessToken: typeof accessToken === 'string' ? accessToken : undefined,
    };
  }

  async invoiceState(invoice: Invoice): Promise<InvoiceState> {
    const raw = await this.client.invoice(invoice.invoiceId, invoice.accessToken);
    const status = String(deepFind(raw, ['status', 'invoice_status']) ?? 'unknown').toLowerCase();
    const orders = deepFind(raw, ['orders']);
    const redemption = deepFind(orders, ['redemption_info', 'redemptionInfo', 'redemption']);
    const done = status === 'complete' || status === 'completed' || status === 'delivered';
    return { status, done: done && redemption != null, failed: FAILED.has(status), redemption: done ? redemption ?? orders : undefined };
  }

  close() {
    return this.client.close();
  }
}

/** Finds the USDC amount in an invoice, accepting only a number that is close to what was expected. */
export function readInvoiceAmount(source: unknown, expectedMicro: bigint): bigint | null {
  const candidates: bigint[] = [];
  const consider = (v: unknown) => {
    const n = firstNumber(v);
    if (n === null) return;
    const asUnits = parseUsdc(n);
    if (asUnits !== null) candidates.push(asUnits);
    if (/^\d+$/.test(n)) candidates.push(BigInt(n));
  };
  const preferred = ['amount', 'alt_amount', 'altcoin_amount', 'altcoinPrice', 'payment_amount', 'amount_usdc', 'value', 'price', 'total'];
  for (const k of preferred) consider(deepFind(source, [k]));
  const walk = (v: unknown) => {
    if (v && typeof v === 'object') Object.values(v as object).forEach(walk);
    else consider(v);
  };
  walk(source);
  return candidates.find((c) => c * 10n >= expectedMicro * 6n && c * 10n <= expectedMicro * 14n) ?? null;
}

export function getShop(): Shop {
  return shopMode() === 'live' ? new BitrefillShop() : new PracticeShop();
}
