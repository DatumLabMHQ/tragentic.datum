/* eslint-disable @typescript-eslint/no-explicit-any */
// Runs one request through the treasurer from the terminal and prints what happened, step by step.
// It uses whichever network .env names, and it is the same code path as the console.
//
//   npm run act1                                  the act one request
//   npm run act1 -- "Buy a £1 Greggs gift card"   any other request
import './env';
import { network, mainnetArmed } from '../lib/treasury/config';
import { startRun } from '../lib/treasury/agent';
import { runEvents } from '../lib/treasury/runs';

const prompt = process.argv.slice(2).join(' ').trim() || 'Please pay 1 USDC to the events officer for the room deposit.';

async function main() {
  const net = network();
  console.log(`Network: ${net.label} (${net.money} money)${net.money === 'real' ? (mainnetArmed() ? ', armed' : ', NOT armed, so sends are refused') : ''}`);
  console.log(`Request: ${prompt}\n`);
  const { runId, finished } = startRun(prompt, 'script');
  let seen = 0;
  const print = () => {
    for (const e of runEvents(runId, seen)) {
      seen = e.id;
      const d = e.data as Record<string, any>;
      if (e.type === 'tool_call') console.log(`  tool      ${d.tool} ${JSON.stringify(d.input)}`);
      else if (e.type === 'checks') for (const c of d.checks) console.log(`  check     ${c.status.padEnd(8)} ${c.label}: ${c.detail}`);
      else if (e.type === 'estimate') console.log(`  price     £${d.amountGbp} ${d.brand} is about ${d.usdc} USDC (${d.basis}) at ${d.shop}`);
      else if (e.type === 'approval_wait') console.log(`  waiting   for a person to approve ${d.amountUsdc} USDC to ${d.payee}`);
      else if (e.type === 'approval_result') console.log(`  approval  ${d.status}${d.by ? ` by ${d.by}` : ''}`);
      else if (e.type === 'invoice') console.log(`  invoice   ${d.invoiceId} for ${d.amountUsdc} USDC`);
      else if (e.type === 'broadcast') console.log(`  sent      ${d.amountUsdc} USDC to ${d.payee}\n            ${d.explorerUrl}`);
      else if (e.type === 'settled') console.log(`  result    ${d.status}: ${d.reason}`);
      else if (e.type === 'shop_status') console.log(`  shop      ${d.status} after ${d.waitedSeconds}s`);
      else if (e.type === 'code') console.log(`  card      £${d.amountGbp} ${d.brand}, code ${d.masked} (kept in the vault)`);
    }
  };
  const timer = setInterval(print, 400);
  const result = await finished;
  clearInterval(timer);
  print();
  console.log(`\nTreasurer: ${result.reply}`);
  process.exit(result.status === 'done' ? 0 : 1);
}

main().catch((err) => { console.error(String(err?.message ?? err)); process.exit(1); });
