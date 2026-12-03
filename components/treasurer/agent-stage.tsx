'use client';
// The middle of Home: the treasurer at work. A robot marker walks along a track of the steps a
// request goes through, and under it each real step the treasurer took is written out as it happens.
// Every line comes from an event the server recorded. Nothing here is animated for show alone: if
// the marker moves, a step has really finished.
import * as React from 'react';
import { ArrowSquareOutIcon, CheckIcon, HandPalmIcon, RobotIcon, XIcon } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { SpendChart, type RefusedPoint, type SpendPoint } from './spend-chart';
import { short, type Check, type RequestView, type RunEvent, type RunView } from './types';

type StationKey = 'read' | 'find' | 'quote' | 'rules' | 'approval' | 'invoice' | 'pay' | 'deliver' | 'data';
type StationState = 'todo' | 'active' | 'done' | 'failed' | 'hold';
type Station = { key: StationKey; label: string; state: StationState };

/** The track for one request, in order, with the state of each stop worked out from the events. */
function track(view: RunView, events: RunEvent[], running: boolean): Station[] {
  const r = view.requests[0];
  const kind = r?.kind ?? toolKind(events);
  const keys: StationKey[] =
    kind === 'purchase' ? ['read', 'find', 'rules', ...(r?.approval ? ['approval' as const] : []), 'invoice', 'pay', 'deliver']
    : kind === 'x402' ? ['read', 'quote', 'rules', 'pay', 'data']
    : ['read', 'rules', 'pay'];
  const label: Record<StationKey, string> = {
    read: 'Read', find: 'Find', quote: 'Price', rules: 'Rules', approval: 'Approval', invoice: 'Invoice', pay: 'Pay', deliver: 'Deliver', data: 'Data',
  };
  const has = (t: string) => events.some((e) => e.type === t);
  const done: Partial<Record<StationKey, StationState>> = {};
  if (has('tool_call') || r) done.read = 'done';
  // A purchase can only reach the rules with a price from the shop, so a checked purchase was found.
  if (r?.estimate || (kind === 'purchase' && r?.outcome)) done.find = 'done';
  if (r?.quote) done.quote = 'done';
  if (r?.outcome) done.rules = r.outcome === 'refuse' ? 'failed' : 'done';
  if (r?.approval) done.approval = !r.approval.result ? 'hold' : r.approval.result === 'approved' ? 'done' : 'failed';
  if (r?.invoice) done.invoice = 'done';
  if (r?.broadcast) done.pay = r.settled?.status === 'confirmed' ? 'done' : r.settled?.status === 'failed' ? 'failed' : r.settled?.status === 'unknown' ? 'hold' : 'active';
  if (r?.settled?.status === 'failed' && !r.broadcast) done[r.outcome === 'refuse' ? 'rules' : 'pay'] = 'failed';
  if (r?.code) done.deliver = 'done';
  else if (r?.shopStatus || (kind === 'purchase' && r?.settled?.status === 'confirmed')) done.deliver = 'active';
  if (r?.data) done.data = 'done';

  const out: Station[] = keys.map((key) => ({ key, label: label[key], state: done[key] ?? 'todo' }));
  const stopped = out.some((s) => s.state === 'failed' || s.state === 'hold');
  // While it runs and nothing has stopped it, the first stop still to do is the one being worked on.
  if (running && !stopped) {
    const next = out.find((s) => s.state === 'todo' || s.state === 'active');
    if (next) next.state = 'active';
  }
  return out;
}

function toolKind(events: RunEvent[]): RequestView['kind'] {
  const tool = events.find((e) => e.type === 'tool_call')?.data.tool;
  return tool === 'buy_gift_card' ? 'purchase' : tool === 'buy_data' ? 'x402' : 'transfer';
}

/** Where the marker stands: the last stop reached, or the one being worked on. */
function position(stations: Station[]): number {
  let at = 0;
  stations.forEach((s, i) => { if (s.state !== 'todo') at = i; });
  return at;
}

type Mood = 'idle' | 'working' | 'held' | 'refused' | 'paid' | 'answered';

function mood(view: RunView, running: boolean, events: RunEvent[]): Mood {
  const r = view.requests[0];
  if (!events.length) return 'idle';
  if (r?.approval && !r.approval.result) return 'held';
  if (running) return 'working';
  if (r?.settled?.status === 'confirmed') return 'paid';
  if (r && (r.outcome === 'refuse' || r.settled?.status === 'failed' || r.approval?.result === 'rejected' || r.approval?.result === 'expired')) return 'refused';
  return 'answered';
}

