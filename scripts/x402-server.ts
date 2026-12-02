// The speaker's own prototype merchant for act two: two data routes that answer "402 Payment
// Required" until they are paid in test USDC on Base Sepolia. One costs a cent and one costs three
// dollars. It uses the x402.org facilitator, which is free, needs no key and is test network only.
// The data it sells is sample data, and it says so.
//
//   npm run x402:server
import './env';
import express from 'express';
import { HTTPFacilitatorClient } from '@x402/core/server';
import { ExactEvmScheme } from '@x402/evm/exact/server';
import { paymentMiddleware, x402ResourceServer } from '@x402/express';
import { NETWORKS } from '../lib/treasury/config';
import { resolvePayee } from '../lib/treasury/payees';
import { dataServices } from '../lib/treasury/x402';

const net = NETWORKS['base-sepolia'];
const { payee, services } = dataServices();
const payTo = resolvePayee(payee, 'base-sepolia')?.address;
if (!payTo) { console.error('The data service has no Base Sepolia address in config/payees.json. Run `npm run wallet:new`.'); process.exit(1); }
const port = Number(process.env.X402_PORT ?? 4592);
const facilitator = process.env.X402_FACILITATOR_URL?.trim() || 'https://x402.org/facilitator';

const app = express();
const server = new x402ResourceServer(new HTTPFacilitatorClient({ url: facilitator })).register(`eip155:${net.chainId}`, new ExactEvmScheme());
const routes = Object.fromEntries(services.map((s) => [`GET ${s.path}`, {
  accepts: [{ scheme: 'exact', price: s.price, network: `eip155:${net.chainId}` as const, payTo }],
  description: `${s.name}, one request`,
  mimeType: 'application/json',
}]));
app.use(paymentMiddleware(routes, server));

const sample = { basic: { pair: 'ETH/USD', price: 3412.5, depth: 'last trade only' }, premium: { pair: 'ETH/USD', price: 3412.5, depth: 'full order book, 20 levels' } } as const;
for (const s of services) {
  app.get(s.path, (_req, res) => {
    res.json({ service: s.name, ...sample[s.key as keyof typeof sample], servedAt: new Date().toISOString(), note: 'Sample figures for a demonstration, not live market data.' });
  });
}
app.get('/', (_req, res) => res.json({ services: services.map((s) => ({ name: s.name, path: s.path, price: s.price })), paidIn: 'test USDC on Base Sepolia', payTo }));

app.listen(port, () => {
  console.log(`Data service on http://localhost:${port}, paid at ${payTo} through ${facilitator}`);
  for (const s of services) console.log(`  GET ${s.path}   ${s.price}   ${s.name}`);
});
