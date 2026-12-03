'use client';
// Home, the one screen the room watches. Across the top, slim cards for each place the treasury holds
// money. In the middle, the balance and today's spending on the left, and the treasurer at work on
// the right: a robot marker walks through each real step while the steps are written out under it.
// At the foot, a chat bar to type or speak a request.
//
// The same component plays a recording. In that mode nothing is fetched: the position comes from the
// recording's snapshot and the events are replayed on their original timing.
import * as React from 'react';
import Link from 'next/link';
import { ArrowUpRightIcon, GasPumpIcon, GiftIcon, HandPalmIcon, PlayIcon, StopIcon, VaultIcon } from '@phosphor-icons/react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { AgentStage } from './agent-stage';
import { Composer } from './composer';
import { RoomRequests } from './room-requests';
import { foldRun, short, type Recording, type RunEvent, type Status } from './types';

const MAX_GAP_MS = 4000;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) }, cache: 'no-store' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `The server answered ${res.status}.`);
  return body as T;
}

/** A sum of money the way a bank sets it: whole units large, the cents smaller. */
function Money({ value, size = 'lg', light }: { value: number | null; size?: 'lg' | 'md' | 'sm'; light?: boolean }) {
  if (value === null) return <span>n/a</span>;
  const [whole, cents] = value.toFixed(2).split('.');
  const big = { lg: 'text-6xl', md: 'text-4xl', sm: 'text-xl' }[size];
  const small = { lg: 'text-3xl', md: 'text-2xl', sm: 'text-sm' }[size];
  return (
    <span aria-label={`${whole}.${cents}`} className="font-semibold tabular-nums tracking-tight">
      <span className={big}>{whole}</span><span className={`${small} ${light ? 'text-white/70' : 'text-muted-foreground'}`}>.{cents}</span>
    </span>
  );
}

type Activity = { requestId: string; at: number; payee: string; amountUsdc: string; status: string };
type Card = { requestId: string; network: string; brand: string; amountGbp: number; usdc?: number };

/** One slim account card in the strip across the top. */
function Account({ icon, label, children, sub, href, tone }: { icon: React.ReactNode; label: string; children: React.ReactNode; sub?: React.ReactNode; href?: string; tone?: 'hold' }) {
  const body = (
    <div className={`flex h-full items-center gap-3 rounded-2xl border bg-card px-3 py-2.5 shadow-xs sm:px-4 sm:py-3 transition-colors ${href ? 'hover:bg-muted/60' : ''} ${tone === 'hold' ? 'border-(--hold) bg-(--hold-soft)' : ''}`}>
      <span className={`hidden size-9 shrink-0 items-center justify-center rounded-full sm:flex ${tone === 'hold' ? 'bg-(--hold) text-white' : 'bg-muted text-foreground'}`}>{icon}</span>
      <div className="min-w-0 flex-1 leading-tight">
        <div className="text-sm text-muted-foreground">{label}</div>
        <div className="truncate">{children}</div>
        {sub ? <div className="truncate text-xs text-muted-foreground">{sub}</div> : null}
      </div>
    </div>
  );
  return href ? <Link href={href} className="block">{body}</Link> : body;
}

/** The one place the treasurer can spend from, set out as a card. */
function WalletCard({ balance, address, network, cap, href }: { balance: number | null; address: string | null; network: string; cap: string; href?: string }) {
  const body = (
    <div className="flex shrink-0 flex-col gap-3 rounded-2xl bg-linear-to-br from-[#5B6BF0] to-[#3341C4] px-5 py-4 text-white shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div className="leading-tight">
          <div className="text-base font-semibold">Treasury wallet</div>
          <div className="whitespace-nowrap text-sm text-white/70">USDC on {network}</div>
        </div>
        <span className="shrink-0 whitespace-nowrap rounded-full bg-white/15 px-2.5 py-1 text-xs font-medium">Spends from here</span>
      </div>
      <div className="flex items-baseline gap-2"><Money value={balance} size="md" light /><span className="text-base text-white/70">USDC</span></div>
      <div className="flex items-center justify-between gap-3 text-sm text-white/75">
        <span className="font-mono">{address ? short(address, 4) : 'No key set'}</span>
        <span>Up to {cap} a payment</span>
      </div>
    </div>
  );
  return href ? <a href={href} target="_blank" rel="noreferrer" className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2">{body}</a> : body;
}