const MOOD_TEXT: Record<Mood, string> = { idle: 'Ready', working: 'Working', held: 'Waiting for a person', refused: 'Refused', paid: 'Paid', answered: 'Done' };
const MOOD_TONE: Record<Mood, string> = {
  idle: 'text-muted-foreground', working: 'text-(--brand-blue)', held: 'text-(--hold)', refused: 'text-(--red)', paid: 'text-(--green)', answered: 'text-foreground',
};
const TOKEN_TONE: Record<Mood, string> = {
  idle: 'bg-(--brand-blue)', working: 'bg-(--brand-blue)', held: 'bg-(--hold)', refused: 'bg-(--red)', paid: 'bg-(--green)', answered: 'bg-(--brand-blue)',
};

function Track({ stations, mood: m }: { stations: Station[]; mood: Mood }) {
  const at = position(stations);
  const n = stations.length;
  const pct = (i: number) => (n === 1 ? 50 : (i / (n - 1)) * 100);
  return (
    <div className="px-6 pb-2 pt-12" aria-label="Where the treasurer is">
      <div className="relative h-1.5">
        <div className="absolute inset-0 rounded-full bg-border" />
        <div className="absolute inset-y-0 left-0 rounded-full bg-(--brand-blue) transition-[width] duration-700 ease-out" style={{ width: `${pct(at)}%` }} />
        {stations.map((s, i) => (
          <span key={s.key} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ left: `${pct(i)}%` }}>
            <span className={`flex size-4 items-center justify-center rounded-full border-2 ${
              s.state === 'done' ? 'border-(--brand-blue) bg-(--brand-blue)' : s.state === 'failed' ? 'border-(--red) bg-(--red)' : s.state === 'hold' ? 'border-(--hold) bg-(--hold)' : s.state === 'active' ? 'border-(--brand-blue) bg-card' : 'border-border bg-card'}`} />
          </span>
        ))}
        <div className="absolute -top-11 -translate-x-1/2 transition-[left] duration-700 ease-out" style={{ left: `${pct(at)}%` }} aria-hidden>
          <span className={`relative flex size-9 items-center justify-center rounded-full text-white shadow-md ${TOKEN_TONE[m]} ${m === 'working' ? 'tg-walk' : ''}`}>
            {m === 'working' ? <span className="absolute inset-0 animate-ping rounded-full bg-(--brand-blue) opacity-25 motion-reduce:hidden" /> : null}
            <RobotIcon weight="fill" className="relative size-5" />
          </span>
        </div>
      </div>
      <div className="relative mt-3 h-5">
        {stations.map((s, i) => (
          // The first and last labels line up with the ends of the track, so neither is cut off.
          <span key={s.key} className={`absolute whitespace-nowrap text-sm ${i === 0 ? '-translate-x-1.5' : i === n - 1 ? '-translate-x-[calc(100%-0.375rem)]' : '-translate-x-1/2'} ${s.state === 'todo' ? 'text-muted-foreground' : 'font-medium'}`} style={{ left: `${pct(i)}%` }}>{s.label}</span>
        ))}
      </div>
    </div>
  );
}

type Chart = { paid: SpendPoint[]; refused: RefusedPoint[]; budget: number; now: number };
type Line = { id: number; t: number; tone: 'plain' | 'good' | 'bad' | 'hold' | 'code'; text: React.ReactNode; checks?: Check[]; chart?: Chart };

function shopWord(status?: string): string {
  switch (status) {
    case 'unpaid': return 'Waiting for the shop to see the payment';
    case 'payment_detected': return 'The shop has seen the payment';
    case 'payment_confirmed': return 'The shop has confirmed the payment';
    case 'pending': return 'The shop is preparing the card';
    case 'complete': return 'The shop has issued the card';
    default: return `Shop: ${String(status ?? '').replace(/_/g, ' ')}`;
  }
}

function who(by: string | null): string {
  if (!by) return '';
  if (by.startsWith('phone: ')) return by === 'phone: the approver' ? ' on the phone' : ` by ${by.slice(7)}, on the phone`;
  return by === 'presenter laptop' ? ' on the laptop' : ` by ${by}`;
}

