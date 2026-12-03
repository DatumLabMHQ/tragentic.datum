// THE REAL PURCHASE. This spends real USDC on Base mainnet and buys a real gift card from Bitrefill.
// It goes through the same rules as the console: under the cap it pays by itself, and over the cap it
// waits for the approval page. It refuses to start unless .env says, in three places, that you mean it.
//
//   npm run bitrefill:buy -- costa 1       the £1 rehearsal purchase (keep its code as the reserve)
//   npm run bitrefill:buy -- costa 1
import './env';
import { mainnetArmed, network, shopMode } from '../lib/treasury/config';
import { buyGiftCard } from '../lib/treasury/purchase';
import { createRun, emitRun, finishRun } from '../lib/treasury/runs';

async function main() {
  const [brand, pounds] = process.argv.slice(2);
  const gbp = Number(pounds);
  if (!brand || !gbp) { console.log('Usage: npm run bitrefill:buy -- <greggs|costa> <pounds>'); process.exit(2); }
  const missing: string[] = [];
  if (network().key !== 'base') missing.push('NETWORK=base');
  if (!mainnetArmed()) missing.push('MAINNET_ARMED=yes-real-money');
  if (shopMode() !== 'live') missing.push('BITREFILL_MODE=live');
  if (!process.env.BITREFILL_API_KEY?.trim()) missing.push('BITREFILL_API_KEY=<your key>');
  if (missing.length) { console.log(`This buys a real card with real money, so .env must say so. Missing:\n  ${missing.join('\n  ')}`); process.exit(2); }

  console.log(`Buying a real £${gbp} ${brand} gift card from Bitrefill with USDC on Base mainnet.`);
  const runId = createRun(network().key, `Buy a £${gbp} ${brand} gift card.`, 'script');
  const started = Date.now();
  const r = await buyGiftCard({
    brand, amountGbp: gbp, memo: 'rehearsal purchase', source: 'script', runId,
    emit: (e) => {
      emitRun(runId, e.type, e as unknown as Record<string, unknown>);
      const t = `${String(Math.round((Date.now() - started) / 1000)).padStart(4)}s`;
      if (e.type === 'estimate') console.log(`${t}  price    about ${e.usdc} USDC (${e.basis})`);
      else if (e.type === 'checks') console.log(`${t}  rules    ${e.outcome}: ${e.reason}`);
      else if (e.type === 'approval_wait') console.log(`${t}  waiting  for approval on the approval page (or the console)`);
      else if (e.type === 'invoice') console.log(`${t}  invoice  ${e.invoiceId} for ${e.amountUsdc} USDC, expires in ${e.expiresInMinutes} minutes`);
      else if (e.type === 'broadcast') console.log(`${t}  paid     ${e.explorerUrl}`);
      else if (e.type === 'shop_status') console.log(`${t}  shop     ${e.status}`);
      else if (e.type === 'code') console.log(`${t}  card     delivered, code ${e.masked}. Open the Gift cards page to see it in full.`);
    },
  });
  finishRun(runId, 'done', r.reason);
  console.log(`\n${r.status}: ${r.reason}`);
  if (r.status === 'delivered') console.log(`Write these two numbers into the speech: the invoice was ${r.amountUsdc} USDC, and delivery took ${Math.round((Date.now() - started) / 1000)} seconds from start to code.`);
  process.exit(r.status === 'delivered' ? 0 : 1);
}

main().catch((err) => { console.error(String(err?.message ?? err)); process.exit(1); });
