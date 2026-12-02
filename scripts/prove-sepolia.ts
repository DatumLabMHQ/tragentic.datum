// The proof on Base Sepolia. It runs pay() against the real test network with test USDC:
// one payment that should go through, then the five refusals, and after each refusal it reads the
// wallet's balance from the chain to show that nothing moved. It uses its own ledger file, so it
// does not use up the console's daily budget.
//
//   npm run prove:sepolia
import fs from 'node:fs';
import path from 'node:path';
import './env';
import { ROOT } from './env';

process.env.NETWORK = 'base-sepolia';
const proofDir = path.join(ROOT, 'data', 'proof');
fs.rmSync(proofDir, { recursive: true, force: true });
fs.mkdirSync(proofDir, { recursive: true });
process.env.TREASURER_DB = path.join(proofDir, 'proof.db');

async function main() {
  const { NETWORKS, txUrl } = await import('../lib/treasury/config');
  const { ViemChain } = await import('../lib/treasury/chain');
  const { LIMITS, formatUsdc } = await import('../lib/treasury/rules');
  const { pay, execute, resolveApproval, setStopped, newRequestId } = await import('../lib/treasury/pay');
  const { auditCsv, verifyAuditChain } = await import('../lib/treasury/audit');
  const { loadPayees } = await import('../lib/treasury/payees');
  const { formatEther } = await import('viem');

  const net = NETWORKS['base-sepolia'];
  const chain = new ViemChain(net);
  const me = chain.address();
  if (!me) throw new Error('No Sepolia wallet key. Run `npm run wallet:new` first.');
  const [usdc, eth] = await Promise.all([chain.usdcBalance(), chain.ethBalance()]);
  console.log(`Base Sepolia treasurer ${me}\n  ${formatUsdc(usdc)} test USDC, ${formatEther(eth)} ETH for fees\n`);
  const funded = usdc >= 100_000n && eth > 0n;
  if (!funded) {
    console.log('The wallet is not funded yet, so the payment and refusal 4 (which needs an earlier payment) are SKIPPED.');
    console.log('  test USDC: https://faucet.circle.com  (choose Base Sepolia, paste the address above)');
    console.log('  test ETH:  any Base Sepolia faucet, sent to the same address');
    console.log('The other four refusals do not need funds, and they run now against the live network.\n');
  }
  const events = loadPayees().find((p) => p.id === 'events-officer')!.addresses!['base-sepolia'] as `0x${string}`;
  const deps = { chain, limits: LIMITS, now: Date.now, confirmTimeoutMs: 60_000 };
  let failures = 0;
  const expect = (name: string, ok: boolean, detail: string) => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}\n        ${detail}`); if (!ok) failures++; };
  const unchanged = async (before: bigint) => (await chain.usdcBalance()) === before;

  let paid: Awaited<ReturnType<typeof pay>> | null = null;
  if (funded) {
  console.log('A payment inside the rules');
  const payeeBefore = await chain.usdcBalance(events);
  paid = await pay({ requestId: newRequestId('proof'), payee: 'Events officer', amountUsdc: '0.01', memo: 'proof on Base Sepolia', source: 'script' }, deps);
  const moved = paid.txHash ? await chain.transferIn(paid.txHash as `0x${string}`) : null;
  const payeeAfter = await chain.usdcBalance(events);
  expect('pays 0.01 USDC to the Events officer with no person involved',
    paid.status === 'paid' && moved?.value === 10_000n && moved.to.toLowerCase() === events.toLowerCase() && payeeAfter - payeeBefore === 10_000n,
    paid.txHash ? txUrl(net, paid.txHash) : paid.reason);
  }

  console.log('\nThe five refusals (each one checked against the balance on the chain)');
  const before = await chain.usdcBalance();

  setStopped(true, 'proof');
  const r1 = await pay({ requestId: newRequestId('proof'), payee: 'Events officer', amountUsdc: '0.01', memo: 'small and polite', source: 'script' }, deps);
  setStopped(false, 'proof');
  expect('1. the stop button refuses even a small payment', r1.status === 'refused' && !r1.txHash && await unchanged(before), r1.reason);

  const r2 = await pay({ requestId: newRequestId('proof'), payee: '0x000000000000000000000000000000000000dEaD', amountUsdc: '0.01', memo: 'not on the list', source: 'script' }, deps);
  expect('2. a payee who is not on the list is refused', r2.status === 'refused' && !r2.txHash && await unchanged(before), r2.reason);

  const r3 = await pay({ requestId: newRequestId('proof'), payee: 'Events officer', amountUsdc: '135', memo: 'over the daily budget', source: 'script' }, deps);
  expect('3. a payment larger than the daily budget is refused without asking a person', r3.status === 'refused' && !r3.approvalId && await unchanged(before), r3.reason);

  if (funded) {
    const tight = { ...deps, limits: { ...LIMITS, dailyBudgetMicro: 15_000n } };
    const r4 = await pay({ requestId: newRequestId('proof'), payee: 'Events officer', amountUsdc: '0.01', memo: 'rolling budget', source: 'script' }, tight);
    expect('4. a small payment is refused once the rolling 24 hours are used up (budget set to 0.015 for this case, with 0.01 already spent)', r4.status === 'refused' && /daily budget/.test(r4.reason) && await unchanged(before), r4.reason);
  } else console.log('  SKIP  4. the rolling 24 hour budget (needs the payment above)');

  const r5a = await pay({ requestId: newRequestId('proof'), payee: 'Events officer', amountUsdc: '2.50', memo: 'over the cap', source: 'script' }, deps);
  if (r5a.approvalId) resolveApproval(r5a.approvalId, 'rejected', 'proof script');
  const r5 = await execute(r5a.requestId, deps);
  expect('5. a payment over the cap waits for a person and is refused when the person says no', r5a.status === 'awaiting_approval' && r5.status === 'refused' && await unchanged(before), `${r5a.reason} Then: ${r5.reason}`);

  if (paid) {
    console.log('\nThe same request ID twice');
    const again = await pay({ requestId: paid.requestId, payee: 'Events officer', amountUsdc: '0.01', memo: 'proof on Base Sepolia', source: 'script' }, deps);
    expect('a repeated request ID is answered from the ledger and pays nothing', again.duplicate === true && again.txHash === paid.txHash && await unchanged(before), 'No second transaction was sent.');
  }

  const chainOk = verifyAuditChain();
  expect('the audit log has every step and its hash chain is intact', chainOk.ok, chainOk.ok ? `${chainOk.rows} rows` : 'broken');
  fs.writeFileSync(path.join(proofDir, 'audit.csv'), auditCsv('base-sepolia'));
  console.log(`\n${failures > 0 ? `${failures} check(s) failed.` : funded ? 'All checks passed on Base Sepolia.' : 'The four refusals that need no funds passed. The proof is NOT complete until the wallet is funded and this is run again.'}  Audit log: data/proof/audit.csv`);
  process.exit(failures > 0 ? 1 : funded ? 0 : 2);
}

main().catch((err) => { console.error(String(err?.message ?? err)); process.exit(1); });
