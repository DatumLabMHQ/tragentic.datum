// A pre-flight check. It reads, and it never sends a transaction or shows a secret.
//
//   npm run doctor            checks the network named in .env
//   npm run doctor -- --all   checks Base Sepolia and Base mainnet
import './env';
import { formatEther } from 'viem';
import { verifyAuditChain } from '../lib/treasury/audit';
import { ViemChain } from '../lib/treasury/chain';
import { mainnetArmed, networkKey, NETWORKS, rpcUrls, shopMode, type NetworkKey } from '../lib/treasury/config';
import { isStopped, spent24h } from '../lib/treasury/pay';
import { payeeDirectory } from '../lib/treasury/payees';
import { formatUsdc, LIMITS } from '../lib/treasury/rules';

const yes = (b: boolean) => (b ? 'ok  ' : 'TODO');

async function check(key: NetworkKey) {
  const net = NETWORKS[key];
  console.log(`\n${net.label} (chain ${net.chainId}, ${net.money} money)`);
  const keyed = Boolean(process.env[net.rpcEnv]?.trim());
  console.log(`  ${yes(keyed || net.money === 'test')} RPC: ${keyed ? 'keyed endpoint set' : `public endpoints only (${rpcUrls(net).length})`}${!keyed && net.money === 'real' ? '. Set ' + net.rpcEnv + ' before the talk.' : ''}`);
  const chain = new ViemChain(net);
  try {
    const id = await chain.tokenIdentity();
    console.log(`  ${yes(id.chainId === net.chainId && id.symbol === 'USDC' && id.decimals === 6)} USDC contract ${net.usdc} answers as ${id.symbol} with ${id.decimals} decimals on chain ${id.chainId}`);
  } catch (err) {
    console.log(`  TODO the network did not answer: ${String((err as Error).message).split('\n')[0]}`);
    return;
  }
  const address = chain.address();
  if (!address) { console.log(`  TODO no wallet key (${net.keyEnv}). Run \`npm run wallet:new${net.money === 'real' ? ' -- --mainnet' : ''}\`.`); return; }
  const [usdc, eth] = await Promise.all([chain.usdcBalance(), chain.ethBalance()]);
  console.log(`       treasurer ${address}`);
  console.log(`  ${yes(usdc > 0n)} USDC balance ${formatUsdc(usdc)}`);
  console.log(`  ${yes(eth > 0n)} ETH for fees ${formatEther(eth)}`);
  for (const p of payeeDirectory(key)) console.log(`  ${yes(p.payable)} payee ${p.name}${p.address ? ' ' + p.address : p.payable ? ' (address comes with each invoice)' : ' has no address on this network'}`);
  console.log(`       used in the last 24 hours: ${formatUsdc(spent24h(key, Date.now()))} of ${formatUsdc(LIMITS.dailyBudgetMicro)} USDC`);
  if (net.money === 'real') console.log(`  ${mainnetArmed() ? 'ARMED' : 'safe '} real-money sending is ${mainnetArmed() ? 'ON' : 'off (MAINNET_ARMED is not set)'}`);
}

async function main() {
  const current = networkKey();
  console.log(`Current network in .env: ${current}`);
  console.log(`Shop mode: ${shopMode()}${shopMode() === 'live' ? ' (real cards from Bitrefill)' : ' (practice shop, no real card)'}`);
  console.log(`  ${yes(Boolean(process.env.BITREFILL_API_KEY?.trim()))} Bitrefill API key ${process.env.BITREFILL_API_KEY?.trim() ? 'is set' : 'is not set'}`);
  console.log(`  ${yes(Boolean(process.env.PRESENTER_TOKEN?.trim() && process.env.APPROVER_TOKEN?.trim()))} presenter and approver tokens`);
  console.log(`  ${isStopped() ? 'STOP' : 'ok  '} stop button is ${isStopped() ? 'ON' : 'off'}`);
  const chainCheck = verifyAuditChain();
  console.log(`  ${yes(chainCheck.ok)} audit log ${chainCheck.ok ? `intact (${chainCheck.rows} rows)` : `broken at row ${chainCheck.brokenAtSeq}`}`);
  for (const key of process.argv.includes('--all') ? (['base-sepolia', 'base'] as const) : [current]) await check(key);
}

main().then(() => process.exit(0)).catch((err) => { console.error(String(err?.message ?? err)); process.exit(1); });
