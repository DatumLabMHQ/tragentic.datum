'use client';
// What happened to one request, in the order the room is told to watch it: the checks one line at a
// time, then a loud hold if a person is needed, then the payment's steps as a short vertical list.
import { ArrowSquareOutIcon, CheckCircleIcon, CircleIcon, HandPalmIcon, MinusCircleIcon, XCircleIcon } from '@phosphor-icons/react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { short, type Check, type RequestView } from './types';

const STEP_MS = 420;

function CheckIcon({ status }: { status: Check['status'] }) {
  if (status === 'pass') return <CheckCircleIcon weight="fill" className="size-6 shrink-0 text-(--green)" aria-hidden />;
  if (status === 'fail') return <XCircleIcon weight="fill" className="size-6 shrink-0 text-(--red)" aria-hidden />;
  if (status === 'approval') return <HandPalmIcon weight="fill" className="size-6 shrink-0 text-(--hold)" aria-hidden />;
  return <MinusCircleIcon className="size-6 shrink-0 text-muted-foreground" aria-hidden />;
}

const WORD: Record<Check['status'], string> = { pass: 'Pass', fail: 'Fail', approval: 'Needs a person', skip: 'Not checked' };

function appear(i: number): React.CSSProperties {
  return { animationDelay: `${i * STEP_MS}ms`, animationFillMode: 'both' };
}

