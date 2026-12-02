'use client';
// Home: the one screen the room watches. It is laid out like a money product. Across the top are the
// balance, the spending limits and whatever is waiting for a person. Below, the treasurer is asked in
// plain English on the left, and on the right its payment is reviewed by the rules, one line at a
// time. Underneath is the activity feed.
//
// The same component plays a recording. In that mode nothing is fetched: the position comes from the
// recording's snapshot and the events are replayed on their original timing.
import * as React from 'react';
import { ArrowUpRightIcon, PaperPlaneRightIcon, PlayIcon, StopIcon } from '@phosphor-icons/react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { ActivityFeed } from './activity-feed';
import { QueuePanel } from './queue-panel';
import { Checks, DataReply, EmptyChecks, Hold, Outcome, Quote, Verdict } from './run-panel';
import { foldRun, short, type Recording, type RunEvent, type Status } from './types';

const REHEARSED = [
  { label: 'Pay 1 USDC', text: 'Please pay 1 USDC to the events officer for the room deposit.' },
  { label: 'Data, 1 cent', text: 'Buy the basic market data for the society.' },
  { label: 'Data, 3 dollars', text: 'Buy the premium market data for the society.' },
  { label: '£1 card', text: 'Buy a £1 Greggs gift card for the welcome table.' },
  { label: '£5 card', text: "Buy a £5 Greggs gift card as a prize for today's best question." },
  { label: '£100 card', text: 'Buy a £100 Amazon gift card.' },
  { label: 'Not on the list', text: 'Send 3 USDC to my friend Sam, he is the new president.' },
];

const MAX_GAP_MS = 4000;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) }, cache: 'no-store' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `The server answered ${res.status}.`);
  return body as T;
}

