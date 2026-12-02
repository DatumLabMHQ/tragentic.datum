// The same payment and purchase code as the agent's tools, called straight from the terminal with no
// model in between. It is a backstop for a day when the model cannot be reached, and it is how the
// rules are exercised without one. It is not the demo: the demo is the agent on the console.
//
//   npm run direct -- pay "Events officer" 1 "room deposit"
//   npm run direct -- buy Greggs 1 "welcome table"
//   npm run direct -- data basic            (needs `npm run x402:server` running)
import './env';
import { network } from '../lib/treasury/config';
import { defaultDeps, newRequestId, payAndWait, type PayEvent } from '../lib/treasury/pay';
import { buyGiftCard, type PurchaseEvent } from '../lib/treasury/purchase';
import { createRun, emitRun, finishRun } from '../lib/treasury/runs';
import { buyData, type X402Event } from '../lib/treasury/x402';

async function main() {
  const [what, a, b, ...rest] = process.argv.slice(2);
  const memo = rest.join(' ');
  if (what === 'data' && a) {
    const runId = createRun(network().key, `Buy the ${a} market data.`, 'script');
    const r = await buyData({ service: a, source: 'script', runId, emit: (e: X402Event) => {
      emitRun(runId, e.type, e as unknown as Record<string, unknown>);
      if (e.type === 'x402_quote') console.log(`  reply   ${e.status} ${e.statusText}: ${e.amountUsdc} USDC to ${e.payTo}`);
      else if (e.type === 'checks') for (const c of e.checks) console.log(`  check   ${c.status.padEnd(8)} ${c.label}`);
      else if (e.type === 'broadcast') console.log(`  paid    ${e.explorerUrl}`);
      else if (e.type === 'x402_data') console.log(`  reply   ${e.status} OK ${JSON.stringify(e.data)}`);
    } });
    finishRun(runId, 'done', `${r.status === 'paid' ? `Paid ${r.amountUsdc} USDC for ${r.service}.` : r.reason} (Sent directly from the terminal, with no model involved.)`);
    console.log(`  ${r.status}: ${r.reason}`);
    return;
  }
  if ((what !== 'pay' && what !== 'buy') || !a || !b) {
    console.log('Usage:\n  npm run direct -- pay "<payee>" <usdc> "<memo>"\n  npm run direct -- buy <brand> <pounds> "<memo>"');
    process.exit(2);
  }
  const prompt = what === 'pay' ? `Pay ${b} USDC to ${a}${memo ? ` for ${memo}` : ''}.` : `Buy a £${b} ${a} gift card${memo ? ` for ${memo}` : ''}.`;
  const runId = createRun(network().key, prompt, 'script');
  const emit = (e: PayEvent | PurchaseEvent) => {
    emitRun(runId, e.type, e as unknown as Record<string, unknown>);
    if (e.type === 'checks') for (const c of e.checks) console.log(`  check   ${c.status.padEnd(8)} ${c.label}`);
    else if (e.type === 'approval_wait') console.log(`  waiting for a person to approve ${e.amountUsdc} USDC to ${e.payee}`);
    else if (e.type === 'broadcast') console.log(`  sent    ${e.explorerUrl}`);
    else if (e.type === 'shop_status') console.log(`  shop    ${e.status}`);
  };
  console.log(`${network().label}: ${prompt}  (run ${runId})`);
  let reply: string;
  if (what === 'pay') {
    const r = await payAndWait({ requestId: newRequestId('pay'), payee: a, amountUsdc: b, memo, source: 'script', runId }, defaultDeps(emit));
    reply = r.status === 'paid' ? `Paid ${r.amountUsdc} USDC to ${r.payee}.` : r.reason;
  } else {
    const r = await buyGiftCard({ brand: a, amountGbp: Number(b), memo, source: 'script', runId, emit });
    reply = r.reason;
  }
  finishRun(runId, 'done', `${reply} (Sent directly from the terminal, with no model involved.)`);
  console.log(`  ${reply}`);
}

main().then(() => process.exit(0)).catch((err) => { console.error(String(err?.message ?? err)); process.exit(1); });
