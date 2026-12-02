// Which network the treasurer is on, and where its secrets come from. Everything secret is read from
// .env (git-ignored) at the moment it is needed and is never logged, returned from an API or shown.
import path from 'node:path';

export type NetworkKey = 'base-sepolia' | 'base';

export type Network = {
  key: NetworkKey;
  chainId: number;
  label: string;
  /** 'test' money is free faucet USDC. 'real' money is the presenter's own. */
  money: 'test' | 'real';
  usdc: `0x${string}`;
  explorer: string;
  blockscout: string;
  rpcEnv: string;
  rpcDefaults: string[];
  keyEnv: string;
};

export const NETWORKS: Record<NetworkKey, Network> = {
  'base-sepolia': {
    key: 'base-sepolia', chainId: 84532, label: 'Base Sepolia', money: 'test',
    usdc: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
    explorer: 'https://sepolia.basescan.org',
    blockscout: 'https://base-sepolia.blockscout.com',
    rpcEnv: 'RPC_URL_BASE_SEPOLIA',
    rpcDefaults: ['https://sepolia.base.org', 'https://base-sepolia-rpc.publicnode.com'],
    keyEnv: 'TREASURER_KEY_SEPOLIA',
  },
  base: {
    key: 'base', chainId: 8453, label: 'Base', money: 'real',
    usdc: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    explorer: 'https://basescan.org',
    blockscout: 'https://base.blockscout.com',
    rpcEnv: 'RPC_URL_BASE',
    rpcDefaults: ['https://mainnet.base.org', 'https://base-rpc.publicnode.com'],
    keyEnv: 'TREASURER_KEY_MAINNET',
  },
};

export function networkKey(): NetworkKey {
  const v = (process.env.NETWORK ?? 'base-sepolia').trim();
  if (v !== 'base-sepolia' && v !== 'base') throw new Error(`NETWORK must be "base-sepolia" or "base", and it is "${v}"`);
  return v;
}

export function network(): Network {
  return NETWORKS[networkKey()];
}

/**
 * Real money needs two deliberate lines in .env: NETWORK=base and MAINNET_ARMED=yes-real-money.
 * With only the first, the console shows mainnet balances and every send is refused.
 */
export function mainnetArmed(): boolean {
  return process.env.MAINNET_ARMED === 'yes-real-money';
}

export function rpcUrls(net: Network): string[] {
  const keyed = process.env[net.rpcEnv]?.trim();
  return keyed ? [keyed, ...net.rpcDefaults] : net.rpcDefaults;
}

export function projectRoot(): string {
  return process.env.TREASURER_ROOT ?? process.cwd();
}

export function dataDir(): string {
  return process.env.TREASURER_DATA_DIR ?? path.join(projectRoot(), 'data');
}

export function txUrl(net: Network, hash: string): string {
  return `${net.explorer}/tx/${hash}`;
}

export function addressUrl(net: Network, address: string): string {
  return `${net.explorer}/address/${address}`;
}

/** 'live' buys real cards from Bitrefill on Base. 'practice' is a stand-in shop that pays test USDC. */
export function shopMode(): 'live' | 'practice' {
  return process.env.BITREFILL_MODE === 'live' ? 'live' : 'practice';
}

export const HEADER_LABEL = process.env.CONSOLE_LABEL ?? 'Tragentic';