/** One plain line for every step the treasurer really took. */
function lines(events: RunEvent[]): Line[] {
  const start = events[0]?.at ?? 0;
  const out: Line[] = [];
  let rulesSeen = 0;
  for (const e of events) {
    const d = e.data;
    const t = (e.at - start) / 1000;
    const push = (tone: Line['tone'], text: React.ReactNode, checks?: Check[], chart?: Chart) => out.push({ id: e.id, t, tone, text, checks, chart });
    switch (e.type) {
      case 'tool_call': {
        const i = d.input ?? {};
        if (d.tool === 'get_status') push('plain', 'Read the balance and the limits');
        else if (d.tool === 'pay_usdc') push('plain', `Preparing ${i.amount_usdc} USDC to ${i.payee}`);
        else if (d.tool === 'buy_gift_card') push('plain', `Looking for a £${i.amount_gbp} ${i.brand} gift card`);
        else if (d.tool === 'buy_data') push('plain', `Calling the ${i.service} data service`);
        break;
      }
      case 'estimate': push('plain', `Found ${d.brand} £${d.amountGbp} at ${d.shop}, about ${d.usdc} USDC`); break;
      case 'x402_quote': push('code', <><span className="text-muted-foreground">GET {d.url}</span><br /><span className="text-(--hold)">HTTP {d.status} {d.statusText}</span> · price {d.amountUsdc} USDC</>); break;
      case 'checks': {
        rulesSeen += 1;
        const tone = d.outcome === 'refuse' ? 'bad' : d.outcome === 'needs_approval' ? 'hold' : 'good';
        if (rulesSeen === 1 || d.outcome === 'refuse') push(tone, rulesSeen === 1 ? 'Checked the rules' : 'Checked again before signing', d.checks);
        else push(tone, 'Checked the rules again just before signing');
        break;
      }
      case 'approval_wait': push('hold', `Held. ${d.amountUsdc} USDC is over the cap, so a person must approve it`); break;
      case 'approval_result': push(d.status === 'approved' ? 'good' : 'bad', d.status === 'approved' ? `Approved${who(d.by)}` : d.status === 'rejected' ? `Rejected${who(d.by)}` : 'Nobody approved it in time'); break;
      case 'invoice': push('plain', `Invoice from ${d.shop}: ${d.amountUsdc} USDC`); break;
      case 'broadcast': push('plain', <>Signed and sent {d.amountUsdc} USDC <span className="font-mono text-muted-foreground">{short(String(d.txHash))}</span></>); break;
      case 'settled':
        if (d.status === 'confirmed') push('good', 'Confirmed on the public ledger');
        else if (d.status === 'unknown') push('hold', 'Sent and not seen yet. It will not be sent again');
        else push('bad', d.reason || 'Refused');
        break;
      case 'shop_status': push('plain', shopWord(d.status)); break;
      case 'code': push('good', <>Card delivered <span className="font-mono tracking-wider">{d.masked}</span></>); break;
      case 'x402_data': push('code', <><span className="text-(--green)">HTTP {d.status} OK</span> · data received</>); break;
      case 'spending': {
        const paid = (d.paid ?? []) as SpendPoint[];
        push('plain', `Spent ${d.spentUsdc} of the ${d.budgetUsdc} USDC daily budget in the last 24 hours, across ${paid.length} ${paid.length === 1 ? 'payment' : 'payments'}`, undefined,
          { paid, refused: (d.refused ?? []) as RefusedPoint[], budget: Number(d.budgetUsdc), now: Number(d.now) });
        break;
      }
      case 'error': push('bad', String(d.text ?? 'Something went wrong')); break;
    }
  }
  return out;
}

const DOT: Record<Line['tone'], string> = { plain: 'bg-foreground/40', good: 'bg-(--green)', bad: 'bg-(--red)', hold: 'bg-(--hold)', code: 'bg-foreground/40' };