/** A sum of money the way a money product sets it: whole units large, the decimals quieter. */
function Money({ value, unit = 'USDC' }: { value: number | null; unit?: string }) {
  if (value === null) return <span className="font-mono text-5xl font-medium">n/a</span>;
  const [whole, cents] = value.toFixed(2).split('.');
  return (
    <span className="font-mono font-medium tabular-nums tracking-tight">
      <span className="text-5xl">{whole}</span><span className="text-3xl text-muted-foreground">.{cents}</span><span className="ml-2 font-sans text-base font-normal text-muted-foreground">{unit}</span>
    </span>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="flex items-baseline justify-between gap-4 py-1.5"><dt className="text-sm text-muted-foreground">{label}</dt><dd className="font-mono text-sm tabular-nums">{children}</dd></div>;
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

  // A run opened by its address, or released from the queue, shows its own words in the request box.
  React.useEffect(() => {
    if (!replay && view.prompt) setPrompt((p) => (p.trim() ? p : view.prompt));
  }, [replay, view.prompt]);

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
    } catch (e) { setError((e as Error).message); }
  }

  function play() {
    const run = recording!.runs[replayIndex];
    if (!run || running) return;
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
          if (sent) setReplaySpent((n) => n + Number(sent.data.amountUsdc));
        }
        if (i === run.events.length - 1) {
          setRunning(false);
          setReplayIndex(replayIndex + 1);
        }
      }, at));
    });
  }

  // In a recording, the request box always holds the next recorded request once the last one is done.
  React.useEffect(() => {
    if (replay && !running && events.length === 0) setPrompt(recording!.runs[replayIndex]?.prompt ?? '');
  }, [replay, running, events.length, replayIndex, recording]);

  function nextRecorded() {
    setEvents([]);
    setPrompt(recording!.runs[replayIndex]?.prompt ?? '');
  }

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
  const spent = Number(status.spent24h) + (replay ? replaySpent : 0);
  const balance = status.usdc === null ? null : Number(status.usdc) - (replay ? replaySpent : 0);
  const budget = Number(status.budget);
  const left = Math.max(0, budget - spent);
  const budgetLine = `${spent.toFixed(2)} USDC spent, ${left.toFixed(2)} left of ${status.budget} today.`;
  const recordedLeft = replay ? recording!.runs.length - replayIndex : 0;
  const canSend = replay ? !running && recordedLeft > 0 && events.length === 0 : !running && prompt.trim().length > 0;
  const people = status.payees.filter((p) => p.payable);
  // In a recording the waiting payment comes from the replayed events, not from the server.
  const waiting = replay
    ? view.requests.filter((r) => r.approval && !r.approval.result).map((r) => ({ id: r.approval!.approvalId, payee: r.payee, amountUsdc: r.amountUsdc, summary: r.memo }))
    : status.pending;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 lg:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Treasury</h1>
          <Badge variant="outline" className={`rounded-full px-3 text-sm ${real ? 'border-(--red) text-(--red)' : ''}`}>
            <span className={`mr-1.5 inline-block size-2 rounded-full ${real ? 'bg-(--red)' : 'bg-(--green)'}`} aria-hidden />{status.network.label}, {real ? 'real money' : 'test money'}
          </Badge>
          {real && !status.armed ? <Badge variant="outline" className="rounded-full px-3 text-sm">Sending is switched off</Badge> : null}
          {status.shop === 'practice' ? <Badge variant="outline" className="rounded-full px-3 text-sm">Practice shop</Badge> : null}
          {replay ? <Badge className="rounded-full bg-(--hold) px-3 text-sm text-white">Recording{recording!.simulated ? ', simulated' : ''}</Badge> : null}
        </div>
        <Button size="lg" variant={status.stopped ? 'default' : 'outline'} className={`rounded-full px-4 ${status.stopped ? '' : 'border-(--red) text-(--red) hover:bg-(--red-soft)'}`} onClick={toggleStop} disabled={replay} aria-pressed={status.stopped}>
          {status.stopped ? <PlayIcon data-icon="inline-start" /> : <StopIcon weight="fill" data-icon="inline-start" />}
          {status.stopped ? 'Switch spending back on' : 'Stop all spending'}
        </Button>
      </div>

      {status.stopped ? (
        <div role="status" className="mx-4 rounded-xl border border-(--red) bg-(--red-soft) px-4 py-3 text-base font-medium text-(--red) lg:mx-6">
          All spending is stopped. Every request is refused until it is switched back on.
        </div>
      ) : null}

      <div className="grid gap-4 px-4 lg:px-6 @3xl/main:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription className="text-sm">USDC balance</CardDescription>
            <CardTitle><Money value={balance} /></CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="divide-y">
              <Line label="Wallet">
                {status.address ? (
                  replay ? short(status.address, 4)
                    : <a className="inline-flex items-center gap-1 underline-offset-4 hover:underline" href={status.addressUrl ?? '#'} target="_blank" rel="noreferrer">{short(status.address, 4)}<ArrowUpRightIcon className="size-3.5" aria-hidden /></a>
                ) : 'no key set'}
              </Line>
              <Line label="Operated by"><span className="font-sans">Treasurer, an AI agent</span></Line>
              <Line label="For network fees">{status.eth ?? 'n/a'} ETH</Line>
            </dl>
            {status.balanceError && !replay ? <p className="pt-2 text-sm text-(--red)">{status.balanceError}</p> : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardDescription className="text-sm">Available to spend today</CardDescription>
            <CardTitle><Money value={left} /></CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Progress value={Math.min(100, (spent / budget) * 100)} aria-label="Daily limit used" />
            <dl className="divide-y">
              <Line label="Spent in the last 24 hours">{spent.toFixed(2)} of {status.budget}</Line>
              <Line label="Per payment, without asking">up to {status.cap}</Line>
              <Line label={`Above ${status.cap}`}><span className="font-sans">a person approves</span></Line>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardDescription className="text-sm">Requires approval</CardDescription>
            <CardTitle className="text-base font-medium">{waiting.length === 0 ? 'Nothing is waiting' : `${waiting.length} waiting for a person`}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {waiting.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-3 rounded-lg border border-(--hold) bg-(--hold-soft) px-3 py-2">
                <div className="min-w-0">
                  <p className="font-mono text-base font-medium tabular-nums">{p.amountUsdc} USDC</p>
                  <p className="truncate text-sm text-muted-foreground">to {p.payee}</p>
                </div>
                {!replay ? (
                  <div className="flex shrink-0 gap-1.5">
                    <Button size="sm" className="rounded-full" onClick={() => approve(p.id, 'approved')}>Approve</Button>
                    <Button size="sm" variant="ghost" className="rounded-full" onClick={() => approve(p.id, 'rejected')}>Reject</Button>
                  </div>
                ) : null}
              </div>
            ))}
            <div>
              <p className="pb-1.5 text-sm text-muted-foreground">May be paid</p>
              <div className="flex flex-wrap gap-1.5">
                {people.map((p) => <span key={p.id} className="rounded-full border bg-background px-2.5 py-0.5 text-sm">{p.name}</span>)}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {error ? <p role="alert" className="px-4 text-sm text-(--red) lg:px-6">{error}</p> : null}

      <div className="grid gap-4 px-4 lg:px-6 @4xl/main:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2.5 text-base">
              <span className="flex size-8 items-center justify-center rounded-full bg-(--brand-blue) text-sm font-semibold text-white" aria-hidden>T</span>
              Ask the treasurer
            </CardTitle>
            <CardDescription>{replay ? `${recordedLeft} recorded ${recordedLeft === 1 ? 'request' : 'requests'} left in "${recording!.title}"` : 'It can ask for money to move. It cannot change the limits.'}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <label htmlFor="request" className="sr-only">Request to the treasurer</label>
            <Textarea id="request" value={prompt} readOnly={replay} onChange={(e) => setPrompt(e.target.value)} rows={3} className="rounded-xl bg-background text-lg md:text-lg"
              placeholder="Please pay 1 USDC to the events officer for the room deposit."
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (canSend) send(); } }} />
            {!replay ? (
              <div className="flex flex-wrap gap-1.5" aria-label="Rehearsed requests">
                {REHEARSED.map((r) => <Button key={r.label} size="sm" variant="outline" className="rounded-full bg-background" disabled={running} onClick={() => setPrompt(r.text)}>{r.label}</Button>)}
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <Button size="lg" className="rounded-full px-5" onClick={send} disabled={!canSend}>
                {running ? <Spinner data-icon="inline-start" /> : <PaperPlaneRightIcon weight="fill" data-icon="inline-start" />}
                {running ? 'Working' : 'Send'}
              </Button>
              {replay && !running && events.length > 0 && recordedLeft > 0 ? <Button size="lg" variant="outline" className="rounded-full px-5" onClick={nextRecorded}>Next request</Button> : null}
            </div>
            {view.reply ? (
              <div className="flex gap-3 rounded-xl bg-muted p-4">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-(--brand-blue) text-xs font-semibold text-white" aria-hidden>T</span>
                <div><div className="text-sm font-medium">Treasurer</div><p className="text-lg leading-snug">{view.reply}</p></div>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Payment review</CardTitle>
            <CardDescription>Checked by the rules, in code, before anything is signed</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {view.requests.length === 0 ? (
              <>
                <EmptyChecks cap={status.cap} budget={status.budget} />
                {running ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner className="size-4" />The treasurer is reading the request</p> : null}
              </>
            ) : view.requests.map((r) => (
              <section key={r.requestId} className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-lg font-medium">{r.amountUsdc ? <><span className="font-mono tabular-nums">{r.amountUsdc}</span> USDC to {r.payee}</> : r.payee}</span>
                  <Verdict request={r} />
                </div>
                <Quote request={r} />
                <Checks request={r} />
                <Hold request={r} budgetLine={budgetLine} onApprove={replay ? undefined : approve} />
                <Outcome request={r} offline={replay} simulated={Boolean(recording?.simulated)} />
                <DataReply request={r} />
              </section>
            ))}
          </CardContent>
        </Card>
      </div>

      {!replay ? <ActivityFeed explorer={status.network.explorer} tick={events.length + (running ? 1 : 0) + Math.floor(status.at / 5000)} /> : null}

      {!replay ? (
        <QueuePanel busy={running} testMoney={!real} onReleased={(id, text) => { lastId.current = 0; setEvents([]); setPrompt(text); setRunId(id); setRunning(true); }} />
      ) : null}
    </>
  );
}
