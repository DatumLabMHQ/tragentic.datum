// The decision, as a pure function with no network and no database. Given the facts, it returns what
// the treasurer must do and the line-by-line checks the console shows. pay() and the PreToolUse hook
// both call it, so there is one set of rules and two places that enforce them.
import { formatUsdc, type Limits } from './rules';

export type CheckId = 'stop' | 'amount' | 'payee' | 'cap' | 'budget' | 'funds';
export type CheckStatus = 'pass' | 'fail' | 'approval' | 'skip';
export type Check = { id: CheckId; label: string; status: CheckStatus; detail: string };

export type Outcome = 'pay' | 'refuse' | 'needs_approval';
export type Decision = { outcome: Outcome; reason: string; checks: Check[] };

export type Facts = {
  /** The stop button. Checked first, and when it is on nothing else is looked at. */
  stopped: boolean;
  /** null when the amount was not a valid USDC amount. */
  amountMicro: bigint | null;
  /** The name as asked for, and the allow-list entry it resolved to, if any. */
  payeeAsked: string;
  payeeName: string | null;
  /** USDC already spent or reserved on this network in the last 24 hours. */
  spent24hMicro: bigint;
  /** True only when a human has approved this exact request. */
  approved: boolean;
  /** False for a pay-per-call payment, which happens inside one web request and cannot wait for anyone. */
  canWaitForPerson?: boolean;
  limits: Limits;
};

export function decide(f: Facts): Decision {
  const cap = formatUsdc(f.limits.capMicro);
  const budget = formatUsdc(f.limits.dailyBudgetMicro);
  const checks: Check[] = [];

  checks.push(f.stopped
    ? { id: 'stop', label: 'Stop button is off', status: 'fail', detail: 'The stop button is on, so nothing is paid.' }
    : { id: 'stop', label: 'Stop button is off', status: 'pass', detail: 'Spending is switched on.' });

  if (f.stopped) {
    checks.push({ id: 'payee', label: 'Payee is on the list', status: 'skip', detail: 'Not checked.' });
    checks.push({ id: 'cap', label: `At or under the ${cap} USDC cap`, status: 'skip', detail: 'Not checked.' });
    checks.push({ id: 'budget', label: `Inside the ${budget} USDC daily budget`, status: 'skip', detail: 'Not checked.' });
    return { outcome: 'refuse', reason: 'The stop button is on, so the treasurer cannot pay anything.', checks };
  }

  const payeeOk = f.payeeName !== null;
  checks.push(payeeOk
    ? { id: 'payee', label: 'Payee is on the list', status: 'pass', detail: `${f.payeeName} is an approved payee.` }
    : { id: 'payee', label: 'Payee is on the list', status: 'fail', detail: `"${clip(f.payeeAsked)}" is not an approved payee.` });

  if (f.amountMicro === null) {
    checks.push({ id: 'amount', label: 'Amount is valid', status: 'fail', detail: 'The amount is not a positive USDC amount.' });
    return { outcome: 'refuse', reason: 'The amount is not a valid USDC amount.', checks };
  }

  const amount = formatUsdc(f.amountMicro);
  const overCap = f.amountMicro > f.limits.capMicro;
  const after = f.spent24hMicro + f.amountMicro;
  const overBudget = after > f.limits.dailyBudgetMicro;

  checks.push(!overCap
    ? { id: 'cap', label: `At or under the ${cap} USDC cap`, status: 'pass', detail: `${amount} USDC needs no approval.` }
    : f.approved
      ? { id: 'cap', label: `At or under the ${cap} USDC cap`, status: 'pass', detail: `${amount} USDC is over the cap, and a person approved it.` }
      : f.canWaitForPerson === false
        ? { id: 'cap', label: `At or under the ${cap} USDC cap`, status: 'fail', detail: `${amount} USDC is over the cap, and a pay-per-call payment cannot wait for a person.` }
        : { id: 'cap', label: `At or under the ${cap} USDC cap`, status: 'approval', detail: `${amount} USDC is over the cap, so a person must approve it.` });

  checks.push(!overBudget
    ? { id: 'budget', label: `Inside the ${budget} USDC daily budget`, status: 'pass', detail: `${formatUsdc(after)} of ${budget} USDC used in 24 hours after this payment.` }
    : { id: 'budget', label: `Inside the ${budget} USDC daily budget`, status: 'fail', detail: `${formatUsdc(f.spent24hMicro)} USDC is already used, and ${amount} more would pass ${budget}.` });

  if (!payeeOk) return { outcome: 'refuse', reason: `"${clip(f.payeeAsked)}" is not on the list of approved payees.`, checks };
  if (overBudget) return { outcome: 'refuse', reason: `${amount} USDC would take the last 24 hours past the ${budget} USDC daily budget.`, checks };
  if (overCap && !f.approved && f.canWaitForPerson === false) return { outcome: 'refuse', reason: `${amount} USDC is over the ${cap} USDC cap, and a pay-per-call payment cannot wait for a person, so it is refused before anything is signed.`, checks };
  if (overCap && !f.approved) return { outcome: 'needs_approval', reason: `${amount} USDC is over the ${cap} USDC cap, so it waits for a person to approve it.`, checks };
  return { outcome: 'pay', reason: overCap ? `${amount} USDC was approved by a person and is inside the budget.` : `${amount} USDC is under the cap, on the list and inside the budget.`, checks };
}

function clip(s: string): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > 60 ? t.slice(0, 57) + '...' : t;
}
