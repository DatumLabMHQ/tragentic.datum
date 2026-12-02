// The treasurer's position in one object, for the console header and for the agent's read-only tool.
import { formatEther } from 'viem';
import { chainFor } from './chain';
import { addressUrl, HEADER_LABEL, mainnetArmed, network, shopMode, type Network } from './config';
import { isStopped, pendingApprovals, spent24h } from './pay';
import { payeeDirectory } from './payees';
import { formatUsdc, LIMITS } from './rules';
import { shopCatalogue } from './shop';

export type TreasuryStatus = {
  label: string;
  network: Pick<Network, 'key' | 'label' | 'money' | 'explorer' | 'chainId'>;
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

type Global = typeof globalThis & { __treasurerBalance?: { key: string; at: number; usdc: string | null; eth: string | null; error: string | null } };

/** Balances are read at most every three seconds, however often the console asks. */
async function balances(net: Network) {
  const g = globalThis as Global;
  const cached = g.__treasurerBalance;
  if (cached && cached.key === net.key && Date.now() - cached.at < 3000) return cached;
  const chain = chainFor(net);
  let next: NonNullable<Global['__treasurerBalance']>;
  try {
    const [usdc, eth] = await Promise.all([chain.usdcBalance(), chain.ethBalance()]);
    next = { key: net.key, at: Date.now(), usdc: formatUsdc(usdc), eth: Number(formatEther(eth)).toFixed(5), error: null };
  } catch {
    next = { key: net.key, at: Date.now(), usdc: cached?.key === net.key ? cached.usdc : null, eth: cached?.key === net.key ? cached.eth : null, error: 'The network did not answer, so the balance may be out of date.' };
  }
  g.__treasurerBalance = next;
  return next;
}

export async function treasuryStatus(): Promise<TreasuryStatus> {
  const net = network();
  const address = chainFor(net).address();
  const b = address ? await balances(net) : { usdc: null, eth: null, error: `No wallet key is set for ${net.label}.` };
  return {
    label: HEADER_LABEL,
    network: { key: net.key, label: net.label, money: net.money, explorer: net.explorer, chainId: net.chainId },
    armed: net.money === 'test' || mainnetArmed(),
    address,
    addressUrl: address ? addressUrl(net, address) : null,
    usdc: b.usdc,
    eth: b.eth,
    balanceError: b.error,
    spent24h: formatUsdc(spent24h(net.key, Date.now())),
    cap: formatUsdc(LIMITS.capMicro),
    budget: formatUsdc(LIMITS.dailyBudgetMicro),
    stopped: isStopped(),
    shop: shopMode(),
    cards: shopCatalogue().brands.map((c) => c.name),
    // The people on the list, and the one shop that is in use.
    payees: payeeDirectory(net.key)
      .filter((p) => p.address !== null || p.id === (shopMode() === 'live' ? 'bitrefill' : 'practice-shop'))
      .map(({ id, name, role, payable }) => ({ id, name, role, payable })),
    pending: pendingApprovals(net.key).map((a) => ({ id: a.id, requestId: a.request_id, summary: a.summary, payee: a.payee, amountUsdc: formatUsdc(BigInt(a.amount_micro)), expiresAt: a.expires_at })),
    at: Date.now(),
  };
}