export function Console({ recording, initialRunId }: { recording?: Recording; initialRunId?: string }) {
  const replay = Boolean(recording);
  const [status, setStatus] = React.useState<Status | null>(recording?.status ?? null);
  const [prompt, setPrompt] = React.useState(recording?.runs[0]?.prompt ?? '');
  const [runId, setRunId] = React.useState<string | null>(initialRunId ?? null);
  const [events, setEvents] = React.useState<RunEvent[]>([]);
  const [running, setRunning] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [replayIndex, setReplayIndex] = React.useState(0);
  const [replaySpent, setReplaySpent] = React.useState(0);
  const [replayCards, setReplayCards] = React.useState<Card[]>([]);
  const [activity, setActivity] = React.useState<Activity[]>([]);
  const [cards, setCards] = React.useState<Card[]>([]);
  const lastId = React.useRef(0);
  const timers = React.useRef<ReturnType<typeof setTimeout>[]>([]);

  // The treasurer's position, every two and a half seconds.
  React.useEffect(() => {
    if (replay) return;
    let alive = true;
    const load = () => api<Status>('/api/status').then((s) => { if (alive) { setStatus(s); } }).catch((e) => { if (alive) setError(e.message); });
    load();
    const t = setInterval(load, 2500);
    return () => { alive = false; clearInterval(t); };
  }, [replay]);

  // Pick up a run that is already going, so a page refresh in the middle of a payment loses nothing.
  React.useEffect(() => {
    if (replay || initialRunId) { if (initialRunId) setRunning(true); return; }
    api<{ runs: { id: string; status: string; prompt: string }[] }>('/api/runs').then(({ runs }) => {
      const live = runs.find((r) => r.status === 'running');
      if (live) { setRunId(live.id); setPrompt(live.prompt); setRunning(true); }
    }).catch(() => undefined);
  }, [replay, initialRunId]);

  // The run's events, polled over plain HTTP.
  React.useEffect(() => {
    if (replay || !runId || !running) return;
    let alive = true;
    const tick = async () => {
      try {
        const { run, events: fresh } = await api<{ run: { status: string; prompt: string }; events: RunEvent[] }>(`/api/runs/${runId}?after=${lastId.current}`);
        if (!alive) return;
        if (fresh.length) { lastId.current = fresh[fresh.length - 1].id; setEvents((old) => [...old, ...fresh]); }
        if (run.status !== 'running') setRunning(false);
      } catch (e) { if (alive) setError((e as Error).message); }
    };
    tick();
    const t = setInterval(tick, 600);
    return () => { alive = false; clearInterval(t); };
  }, [replay, runId, running]);

  React.useEffect(() => () => { timers.current.forEach(clearTimeout); }, []);

  const view = React.useMemo(() => foldRun(events), [events]);

  async function send() {
    setError(null);
    if (replay) return play();
    const text = prompt.trim();
    if (!text || running) return;
    try {
      const { runId: id } = await api<{ runId: string }>('/api/runs', { method: 'POST', body: JSON.stringify({ prompt: text }) });
      lastId.current = 0;
      setEvents([]);
      setRunId(id);
      setRunning(true);
      setPrompt('');
    } catch (e) { setError((e as Error).message); }
  }

  function play() {
    const run = recording!.runs[replayIndex];
    if (!run || running) return;
    setPrompt(run.prompt);
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setEvents([]);
    setRunning(true);
    let at = 0;
    let previous = 0;
    run.events.forEach((e, i) => {
      at += Math.min(e.t - previous, MAX_GAP_MS);
      previous = e.t;
      timers.current.push(setTimeout(() => {
        setEvents((old) => [...old, { id: i + 1, at: Date.now(), type: e.type, data: e.data }]);
        if (e.type === 'settled' && e.data.status === 'confirmed') {
          const sent = run.events.find((x) => x.type === 'broadcast' && x.data.requestId === e.data.requestId);
          if (sent) {
            setReplaySpent((n) => n + Number(sent.data.amountUsdc));
          }
        }
        if (e.type === 'code') {
          const sent = run.events.find((x) => x.type === 'broadcast' && x.data.requestId === e.data.requestId);
          setReplayCards((old) => [...old, { requestId: String(e.data.requestId), network: '', brand: String(e.data.brand), amountGbp: Number(e.data.amountGbp), usdc: sent ? Number(sent.data.amountUsdc) : undefined }]);
        }
        if (i === run.events.length - 1) {
          setRunning(false);
          setReplayIndex(replayIndex + 1);
          // The bar moves on to the next recorded request, so Send plays it.
          setPrompt(recording!.runs[replayIndex + 1]?.prompt ?? '');
        }
      }, at));
    });
  }

  // In a recording, the request box always holds the next recorded request once the last one is done.
  React.useEffect(() => {
    if (replay && !running && events.length === 0 && replayIndex === 0) setPrompt(recording!.runs[replayIndex]?.prompt ?? '');
  }, [replay, running, events.length, replayIndex, recording]);

  // Payments and gift cards for the accounts panel, read a little after anything changes.
  const tick = events.length + (running ? 1 : 0) + Math.floor((status?.at ?? 0) / 10000);
  React.useEffect(() => {
    if (replay) return;
    api<{ activity: Activity[] }>('/api/activity?limit=200').then((d) => setActivity(d.activity)).catch(() => undefined);
    api<{ cards: Card[] }>('/api/cards').then((d) => setCards(d.cards)).catch(() => undefined);
  }, [replay, tick]);

  async function toggleStop() {
    if (replay || !status) return;
    try {
      const { stopped } = await api<{ stopped: boolean }>('/api/stop', { method: 'POST', body: JSON.stringify({ on: !status.stopped }) });
      setStatus({ ...status, stopped });
    } catch (e) { setError((e as Error).message); }
  }

  async function approve(approvalId: string, verdict: 'approved' | 'rejected') {
    if (replay) return;
    try { await api('/api/approvals', { method: 'POST', body: JSON.stringify({ approvalId, verdict }) }); } catch (e) { setError((e as Error).message); }
  }

  if (!status) {
    return <div className="flex items-center gap-2 px-4 text-muted-foreground lg:px-6"><Spinner className="size-4" />{error ?? 'Reading the wallet'}</div>;
  }

  const real = status.network.money === 'real';
  const balance = status.usdc === null ? null : Number(status.usdc) - (replay ? replaySpent : 0);
  const recordedLeft = replay ? recording!.runs.length - replayIndex : 0;
  const canSend = replay ? !running && recordedLeft > 0 : !running && prompt.trim().length > 0 && !status.stopped;
  const people = status.payees.filter((p) => p.payable).map((p) => p.name);
  // In a recording the waiting payment comes from the replayed events, not from the server.
  const waiting = replay
    ? view.requests.filter((r) => r.approval && !r.approval.result).map((r) => ({ id: r.approval!.approvalId, payee: r.payee, amountUsdc: r.amountUsdc, summary: r.memo }))
    : status.pending;
  const held = waiting.reduce((n, p) => n + Number(p.amountUsdc), 0);
  const heldCards = replay ? replayCards : cards.filter((c) => c.network === status.network.key);
  // Gift cards count at what was paid for them in USDC, so the total stays in one currency.
  const paidFor = new Map(activity.filter((a) => a.status === 'confirmed').map((a) => [a.requestId, Number(a.amountUsdc)]));
  const cardsUsdc = heldCards.reduce((n, c) => n + (c.usdc ?? paidFor.get(c.requestId) ?? 0), 0);
  const total = balance === null ? null : balance + cardsUsdc;


  return (
    <div data-fit-screen className="flex min-h-0 flex-1 flex-col gap-4 md:gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 lg:px-6">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="mr-1 text-2xl font-semibold tracking-tight">Treasury</h1>
          <Badge variant="outline" className={`rounded-full bg-card px-3 text-sm ${real ? 'border-(--red) text-(--red)' : ''}`}>
            <span className={`mr-1.5 inline-block size-2 rounded-full ${real ? 'bg-(--red)' : 'bg-(--green)'}`} aria-hidden />{status.network.label}, {real ? 'real money' : 'test money'}
          </Badge>
          {real && !status.armed ? <Badge variant="outline" className="rounded-full bg-card px-3 text-sm">Sending is switched off</Badge> : null}
          {status.shop === 'practice' ? <Badge variant="outline" className="rounded-full bg-card px-3 text-sm">Practice shop</Badge> : null}
          {replay ? <Badge className="rounded-full bg-(--hold) px-3 text-sm text-white">Recording{recording!.simulated ? ', simulated' : ''}</Badge> : null}
        </div>
        <div className="flex items-center gap-2">
          {!replay && !real ? (
            <RoomRequests busy={running} testMoney={!real} onReleased={(id, text) => { lastId.current = 0; setEvents([]); setPrompt(''); void text; setRunId(id); setRunning(true); }} />
          ) : null}
          <Button size="lg" variant={status.stopped ? 'default' : 'outline'} className={`rounded-full px-4 ${status.stopped ? '' : 'border-(--red) bg-card text-(--red) hover:bg-(--red-soft)'}`} onClick={toggleStop} disabled={replay} aria-pressed={status.stopped}>
            {status.stopped ? <PlayIcon data-icon="inline-start" /> : <StopIcon weight="fill" data-icon="inline-start" />}
            {status.stopped ? 'Switch spending back on' : <>Stop <span className="hidden sm:inline">all </span>spending</>}
          </Button>
        </div>
      </div>

      {status.stopped ? (
        <div role="status" className="mx-4 rounded-xl border border-(--red) bg-(--red-soft) px-4 py-3 text-base font-medium text-(--red) lg:mx-6">
          All spending is stopped. Every request is refused until it is switched back on.
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2 px-4 sm:gap-3 lg:px-6 @4xl/main:grid-cols-3" aria-label="Summary">
        <Account icon={<VaultIcon weight="fill" className="size-4.5" />} label="Total holdings" sub="Wallet plus gift cards at cost">
          <Money value={total} size="sm" /> <span className="text-sm text-muted-foreground">USDC</span>
        </Account>
        <Account icon={<GasPumpIcon weight="fill" className="size-4.5" />} label="Network fees" sub={`ETH on ${status.network.label}`}>
          <span className="text-xl font-semibold tabular-nums tracking-tight">{status.eth ?? 'n/a'}</span> <span className="text-sm text-muted-foreground">ETH</span>
        </Account>
        {/* On a phone the third card takes the full width, so the strip stays two neat rows. */}
        <div className="col-span-2 @4xl/main:col-span-1">
        <Account icon={<HandPalmIcon weight="fill" className="size-4.5" />} label="Waiting for approval" tone={waiting.length ? 'hold' : undefined}
          sub={waiting.length ? `to ${waiting[0].payee}${waiting.length > 1 ? ` and ${waiting.length - 1} more` : ''}` : `Over ${status.cap} USDC needs a person`}>
          {waiting.length ? <><Money value={held} size="sm" /> <span className="text-sm text-muted-foreground">USDC</span></> : <span className="text-xl font-medium">None</span>}
        </Account>
        </div>
      </div>

      {error ? <p role="alert" className="px-4 text-sm text-(--red) lg:px-6">{error}</p> : null}

      <div data-fit-fill className="grid grid-cols-1 gap-4 px-4 lg:px-6 @4xl/main:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <section data-fit-panel className="flex min-w-0 flex-col gap-3 overflow-hidden rounded-2xl border bg-card p-4 shadow-sm lg:p-5" aria-label="Accounts">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-base font-semibold">Accounts</h2>
            {!replay ? (
              <Link href="/log" className="inline-flex items-center gap-1 text-sm font-medium underline-offset-4 hover:underline">All activity<ArrowUpRightIcon className="size-3.5" aria-hidden /></Link>
            ) : null}
          </div>

          <WalletCard balance={balance} address={status.address} network={status.network.label} cap={status.cap} href={!replay && status.addressUrl ? status.addressUrl : undefined} />

          <div className="flex min-h-0 flex-1 flex-col gap-2">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-medium">Gift cards</span>
              <span className="text-muted-foreground">{heldCards.length} held, codes hidden</span>
            </div>
            {heldCards.length ? (
              <div className="grid min-h-0 grid-cols-2 content-start gap-2 overflow-y-auto">
                {heldCards.map((c) => {
                  const usdc = c.usdc ?? paidFor.get(c.requestId);
                  return (
                    <div key={c.requestId} className="flex flex-col gap-0.5 rounded-xl border bg-background px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        <GiftIcon weight="fill" className="size-4 shrink-0 text-(--brand-blue)" aria-hidden />
                        <span className="truncate text-sm font-medium">{c.brand}</span>
                        <span className="ml-auto text-base font-semibold tabular-nums">£{c.amountGbp}</span>
                      </div>
                      <div className="truncate text-xs text-muted-foreground">{usdc ? `Paid ${usdc.toFixed(2)} USDC` : status.shop === 'practice' ? 'Practice card' : 'Gift card'}</div>
                    </div>
                  );
                })}
              </div>
            ) : <p className="text-sm text-muted-foreground">None yet.</p>}
          </div>
        </section>

        <AgentStage view={view} events={events} running={running} offline={replay} simulated={Boolean(recording?.simulated)} payees={people} cap={status.cap} budget={status.budget}
          onApprove={replay ? undefined : approve} />
      </div>

      <div className="sticky bottom-0 z-10 bg-linear-to-t from-background from-70% to-transparent px-4 pb-4 pt-2 lg:px-6">
        <Composer
          value={prompt} onChange={setPrompt} onSend={send} canSend={canSend} running={running} readOnly={replay}
          note={replay ? (recordedLeft ? `${recordedLeft} recorded ${recordedLeft === 1 ? 'request' : 'requests'} left in "${recording!.title}". Press send to play the next one.` : `End of "${recording!.title}".`) : undefined}
        />
      </div>
    </div>
  );
}
