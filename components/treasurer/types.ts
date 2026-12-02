/* eslint-disable @typescript-eslint/no-explicit-any */
// The shapes the screens read. They mirror what the server writes and import nothing from it, so a
// client component never pulls server code into the browser.
export type CheckStatus = 'pass' | 'fail' | 'approval' | 'skip';
export type Check = { id: string; label: string; status: CheckStatus; detail: string };

export type Status = {
  label: string;
  network: { key: string; label: string; money: 'test' | 'real'; explorer: string; chainId: number };
  armed: boolean;
  address: string | null;
  addressUrl: string | null;
  usdc: string | null;
  eth: string | null;
  balanceError: string | null;
  spent24h: string;
  cap: string;
  budget: string;
  stopped: boolean;
  shop: 'live' | 'practice';
  cards: string[];
  payees: { id: string; name: string; role: string; payable: boolean }[];
  pending: { id: string; requestId: string; summary: string; payee: string; amountUsdc: string; expiresAt: number }[];
  at: number;
};

export type RunEvent = { id: number; at: number; type: string; data: Record<string, any> };

export type RecordedRun = { prompt: string; source: string; status: string; reply: string; events: { t: number; type: string; data: Record<string, any> }[] };
export type Recording = { name: string; title: string; recordedAt: string; simulated: boolean; status: Status; runs: RecordedRun[] };

/** Everything known about one payment request inside a run, folded from its events. */
export type RequestView = {
  requestId: string;
  kind: 'transfer' | 'purchase' | 'x402';
  payee: string;
  amountUsdc: string;
  memo: string;
  checks: Check[];
  outcome: 'pay' | 'refuse' | 'needs_approval' | null;
  reason: string;
  estimate?: { brand: string; amountGbp: number; usdc: string; basis: string; shop: string };
  approval?: { approvalId: string; expiresAt: number; result: 'approved' | 'rejected' | 'expired' | null; by: string | null };
  invoice?: { invoiceId: string; amountUsdc: string; expiresInMinutes: number; shop: string };
  broadcast?: { txHash: string; explorerUrl: string; toAddress: string; amountUsdc: string };
  settled?: { status: 'confirmed' | 'failed' | 'unknown'; reason: string };
  shopStatus?: { status: string; waitedSeconds: number };
  code?: { brand: string; amountGbp: number; masked: string; waitedSeconds: number };
  /** Pay-per-call: what the service said when it was asked without payment, and what it sent once paid. */
  quote?: { service: string; url: string; status: number; statusText: string; amountUsdc: string; payTo: string; network: string };
  data?: { status: number; body: unknown };
};

export type RunView = { prompt: string; requests: RequestView[]; reply: string; finished: boolean; failed: boolean };

export function foldRun(events: RunEvent[]): RunView {
  const view: RunView = { prompt: '', requests: [], reply: '', finished: false, failed: false };
  const byId = new Map<string, RequestView>();
  const get = (id: string): RequestView => {
    let r = byId.get(id);
    if (!r) {
      r = { requestId: id, kind: 'transfer', payee: '', amountUsdc: '', memo: '', checks: [], outcome: null, reason: '' };
      byId.set(id, r);
      view.requests.push(r);
    }
    return r;
  };
  for (const e of events) {
    const d = e.data;
    switch (e.type) {
      case 'prompt': view.prompt = d.text; break;
      case 'agent_text': view.reply = d.text; break;
      case 'done': view.reply = d.text; view.finished = true; break;
      case 'error': view.reply = d.text; view.finished = true; view.failed = true; break;
      case 'estimate': get(d.requestId).estimate = { brand: d.brand, amountGbp: d.amountGbp, usdc: d.usdc, basis: d.basis, shop: d.shop }; get(d.requestId).kind = 'purchase'; break;
      case 'request': { const r = get(d.requestId); Object.assign(r, { kind: d.kind, payee: r.quote ? r.payee : d.payee, amountUsdc: d.amountUsdc, memo: d.memo }); break; }
      case 'checks': Object.assign(get(d.requestId), { checks: d.checks, outcome: d.outcome, reason: d.reason }); break;
      case 'approval_wait': get(d.requestId).approval = { approvalId: d.approvalId, expiresAt: d.expiresAt, result: null, by: null }; break;
      case 'approval_result': { const r = get(d.requestId); if (r.approval) { r.approval.result = d.status; r.approval.by = d.by; } break; }
      case 'invoice': get(d.requestId).invoice = { invoiceId: d.invoiceId, amountUsdc: d.amountUsdc, expiresInMinutes: d.expiresInMinutes, shop: d.shop }; break;
      case 'broadcast': Object.assign(get(d.requestId), { broadcast: { txHash: d.txHash, explorerUrl: d.explorerUrl, toAddress: d.toAddress, amountUsdc: d.amountUsdc }, amountUsdc: d.amountUsdc }); break;
      case 'settled': get(d.requestId).settled = { status: d.status, reason: d.reason }; break;
      case 'shop_status': get(d.requestId).shopStatus = { status: d.status, waitedSeconds: d.waitedSeconds }; break;
      case 'x402_quote': Object.assign(get(d.requestId), { kind: 'x402', payee: d.service, amountUsdc: d.amountUsdc, quote: { service: d.service, url: d.url, status: d.status, statusText: d.statusText, amountUsdc: d.amountUsdc, payTo: d.payTo, network: d.network } }); break;
      case 'x402_data': get(d.requestId).data = { status: d.status, body: d.data }; break;
      case 'code': get(d.requestId).code = { brand: d.brand, amountGbp: d.amountGbp, masked: d.masked, waitedSeconds: d.waitedSeconds }; break;
    }
  }
  return view;
}

export const short = (hash: string, n = 6) => (hash.length > 2 * n + 2 ? `${hash.slice(0, n + 2)}…${hash.slice(-n)}` : hash);