export function Checks({ request }: { request: RequestView }) {
  return (
    <ol className="flex flex-col divide-y" aria-label="Rule checks">
      {request.checks.map((c, i) => (
        <li key={`${request.requestId}-${c.id}`} className="flex items-start gap-3 py-3 animate-in fade-in slide-in-from-left-2 duration-300" style={appear(i)}>
          <CheckIcon status={c.status} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="text-base font-medium">{c.label}</span>
              <span className="text-sm text-muted-foreground">{WORD[c.status]}</span>
            </div>
            <p className="text-sm text-muted-foreground">{c.detail}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** The raw reply from a pay-per-call service when it is asked without payment. */
export function Quote({ request }: { request: RequestView }) {
  const q = request.quote;
  if (!q) return null;
  return (
    <div className="flex flex-col gap-1 rounded-lg border bg-muted/40 p-4 font-mono text-sm animate-in fade-in duration-300" aria-label="The service's reply before payment">
      <span className="text-muted-foreground">GET {q.url}</span>
      <span className="text-base font-semibold text-(--hold)">HTTP {q.status} {q.statusText}</span>
      <span>price &nbsp;&nbsp; {q.amountUsdc} USDC</span>
      <span>pay to &nbsp; {short(q.payTo, 4)}</span>
      <span>network {q.network}</span>
    </div>
  );
}

/** The reply once the payment was accepted: the data that was bought. */
export function DataReply({ request }: { request: RequestView }) {
  const d = request.data;
  if (!d) return null;
  return (
    <div className="flex flex-col gap-1 rounded-lg border bg-muted/40 p-4 font-mono text-sm animate-in fade-in duration-300" aria-label="The service's reply after payment">
      <span className="text-base font-semibold text-(--green)">HTTP {d.status} OK</span>
      <pre className="whitespace-pre-wrap break-words">{JSON.stringify(d.body, null, 2)}</pre>
    </div>
  );
}

export function Verdict({ request }: { request: RequestView }) {
  const s = request.settled?.status;
  if (s === 'confirmed') return <Badge className="rounded-full bg-(--green) px-3 text-sm text-white">Paid</Badge>;
  if (s === 'unknown') return <Badge className="rounded-full bg-(--hold) px-3 text-sm text-white">Pending on the network</Badge>;
  if (s === 'failed' || request.outcome === 'refuse') return <Badge className="rounded-full bg-(--red) px-3 text-sm text-white">Refused</Badge>;
  if (request.approval && !request.approval.result) return <Badge className="rounded-full bg-(--hold) px-3 text-sm text-white">Held for approval</Badge>;
  if (request.broadcast) return <Badge variant="secondary" className="text-sm">Sending</Badge>;
  if (request.outcome) return <Badge variant="secondary" className="text-sm">Working</Badge>;
  return <Badge variant="outline" className="text-sm">Checking</Badge>;
}

/** The stop that the room has to notice: the treasurer's verdict and its reason, waiting for a person. */
export function Hold({ request, budgetLine, onApprove }: { request: RequestView; budgetLine: string; onApprove?: (approvalId: string, verdict: 'approved' | 'rejected') => void }) {
  const a = request.approval;
  if (!a || a.result) return null;
  return (
    <div role="status" className="flex flex-col gap-2 rounded-lg border border-(--hold) bg-(--hold-soft) p-4 animate-in fade-in duration-300" style={appear(request.checks.length)}>
      <div className="flex items-center gap-2 text-(--hold)">
        <HandPalmIcon weight="fill" className="size-5" aria-hidden />
        <span className="text-base font-semibold">Held for a person to approve</span>
      </div>
      <p className="text-lg leading-snug">{request.reason}</p>
      <p className="text-base text-muted-foreground">{budgetLine}</p>
      {onApprove ? (
        <div className="flex flex-wrap items-center gap-2 pt-1 text-sm text-muted-foreground">
          <span>If the phone fails:</span>
          <Button size="sm" variant="outline" onClick={() => onApprove(a.approvalId, 'approved')}>Approve on this laptop</Button>
          <Button size="sm" variant="ghost" onClick={() => onApprove(a.approvalId, 'rejected')}>Reject</Button>
        </div>
      ) : null}
    </div>
  );
}

type Step = { key: string; label: string; detail: React.ReactNode; state: 'done' | 'active' | 'failed' | 'hold' };

function steps(request: RequestView): Step[] {
  const out: Step[] = [];
  const a = request.approval;
  if (request.estimate) out.push({ key: 'price', label: 'Priced', detail: `£${request.estimate.amountGbp} ${request.estimate.brand}, about ${request.estimate.usdc} USDC`, state: 'done' });
  if (a) {
    out.push(!a.result ? { key: 'approval', label: 'Approval', detail: 'Waiting for a person', state: 'hold' }
      : a.result === 'approved' ? { key: 'approval', label: 'Approved', detail: who(a.by), state: 'done' }
      : { key: 'approval', label: a.result === 'rejected' ? 'Rejected' : 'Not answered in time', detail: who(a.by), state: 'failed' });
  }
  if (request.invoice) out.push({ key: 'invoice', label: 'Invoice', detail: `${request.invoice.amountUsdc} USDC, from ${request.invoice.shop}`, state: 'done' });
  if (request.broadcast) {
    out.push({ key: 'sent', label: 'Sent', detail: <>{`${request.broadcast.amountUsdc} USDC to ${request.payee}, `}<span className="font-mono text-sm">{short(request.broadcast.txHash)}</span></>, state: 'done' });
    const s = request.settled?.status;
    out.push(!s ? { key: 'confirm', label: 'Confirming', detail: 'Waiting for the network', state: 'active' }
      : s === 'confirmed' ? { key: 'confirm', label: 'Confirmed', detail: 'Recorded on the public ledger', state: 'done' }
      : s === 'unknown' ? { key: 'confirm', label: 'Pending', detail: 'Sent and not seen yet. It will not be sent again', state: 'hold' }
      : { key: 'confirm', label: 'Failed', detail: 'The network rejected it and no USDC moved', state: 'failed' });
  }
  if (request.kind === 'purchase' && request.settled?.status === 'confirmed') {
    out.push(request.code
      ? { key: 'shop', label: 'Delivered', detail: `The shop took ${request.code.waitedSeconds} seconds`, state: 'done' }
      : { key: 'shop', label: 'Shop', detail: shopWord(request.shopStatus?.status), state: 'active' });
  }
  if (request.code) out.push({ key: 'code', label: 'Code', detail: <span className="font-mono text-lg tracking-wider">{request.code.masked}</span>, state: 'done' });
  return out;
}

const DOT: Record<Step['state'], string> = { done: 'bg-(--green)', active: 'bg-(--brand-blue)', failed: 'bg-(--red)', hold: 'bg-(--hold)' };

export function Outcome({ request, offline, simulated }: { request: RequestView; offline: boolean; simulated?: boolean }) {
  const list = steps(request);
  const refused = request.settled && request.settled.status !== 'confirmed';
  if (!list.length && !refused) return null;
  return (
    <div className="flex flex-col gap-4 animate-in fade-in duration-300" style={appear(request.checks.length)}>
      {list.length ? (
        <ol className="flex flex-col" aria-label="Payment steps">
          {list.map((s, i) => (
            <li key={s.key} className="relative flex gap-3 pb-4 last:pb-0">
              {i < list.length - 1 ? <span className="absolute left-[5px] top-4 h-full w-px bg-border" aria-hidden /> : null}
              <span className={`relative mt-1.5 size-[11px] shrink-0 rounded-full ${DOT[s.state]} ${s.state === 'active' ? 'animate-pulse' : ''}`} aria-hidden />
              <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4">
                <span className="text-base font-medium">{s.label}</span>
                <span className="text-base text-muted-foreground">{s.state === 'active' ? <span className="inline-flex items-center gap-2"><Spinner className="size-4" />{s.detail}</span> : s.detail}</span>
              </div>
            </li>
          ))}
        </ol>
      ) : null}

      {request.broadcast ? (
        offline
          ? <p className="text-sm text-muted-foreground">{simulated ? 'Simulated. No transaction was sent and no money moved.' : `Recording. The transaction is ${short(request.broadcast.txHash, 10)} on the block explorer.`}</p>
          : <Button size="lg" variant="outline" className="self-start rounded-full bg-background px-4" render={<a href={request.broadcast.explorerUrl} target="_blank" rel="noreferrer" />}>
              <ArrowSquareOutIcon data-icon="inline-start" />Open on the block explorer
            </Button>
      ) : null}

      {refused ? <p className="text-base">{request.settled!.reason}</p> : null}
    </div>
  );
}

function who(by: string | null): string {
  if (!by) return '';
  if (by.startsWith('phone: ')) return by === 'phone: the approver' ? 'On the phone' : `By ${by.slice(7)}, on the phone`;
  return by === 'presenter laptop' ? 'On the laptop' : `By ${by}`;
}

function shopWord(status?: string): string {
  switch (status) {
    case 'unpaid': return 'Waiting for the shop to see the payment';
    case 'payment_detected': return 'The shop has seen the payment';
    case 'payment_confirmed': return 'The shop has confirmed the payment';
    case 'pending': return 'The shop is preparing the card';
    case undefined: return 'Asking the shop';
    default: return `Shop status: ${status.replace(/_/g, ' ')}`;
  }
}

export function EmptyChecks({ cap, budget }: { cap: string; budget: string }) {
  const rows = ['Stop button is off', 'Payee is on the list', `At or under the ${cap} USDC cap`, `Inside the ${budget} USDC daily budget`];
  return (
    <ol className="flex flex-col divide-y" aria-label="Rule checks">
      {rows.map((r) => (
        <li key={r} className="flex items-center gap-3 py-3 text-muted-foreground">
          <CircleIcon className="size-6 shrink-0" aria-hidden />
          <span className="text-base">{r}</span>
        </li>
      ))}
    </ol>
  );
}
