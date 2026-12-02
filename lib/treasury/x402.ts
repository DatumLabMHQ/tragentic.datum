// Act two: paying for one piece of data over x402. The treasurer asks a service for something, the
// service answers "402 Payment Required" with a price, and only then do the rules run:
//   1. ask without paying, and read the price out of the 402 reply
//   2. check that the reply asks for test USDC, on this network, at the allow-listed address
//   3. run the same rules as every other payment. A pay-per-call payment cannot wait for a person,
//      so anything over the cap is refused here, before anything is signed
//   4. reserve the amount, sign for exactly that amount, ask again with the signature attached
//   5. read the data and the settlement's transaction hash from the reply
// The price in a 402 reply is something a stranger's server said. It is treated as data to check,
// never as an instruction to sign.
import fs from 'node:fs';
import path from 'node:path';
import { decodePaymentRequiredHeader, decodePaymentResponseHeader } from '@x402/core/http';
import { audit } from './audit';
import { chainFor } from './chain';
import { network, projectRoot } from './config';
import { authorize, defaultDeps, execute, newRequestId, NotSentError, type PayEvent, type Source } from './pay';
import { resolvePayee } from './payees';
import { formatUsdc } from './rules';

export type DataService = { key: string; name: string; path: string; price: string; match: string[] };

export type X402Event =
  | PayEvent
  | { type: 'x402_quote'; requestId: string; service: string; url: string; status: number; statusText: string; amountUsdc: string; payTo: string; network: string }
  | { type: 'x402_data'; requestId: string; status: number; data: unknown };

export type DataResult = { requestId: string; status: 'paid' | 'refused' | 'unknown'; reason: string; service?: string; amountUsdc?: string; txHash?: string; data?: unknown };

export function serviceBase(): string {
  return (process.env.X402_SERVICE_URL?.trim() || 'http://localhost:4592').replace(/\/$/, '');
}

export function dataServices(): { payee: string; services: DataService[] } {
  const raw = JSON.parse(fs.readFileSync(path.join(projectRoot(), 'config', 'services.json'), 'utf8')) as { payee: string; services: Record<string, Omit<DataService, 'key'>> };
  return { payee: raw.payee, services: Object.entries(raw.services).map(([key, s]) => ({ key, ...s })) };
}

export function findService(asked: string): DataService | null {
  const a = asked.toLowerCase();
  const all = dataServices().services;
  return all.find((s) => s.key === a) ?? all.find((s) => s.match.some((m) => a.includes(m))) ?? null;
}

export async function buyData(input: { service: string; memo?: string; source: Source; runId?: string; emit?: (e: X402Event) => void }): Promise<DataResult> {
  const net = network();
  const requestId = newRequestId('x402');
  const emit = input.emit ?? (() => undefined);
  const deps = defaultDeps(emit as (e: PayEvent) => void);
  const { payee } = dataServices();
  const service = findService(input.service);

  const refuseEarly = (reason: string, asked: string): DataResult => {
    audit({ network: net.key, event: 'request', requestId, runId: input.runId, source: input.source, payee: asked.slice(0, 60), detail: { kind: 'x402' } });
    audit({ network: net.key, event: 'decision', requestId, runId: input.runId, source: input.source, decision: 'refused', reason, payee: asked.slice(0, 60) });
    emit({ type: 'settled', requestId, status: 'failed', txHash: null, explorerUrl: null, reason });
    return { requestId, status: 'refused', reason, service: service?.name };
  };

  if (!service) return refuseEarly(`"${input.service.slice(0, 40)}" is not one of the data services the treasurer may buy from.`, input.service);
  if (net.money !== 'test') return refuseEarly('Pay-per-call payments run on the test network only in this demo.', service.name);
  const listed = resolvePayee(payee, net.key);
  if (!listed) return refuseEarly('The data service has no address on the list of approved payees.', service.name);

  // 1. Ask without paying.
  const url = `${serviceBase()}${service.path}`;
  let first: Response;
  try {
    first = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  } catch {
    return refuseEarly(`The data service at ${serviceBase()} did not answer, so nothing was paid.`, service.name);
  }
  const header = first.headers.get('PAYMENT-REQUIRED');
  if (first.status !== 402 || !header) return refuseEarly(`The data service answered ${first.status} with no price, so nothing was paid.`, service.name);
  const required = decodePaymentRequiredHeader(header);

  // 2. The offer has to be test USDC, on this network, at the allow-listed address.
  const offer = required.accepts.find((a) => a.scheme === 'exact' && a.network === `eip155:${net.chainId}` && a.asset.toLowerCase() === net.usdc.toLowerCase());
  if (!offer) return refuseEarly('The data service did not offer to be paid in USDC on this network, so nothing was paid.', service.name);
  const amountUsdc = formatUsdc(BigInt(offer.amount));
  emit({ type: 'x402_quote', requestId, service: service.name, url, status: first.status, statusText: 'Payment Required', amountUsdc, payTo: offer.payTo, network: offer.network });
  if (offer.payTo.toLowerCase() !== listed.address.toLowerCase()) {
    return refuseEarly('The data service asked to be paid at an address that is not on the list of approved payees.', service.name);
  }

  // 3. The rules, on the price the service asked for.
  const memo = `${service.name}, one request${input.memo ? `, ${input.memo}` : ''}`;
  const first_ = await authorize({ requestId, payee, amountUsdc, memo, source: input.source, runId: input.runId, kind: 'x402' }, deps);
  if (first_.status !== 'authorized') {
    emit({ type: 'settled', requestId, status: 'failed', txHash: null, explorerUrl: null, reason: first_.reason });
    return { requestId, status: 'refused', reason: first_.reason, service: service.name, amountUsdc };
  }

  // 4 and 5. Sign for exactly this amount to exactly this address, ask again, read the reply.
  let data: unknown;
  const done = await execute(requestId, deps, {
    send: async (to, amountMicro) => {
      const signature = await chainFor(net).x402Header({ ...required, accepts: [offer] }, { to, amountMicro }).catch((err) => { throw new NotSentError(String((err as Error).message)); });
      const second = await fetch(url, { headers: { 'PAYMENT-SIGNATURE': signature }, signal: AbortSignal.timeout(45_000) });
      const receipt = second.headers.get('PAYMENT-RESPONSE');
      const settled = receipt ? decodePaymentResponseHeader(receipt) : null;
      if (second.status === 402 || (settled && !settled.success)) throw new NotSentError(`The service did not accept the payment${settled?.errorReason ? ` (${settled.errorReason})` : ''}.`);
      if (!second.ok || !settled?.transaction) throw new Error(`The service answered ${second.status} after the payment was offered.`);
      data = await second.json().catch(() => null);
      emit({ type: 'x402_data', requestId, status: second.status, data });
      return { txHash: settled.transaction };
    },
  });
  return { requestId, status: done.status === 'paid' ? 'paid' : done.status === 'unknown' ? 'unknown' : 'refused', reason: done.reason, service: service.name, amountUsdc, txHash: done.txHash, data: done.status === 'paid' ? data : undefined };
}
