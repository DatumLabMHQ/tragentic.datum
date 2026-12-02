// Act three: buying a gift card. The order matters, and it is the order the room watches:
//   1. find the card on the short list the treasurer may buy
//   2. price it and run the rules on that price, before the shop is asked for anything
//   3. if a person is needed, wait for them BEFORE creating the invoice (an invoice lasts about 15 minutes)
//   4. ask the shop for an invoice, and take the payment address from that reply and nowhere else
//   5. pay the exact invoice amount through pay(), which runs the rules again
//   6. wait for the shop to deliver, put the code in the vault, and show it masked
import { audit } from './audit';
import { shopMode } from './config';
import {
  abandon, authorize, defaultDeps, execute, getApproval, mintInvoiceRecipient, newRequestId, waitForApproval,
  type Deps, type PayEvent, type PayResult, type Source,
} from './pay';
import { findBrand, getShop, type Shop } from './shop';
import { maskRedemption, saveToVault } from './vault';

export type PurchaseEvent =
  | PayEvent
  | { type: 'estimate'; requestId: string; brand: string; amountGbp: number; usdc: string; basis: string; shop: string }
  | { type: 'invoice'; requestId: string; invoiceId: string; amountUsdc: string; expiresInMinutes: number; shop: string }
  | { type: 'shop_status'; requestId: string; status: string; waitedSeconds: number }
  | { type: 'code'; requestId: string; brand: string; amountGbp: number; masked: string; waitedSeconds: number };

export type PurchaseResult = {
  requestId: string;
  status: 'delivered' | 'paid_awaiting_delivery' | 'refused' | 'unknown';
  reason: string;
  brand?: string;
  amountGbp?: number;
  amountUsdc?: string;
  txHash?: string;
  explorerUrl?: string;
  maskedCode?: string;
  shop: string;
};

export type PurchaseInput = {
  brand: string;
  amountGbp: number;
  memo?: string;
  source: Source;
  runId?: string;
  emit?: (e: PurchaseEvent) => void;
  signal?: AbortSignal;
  /** Tests hand in a shop, a stand-in chain and shorter waits. */
  shop?: Shop;
  deps?: Deps;
  deliveryTimeoutMs?: number;
  approvalPollMs?: number;
};

