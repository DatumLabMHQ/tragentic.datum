'use client';
// Gift cards the treasurer has bought. Codes stay hidden until the presenter asks for one, and this
// page should not be open while the laptop is mirrored to the projector.
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

type CardRow = { requestId: string; savedAt: string; network: string; shop: string; brand: string; amountGbp: number; invoiceId: string; masked: string };

export function CardsClient() {
  const [cards, setCards] = React.useState<CardRow[] | null>(null);
  const [shown, setShown] = React.useState<Record<string, string>>({});

  React.useEffect(() => { fetch('/api/cards', { cache: 'no-store' }).then((r) => r.json()).then((d) => setCards(d.cards ?? [])).catch(() => setCards([])); }, []);

  async function reveal(id: string) {
    if (shown[id]) { setShown(({ [id]: _gone, ...rest }) => rest); return; }
    const r = await fetch('/api/cards', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requestId: id }) });
    const body = await r.json();
    if (r.ok) setShown((s) => ({ ...s, [id]: body.code }));
  }

  return (
    <div className="px-4 lg:px-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Bought cards</CardTitle>
          <CardDescription>A code is cash. Show one only when the projector is not mirroring this screen.</CardDescription>
        </CardHeader>
        <CardContent>
          {cards === null ? <p className="text-sm text-muted-foreground">Loading</p> : cards.length === 0 ? (
            <p className="text-sm text-muted-foreground">No card has been bought yet. The rehearsal purchase will appear here, and its code is the reserve for the day.</p>
          ) : (
            <ul className="grid gap-3 @2xl/main:grid-cols-2 @5xl/main:grid-cols-3">
              {cards.map((c) => (
                <li key={c.requestId} className="flex flex-col gap-4 rounded-2xl border bg-background p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-lg font-semibold">{c.brand}</p>
                      <p className="text-sm text-muted-foreground">{c.shop}</p>
                    </div>
                    <span className="font-mono text-2xl font-medium tabular-nums">£{c.amountGbp}</span>
                  </div>
                  <p className="break-all font-mono text-base tracking-wider">{shown[c.requestId] ?? c.masked}</p>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm text-muted-foreground">{new Date(c.savedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}, {c.network}</span>
                    <Button size="sm" variant="outline" className="rounded-full bg-card px-3" onClick={() => reveal(c.requestId)}>{shown[c.requestId] ? 'Hide code' : 'Show code'}</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
