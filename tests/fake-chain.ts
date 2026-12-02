// A stand-in for the chain, so the rules can be tested in milliseconds with no network.
// It keeps balances in memory and can be told to misbehave the way a real network does.
import { keccak256, toHex, type Hex } from 'viem';
import { NETWORKS, type Network } from '../lib/treasury/config';
import type { Chain, TxOutcome } from '../lib/treasury/chain';

export class FakeChain implements Chain {
  readonly network: Network = NETWORKS['base-sepolia'];
  balances = new Map<string, bigint>();
  sent: { to: string; amount: bigint; hash: Hex }[] = [];
  private pending = new Map<Hex, { to: string; amount: bigint }>();
  private mined = new Map<Hex, TxOutcome>();
  private nonce = 0;
  /** 'drop' accepts the transaction and never mines it. 'throw' fails the send call after accepting. */
  mode: 'ok' | 'drop' | 'throw-after-accept' | 'reject' = 'ok';
  readonly me = '0x00000000000000000000000000000000000000Aa' as const;
  /** When true the wallet has no ETH, so a transfer cannot be prepared. */
  noFee = false;

  constructor(startMicro: bigint) { this.balances.set(this.me.toLowerCase(), startMicro); }

  address() { return this.me; }
  async usdcBalance(of?: `0x${string}`) { return this.balances.get((of ?? this.me).toLowerCase()) ?? 0n; }
  async ethBalance() { return 10n ** 15n; }

  async signTransfer(to: `0x${string}`, amountMicro: bigint) {
    if (this.noFee) throw new Error('The wallet does not hold enough ETH to pay the network fee.');
    if ((await this.usdcBalance()) < amountMicro) throw new Error('transfer amount exceeds balance');
    const serialized = toHex(`tx:${this.nonce++}:${to}:${amountMicro}`);
    const hash = keccak256(serialized);
    this.pending.set(hash, { to, amount: amountMicro });
    return { serialized, hash };
  }

  async broadcast(serialized: Hex) {
    const hash = keccak256(serialized);
    const tx = this.pending.get(hash);
    if (!tx) throw new Error('unknown transaction');
    if (this.mode === 'reject') throw new Error('rpc refused the transaction');
    if (this.mode === 'drop') return;
    this.balances.set(this.me.toLowerCase(), (await this.usdcBalance()) - tx.amount);
    this.balances.set(tx.to.toLowerCase(), (this.balances.get(tx.to.toLowerCase()) ?? 0n) + tx.amount);
    this.sent.push({ ...tx, hash });
    this.mined.set(hash, 'success');
    if (this.mode === 'throw-after-accept') throw new Error('socket hang up');
  }

  async waitFor(hash: Hex) { return this.lookup(hash); }
  async lookup(hash: Hex): Promise<TxOutcome> { return this.mined.get(hash) ?? 'not_found'; }
}
