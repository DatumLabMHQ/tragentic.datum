// The only file that touches the chain. A transfer is signed locally first, so its hash is known and
// written to the ledger before anything is broadcast; if the network then goes quiet, the payment can
// be looked up by that hash instead of being sent a second time.
import {
  createPublicClient, encodeFunctionData, erc20Abi, fallback, http, keccak256,
  parseEventLogs, type Hex, type PublicClient,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { encodePaymentSignatureHeader } from '@x402/core/http';
import { ExactEvmScheme } from '@x402/evm/exact/client';
import { x402Client, type PaymentRequired } from '@x402/fetch';
import { base, baseSepolia } from 'viem/chains';
import { mainnetArmed, rpcUrls, type Network } from './config';

export type TxOutcome = 'success' | 'reverted' | 'not_found';

export interface Chain {
  readonly network: Network;
  /** The treasurer's own address, or null when no key has been set for this network. */
  address(): `0x${string}` | null;
  usdcBalance(of?: `0x${string}`): Promise<bigint>;
  ethBalance(): Promise<bigint>;
  /** Builds and signs a USDC transfer without sending it. Throws if it would fail. */
  signTransfer(to: `0x${string}`, amountMicro: bigint): Promise<{ serialized: Hex; hash: Hex }>;
  broadcast(serialized: Hex): Promise<void>;
  /** Waits for the transaction to be mined, up to the timeout. */
  waitFor(hash: Hex, timeoutMs: number): Promise<TxOutcome>;
  lookup(hash: Hex): Promise<TxOutcome>;
}

function readKey(net: Network): Hex | null {
  const raw = process.env[net.keyEnv]?.trim();
  if (!raw) return null;
  const hex = (raw.startsWith('0x') ? raw : `0x${raw}`) as Hex;
  if (!/^0x[0-9a-fA-F]{64}$/.test(hex)) throw new Error(`${net.keyEnv} is set and is not a 32-byte hex key`);
  return hex;
}

export class ViemChain implements Chain {
  readonly network: Network;
  private readonly pub: PublicClient;

  constructor(net: Network) {
    this.network = net;
    this.pub = createPublicClient({
      chain: net.key === 'base' ? base : baseSepolia,
      transport: fallback(rpcUrls(net).map((u) => http(u, { timeout: 12_000, retryCount: 1 }))),
    }) as PublicClient;
  }

  private account() {
    const key = readKey(this.network);
    return key ? privateKeyToAccount(key) : null;
  }

  address() {
    return this.account()?.address ?? null;
  }

  async usdcBalance(of?: `0x${string}`): Promise<bigint> {
    const who = of ?? this.address();
    if (!who) return 0n;
    return this.pub.readContract({ address: this.network.usdc, abi: erc20Abi, functionName: 'balanceOf', args: [who] });
  }

  async ethBalance(): Promise<bigint> {
    const who = this.address();
    return who ? this.pub.getBalance({ address: who }) : 0n;
  }

  async signTransfer(to: `0x${string}`, amountMicro: bigint) {
    const account = this.account();
    if (!account) throw new Error(`No wallet key is set for ${this.network.label} (${this.network.keyEnv} in .env).`);
    if (this.network.money === 'real' && !mainnetArmed()) {
      throw new Error('Real money is not switched on. Set MAINNET_ARMED=yes-real-money in .env to send on Base mainnet.');
    }
    const data = encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [to, amountMicro] });
    // Estimating gas runs the transfer against the current state, so it throws here, before anything
    // is signed, if the transfer would fail (for example when the wallet holds too little USDC).
    const [nonce, gas, fees] = await Promise.all([
      this.pub.getTransactionCount({ address: account.address, blockTag: 'pending' }),
      this.pub.estimateGas({ account: account.address, to: this.network.usdc, data }),
      this.pub.estimateFeesPerGas(),
    ]);
    // A transfer with no ETH behind it would be signed, sent and then rejected by the network, which
    // leaves an outcome that has to be treated as unknown. Check the fee here, before signing.
    const gasLimit = (gas * 13n) / 10n;
    const maxFee = fees.maxFeePerGas * 2n;
    const eth = await this.pub.getBalance({ address: account.address });
    if (eth < gasLimit * maxFee) throw new Error('The wallet does not hold enough ETH to pay the network fee.');
    const serialized = await account.signTransaction({
      type: 'eip1559', chainId: this.network.chainId, to: this.network.usdc, data, value: 0n, nonce,
      gas: gasLimit, maxFeePerGas: maxFee, maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
    });
    return { serialized, hash: keccak256(serialized) };
  }

  async broadcast(serialized: Hex): Promise<void> {
    await this.pub.sendRawTransaction({ serializedTransaction: serialized });
  }

  async waitFor(hash: Hex, timeoutMs: number): Promise<TxOutcome> {
    try {
      const receipt = await this.pub.waitForTransactionReceipt({ hash, timeout: timeoutMs, pollingInterval: 700, retryCount: 3 });
      return receipt.status === 'success' ? 'success' : 'reverted';
    } catch {
      return this.lookup(hash);
    }
  }

  async lookup(hash: Hex): Promise<TxOutcome> {
    try {
      const receipt = await this.pub.getTransactionReceipt({ hash });
      return receipt.status === 'success' ? 'success' : 'reverted';
    } catch {
      return 'not_found';
    }
  }

  /**
   * Signs one pay-per-call (x402) payment and returns the header that carries it. The signature is
   * an authorisation for exactly this amount to exactly this address, which the service's
   * facilitator then submits and pays the network fee for. This is the client-side limit: it will
   * not sign for real money, for another token, for another address or for more than was allowed.
   */
  async x402Header(required: PaymentRequired, allowed: { to: `0x${string}`; amountMicro: bigint }): Promise<string> {
    const account = this.account();
    if (!account) throw new Error(`No wallet key is set for ${this.network.label}.`);
    if (this.network.money !== 'test') throw new Error('Pay-per-call payments run on the test network only in this demo.');
    const offer = required.accepts[0];
    const sameAddress = offer?.payTo.toLowerCase() === allowed.to.toLowerCase();
    const sameToken = offer?.asset.toLowerCase() === this.network.usdc.toLowerCase();
    if (required.accepts.length !== 1 || !offer || offer.scheme !== 'exact' || offer.network !== `eip155:${this.network.chainId}` || !sameAddress || !sameToken || BigInt(offer.amount) !== allowed.amountMicro) {
      throw new Error('The payment that was asked for is not the payment that was allowed.');
    }
    const client = new x402Client().register(`eip155:${this.network.chainId}`, new ExactEvmScheme(account));
    return encodePaymentSignatureHeader(await client.createPaymentPayload(required));
  }

  /** Reads the USDC movement out of a mined transaction, for the proof script and the tests. */
  async transferIn(hash: Hex): Promise<{ from: string; to: string; value: bigint } | null> {
    const receipt = await this.pub.getTransactionReceipt({ hash });
    const logs = parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: receipt.logs });
    const hit = logs.find((l) => l.address.toLowerCase() === this.network.usdc.toLowerCase());
    return hit ? { from: hit.args.from, to: hit.args.to, value: hit.args.value } : null;
  }

  async tokenIdentity(): Promise<{ symbol: string; decimals: number; chainId: number }> {
    const [symbol, decimals, chainId] = await Promise.all([
      this.pub.readContract({ address: this.network.usdc, abi: erc20Abi, functionName: 'symbol' }),
      this.pub.readContract({ address: this.network.usdc, abi: erc20Abi, functionName: 'decimals' }),
      this.pub.getChainId(),
    ]);
    return { symbol, decimals, chainId };
  }
}

type Global = typeof globalThis & { __treasurerChains?: Map<string, ViemChain> };

export function chainFor(net: Network): ViemChain {
  const g = globalThis as Global;
  g.__treasurerChains ??= new Map();
  let c = g.__treasurerChains.get(net.key);
  if (!c) { c = new ViemChain(net); g.__treasurerChains.set(net.key, c); }
  return c;
}