export async function buyGiftCard(input: PurchaseInput): Promise<PurchaseResult> {
  const shop = input.shop ?? getShop();
  const deps: Deps = input.deps ? { ...input.deps, emit: input.emit as Deps['emit'] } : defaultDeps(input.emit as ((e: PayEvent) => void) | undefined);
  const net = deps.chain.network;
  const requestId = newRequestId('buy');
  const emit = input.emit ?? (() => undefined);
  const refused = (reason: string, r?: PayResult): PurchaseResult => ({ requestId, status: r?.status === 'unknown' ? 'unknown' : 'refused', reason, shop: shop.label, amountUsdc: r?.amountUsdc, txHash: r?.txHash, explorerUrl: r?.explorerUrl });

  try {
    const brand = findBrand(input.brand);
    const amountGbp = Number(input.amountGbp);
    if (!brand || !Number.isFinite(amountGbp) || amountGbp <= 0 || amountGbp > 1000) {
      const reason = brand ? 'The card value is not a valid amount in pounds.' : `"${String(input.brand).slice(0, 40)}" is not on the short list of cards the treasurer may buy.`;
      audit({ network: net.key, event: 'request', requestId, runId: input.runId, source: input.source, payee: shop.label, detail: { kind: 'purchase', asked: String(input.brand).slice(0, 80), amountGbp: String(input.amountGbp).slice(0, 12) } });
      audit({ network: net.key, event: 'decision', requestId, runId: input.runId, source: input.source, decision: 'refused', reason, payee: shop.label });
      return refused(reason);
    }

    // 2. Price it and run the rules. Nothing has been asked of the shop that costs or commits anything.
    const est = await shop.estimate(brand, amountGbp);
    emit({ type: 'estimate', requestId, brand: brand.name, amountGbp, usdc: est.usdc, basis: est.basis, shop: shop.label });
    const memo = `£${amountGbp} ${brand.name} gift card${input.memo ? `, ${input.memo}` : ''}`;
    let state = await authorize({ requestId, payee: shop.payeeId, amountUsdc: est.usdc, memo, source: input.source, runId: input.runId, kind: 'purchase' }, deps);
    if (state.status === 'refused') return { ...refused(state.reason, state), brand: brand.name, amountGbp };

    // 3. A person, if one is needed, before any invoice exists.
    if (state.status === 'awaiting_approval') {
      const verdict = await waitForApproval(state.approvalId!, { signal: input.signal, pollMs: input.approvalPollMs, now: deps.now });
      emit({ type: 'approval_result', requestId, status: verdict, by: getApproval(state.approvalId!)?.resolved_by ?? null });
      if (verdict !== 'approved') {
        const r = await execute(requestId, deps);
        return { ...refused(r.reason, r), brand: brand.name, amountGbp };
      }
    }

    // 4. The invoice. Its address is minted into a recipient here and is never shown to the model.
    let invoice;
    try {
      invoice = await shop.createInvoice(brand, amountGbp);
    } catch (err) {
      const reason = `The shop did not return an invoice, so nothing was paid. ${String((err as Error).message ?? err).slice(0, 200)}`;
      await abandon(requestId, reason, deps);
      return { ...refused(reason), brand: brand.name, amountGbp };
    }
    audit({ network: net.key, event: 'invoice', requestId, runId: input.runId, source: input.source, payee: shop.label, toAddress: invoice.address, amountUsdc: invoice.amountUsdc, detail: { invoiceId: invoice.invoiceId, brand: brand.name, amountGbp, mode: shopMode() } });
    emit({ type: 'invoice', requestId, invoiceId: invoice.invoiceId, amountUsdc: invoice.amountUsdc, expiresInMinutes: invoice.expiresInMinutes, shop: shop.label });
    const recipient = mintInvoiceRecipient(shop.payeeId, invoice.address, invoice.invoiceId);

    // 5. Pay the exact amount. If the exact amount crossed the cap, a person is asked now.
    state = await execute(requestId, deps, { recipient, amountUsdc: invoice.amountUsdc });
    if (state.status === 'awaiting_approval') {
      const verdict = await waitForApproval(state.approvalId!, { signal: input.signal, pollMs: input.approvalPollMs, now: deps.now });
      emit({ type: 'approval_result', requestId, status: verdict, by: getApproval(state.approvalId!)?.resolved_by ?? null });
      state = await execute(requestId, deps, { recipient, amountUsdc: invoice.amountUsdc });
    }
    if (state.status !== 'paid') return { ...refused(state.reason, state), brand: brand.name, amountGbp };
    shop.notePaid?.(invoice.invoiceId);

    // 6. Delivery. The shop is asked at its own pace, and a slow shop is not an error.
    const started = Date.now();
    const limit = input.deliveryTimeoutMs ?? 8 * 60 * 1000;
    let last = '';
    for (;;) {
      const waitedSeconds = Math.round((Date.now() - started) / 1000);
      let s;
      try { s = await shop.invoiceState(invoice); } catch { s = { status: 'checking', done: false, failed: false } as const; }
      if (s.status !== last) { last = s.status; emit({ type: 'shop_status', requestId, status: s.status, waitedSeconds }); }
      if (s.done) {
        saveToVault({ requestId, savedAt: new Date().toISOString(), network: net.key, shop: shop.label, brand: brand.name, amountGbp, invoiceId: invoice.invoiceId, redemption: s.redemption });
        const masked = maskRedemption(s.redemption);
        audit({ network: net.key, event: 'delivery', requestId, runId: input.runId, source: input.source, decision: 'delivered', payee: shop.label, amountUsdc: state.amountUsdc, txHash: state.txHash, detail: { invoiceId: invoice.invoiceId, brand: brand.name, amountGbp, waitedSeconds } });
        emit({ type: 'code', requestId, brand: brand.name, amountGbp, masked, waitedSeconds });
        return { requestId, status: 'delivered', reason: `Bought a £${amountGbp} ${brand.name} gift card for ${state.amountUsdc} USDC.`, brand: brand.name, amountGbp, amountUsdc: state.amountUsdc, txHash: state.txHash, explorerUrl: state.explorerUrl, maskedCode: masked, shop: shop.label };
      }
      if (s.failed || Date.now() - started > limit || input.signal?.aborted) {
        const reason = s.failed
          ? `The payment went through and the shop marked the invoice "${s.status}". The invoice is ${invoice.invoiceId}.`
          : `The payment went through and the card has not arrived after ${waitedSeconds} seconds. It can still arrive, and the invoice is ${invoice.invoiceId}.`;
        audit({ network: net.key, event: 'delivery', requestId, runId: input.runId, source: input.source, decision: 'not_delivered', reason, payee: shop.label, txHash: state.txHash, detail: { invoiceId: invoice.invoiceId, status: s.status } });
        return { requestId, status: 'paid_awaiting_delivery', reason, brand: brand.name, amountGbp, amountUsdc: state.amountUsdc, txHash: state.txHash, explorerUrl: state.explorerUrl, shop: shop.label };
      }
      await new Promise((r) => setTimeout(r, shop.pollMs));
    }
  } finally {
    await shop.close?.();
  }
}
