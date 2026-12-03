'use client';
// What went out in the last 24 hours, as a running total against the daily limit. Each payment is a
// step up. A refused request is a red mark on the floor: it shows what the treasurer was stopped from
// doing, which the blockchain alone never shows.
import * as React from 'react';

export type SpendPoint = { at: number; amount: number; payee: string };
export type RefusedPoint = { at: number; amount: number; payee: string };

const DAY = 24 * 60 * 60 * 1000;
const PAD = { l: 8, r: 8, t: 22, b: 22 };

function hour(ms: number) {
  return new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

export function SpendChart({ paid, refused, budget, now }: { paid: SpendPoint[]; refused: RefusedPoint[]; budget: number; now: number }) {
  const wrap = React.useRef<HTMLDivElement>(null);
  // The chart takes whatever room its card gives it. The SVG sits on top of the box rather than inside
  // its flow, so the chart never pushes the card taller than the panel beside it.
  const [w, setW] = React.useState(560);
  const [H, setH] = React.useState(168);
  const [hover, setHover] = React.useState<number | null>(null);
  React.useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => { setW(Math.max(240, Math.round(e.contentRect.width))); setH(Math.max(100, Math.round(e.contentRect.height))); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const from = now - DAY;
  const pts = paid.filter((p) => p.at >= from && p.at <= now).sort((a, b) => a.at - b.at);
  const cum: { at: number; total: number; p?: SpendPoint }[] = [{ at: from, total: 0 }];
  let total = 0;
  for (const p of pts) { total += p.amount; cum.push({ at: p.at, total, p }); }
  cum.push({ at: now, total });
  const top = Math.max(total * 1.15, 1);
  const x = (t: number) => PAD.l + ((t - from) / DAY) * (w - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - v / top) * (H - PAD.t - PAD.b);

  let line = `M ${x(cum[0].at)} ${y(0)}`;
  for (let i = 1; i < cum.length; i++) line += ` H ${x(cum[i].at)} V ${y(cum[i].total)}`;
  const area = `${line} V ${y(0)} H ${x(from)} Z`;
  const ticks = [0, 6, 12, 18, 24].map((h) => from + h * 60 * 60 * 1000);
  const shown = hover !== null ? pts[hover] : null;

  return (
    // The hover tooltip only repeats what the chart's label and the Activity page already say.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div ref={wrap} className="relative min-h-28 w-full flex-1" onMouseLeave={() => setHover(null)}>
      <svg width={w} height={H} className="absolute inset-0" role="img" aria-label={`Spent ${total.toFixed(2)} of ${budget.toFixed(2)} USDC in the last 24 hours`}>
        <defs>
          <linearGradient id="tg-spend" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--brand-blue)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--brand-blue)" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <line x1={PAD.l} x2={w - PAD.r} y1={y(0)} y2={y(0)} stroke="var(--border)" />
        <path d={area} fill="url(#tg-spend)" />
        <path d={line} fill="none" stroke="var(--brand-blue)" strokeWidth="2" strokeLinejoin="round" />
        {pts.map((p, i) => (
          <circle key={`p${i}`} cx={x(p.at)} cy={y(cum[i + 1].total)} r={hover === i ? 5 : 3.5} fill="var(--card)" stroke="var(--brand-blue)" strokeWidth="2"
            onMouseEnter={() => setHover(i)} />
        ))}
        {refused.filter((r) => r.at >= from).map((r, i) => (
          <circle key={`r${i}`} cx={x(r.at)} cy={y(0)} r="3.5" fill="var(--red)"><title>{`Refused ${r.amount.toFixed(2)} USDC to ${r.payee} at ${hour(r.at)}`}</title></circle>
        ))}
        {ticks.map((t, i) => (
          <text key={t} x={x(t)} y={H - 4} textAnchor={i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle'} className="fill-muted-foreground text-xs">{i === ticks.length - 1 ? 'Now' : hour(t)}</text>
        ))}
      </svg>
      {shown ? (
        <div className="pointer-events-none absolute rounded-lg border bg-card px-2.5 py-1.5 text-sm shadow-md" style={{ left: Math.min(x(shown.at) + 8, w - 180), top: 4 }}>
          <span className="font-medium tabular-nums">{shown.amount.toFixed(2)}</span> USDC to {shown.payee} <span className="text-muted-foreground">at {hour(shown.at)}</span>
        </div>
      ) : null}
    </div>
  );
}