function CheckPill({ c }: { c: Check }) {
  const tone = c.status === 'pass' ? 'border-(--green)/30 text-(--green)' : c.status === 'fail' ? 'border-(--red)/40 bg-(--red-soft) text-(--red)' : c.status === 'approval' ? 'border-(--hold)/40 bg-(--hold-soft) text-(--hold)' : 'text-muted-foreground';
  const Icon = c.status === 'pass' ? CheckIcon : c.status === 'fail' ? XIcon : c.status === 'approval' ? HandPalmIcon : null;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-sm ${tone}`} title={c.detail}>
      {Icon ? <Icon weight="bold" className="size-3.5" aria-hidden /> : null}{c.label}
    </span>
  );
}

export function AgentStage({ view, events, running, offline, simulated, payees, cap, budget, onApprove }: {
  view: RunView; events: RunEvent[]; running: boolean; offline: boolean; simulated: boolean; payees: string[]; cap: string; budget: string;
  onApprove?: (approvalId: string, verdict: 'approved' | 'rejected') => void;
}) {
  const m = mood(view, running, events);
  const stations = track(view, events, running);
  const log = lines(events);
  const r = view.requests[0];
  // Keep the newest step in view by scrolling the log box only, never the page behind it.
  const box = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => { const el = box.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); }, [log.length, view.reply, running, r?.approval?.result]);

  return (
    <section data-fit-panel className="flex min-h-[26rem] flex-col overflow-hidden rounded-2xl border bg-card shadow-sm" aria-label="The treasurer">
      <header className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-full bg-(--brand-blue) text-white"><RobotIcon weight="fill" className="size-4.5" /></span>
          <div className="leading-tight">
            <div className="text-base font-semibold">Treasurer</div>
            <div className={`flex items-center gap-1.5 text-sm ${MOOD_TONE[m]}`} role="status">
              {m === 'working' ? <Spinner className="size-3.5" /> : null}{MOOD_TEXT[m]}
            </div>
          </div>
        </div>
        {r?.amountUsdc ? (
          <div className="text-right leading-tight">
            <div className="text-xl font-semibold tabular-nums tracking-tight">{r.amountUsdc} <span className="text-sm font-normal text-muted-foreground">USDC</span></div>
            <div className="max-w-56 truncate text-sm text-muted-foreground">to {r.payee}</div>
          </div>
        ) : null}
      </header>

      {m === 'idle' ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-y-auto px-6 py-6 text-center">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-(--brand-blue) text-white"><RobotIcon weight="fill" className="size-6" /></span>
          <p className="text-lg font-medium">Ready for a request</p>
          <p className="max-w-md text-sm text-muted-foreground">Pays up to {cap} USDC on its own and never more than {budget} in a day. Above {cap}, it waits for a person.</p>
          {payees.length ? (
            <div className="flex max-w-md flex-wrap justify-center gap-1.5 pt-1">
              {payees.map((p) => <span key={p} className="rounded-full border bg-background px-2.5 py-0.5 text-sm">{p}</span>)}
            </div>
          ) : null}
        </div>
      ) : (
        <>
          {r || events.some((e) => e.type === 'tool_call') ? <Track stations={stations} mood={m} /> : <div className="pt-4" />}
          <div ref={box} data-fit-scroll className="flex max-h-[24rem] min-h-0 flex-1 flex-col gap-0 overflow-y-auto px-5 pb-4 pt-2" aria-live="polite">
            {view.prompt ? (
              <div className="mb-3 self-end rounded-2xl rounded-br-md bg-(--brand-blue) px-4 py-2.5 text-base text-white">{view.prompt}</div>
            ) : null}
            <ol className="flex flex-col">
              {log.map((l, i) => (
                <li key={`${l.id}-${i}`} className="relative flex gap-3 pb-3 animate-in fade-in slide-in-from-bottom-1 duration-300 last:pb-0">
                  {i < log.length - 1 ? <span className="absolute left-[4px] top-3.5 h-full w-px bg-border" aria-hidden /> : null}
                  <span className={`relative mt-2 size-[9px] shrink-0 rounded-full ${DOT[l.tone]}`} aria-hidden />
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="flex items-baseline justify-between gap-4">
                      <span className={`text-base ${l.tone === 'code' ? 'font-mono text-sm leading-relaxed' : ''} ${l.tone === 'bad' ? 'text-(--red)' : ''}`}>{l.text}</span>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{l.t.toFixed(1)}s</span>
                    </div>
                    {l.checks?.length ? <div className="flex flex-wrap gap-1.5">{l.checks.map((c) => <CheckPill key={c.id} c={c} />)}</div> : null}
                    {l.chart ? <div className="flex h-48 flex-col rounded-xl border bg-background px-2 pt-2"><SpendChart {...l.chart} /></div> : null}
                  </div>
                </li>
              ))}
              {running && m === 'working' ? (
                <li className="flex items-center gap-3 pt-1 text-sm text-muted-foreground"><Spinner className="size-3.5" />Working</li>
              ) : null}
            </ol>

            {r?.approval && !r.approval.result ? (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-(--hold) bg-(--hold-soft) px-4 py-3">
                <span className="text-base font-medium">Held for approval</span>
                {onApprove ? (
                  <div className="flex gap-2">
                    <Button size="sm" className="rounded-full" onClick={() => onApprove(r.approval!.approvalId, 'approved')}>Approve on this laptop</Button>
                    <Button size="sm" variant="ghost" className="rounded-full" onClick={() => onApprove(r.approval!.approvalId, 'rejected')}>Reject</Button>
                  </div>
                ) : null}
              </div>
            ) : null}

            {view.reply && !running ? (
              <div className="mt-4 flex gap-3 rounded-2xl rounded-bl-md bg-muted px-4 py-3">
                <RobotIcon weight="fill" className="mt-0.5 size-5 shrink-0 text-(--brand-blue)" aria-hidden />
                <p className="text-base leading-snug">{view.reply}</p>
              </div>
            ) : null}

            {r?.broadcast && !running ? (
              offline
                ? <p className="mt-3 text-sm text-muted-foreground">{simulated ? 'Simulated. No transaction was sent.' : `Recording. The transaction is ${short(r.broadcast.txHash, 10)} on the block explorer.`}</p>
                : <Button size="sm" variant="outline" className="mt-3 self-start rounded-full" render={<a href={r.broadcast.explorerUrl} target="_blank" rel="noreferrer" />}>
                    <ArrowSquareOutIcon data-icon="inline-start" />Open on the block explorer
                  </Button>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}
