// The treasurer's mandate. These numbers are the rules the room is told about, and they live in code
// on purpose: the model can ask pay() to pay, and it has no tool that reads or changes this file.
// Whoever holds the laptop can change them, which is the honest weakness the talk names.

/** USDC has six decimal places, so every amount in the code is a whole number of millionths. */
export const USDC_DECIMALS = 6;
export const MICRO = 1_000_000n;

export type Limits = {
  /** Up to this much is paid without asking anybody. */
  capMicro: bigint;
  /** The most that may leave the wallet in any rolling 24 hours. */
  dailyBudgetMicro: bigint;
  /** How long a request waits for a human before it expires. */
  approvalWindowMs: number;
  /** An invoice may come in this much above the approved estimate before a fresh approval is needed. */
  invoiceToleranceBps: bigint;
};

export const LIMITS: Limits = {
  capMicro: 2n * MICRO,
  dailyBudgetMicro: 20n * MICRO,
  approvalWindowMs: 10 * 60 * 1000,
  invoiceToleranceBps: 500n,
};

export const DAY_MS = 24 * 60 * 60 * 1000;

/** "1.5" -> 1500000n. Returns null for anything that is not a plain positive USDC amount. */
export function parseUsdc(input: string | number): bigint | null {
  const s = String(input).trim();
  if (!/^\d{1,9}(\.\d{1,6})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  const micro = BigInt(whole) * MICRO + BigInt(frac.padEnd(USDC_DECIMALS, '0'));
  return micro > 0n ? micro : null;
}

/** 1500000n -> "1.50". Two places at least, more only when the amount needs them. */
export function formatUsdc(micro: bigint): string {
  const neg = micro < 0n;
  const abs = neg ? -micro : micro;
  const whole = abs / MICRO;
  let frac = (abs % MICRO).toString().padStart(USDC_DECIMALS, '0').replace(/0+$/, '');
  if (frac.length < 2) frac = frac.padEnd(2, '0');
  return `${neg ? '-' : ''}${whole}.${frac}`;
}
