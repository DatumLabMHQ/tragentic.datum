'use client';
// The bar at the foot of Home: type or speak a request, or pick a rehearsed one. Speech uses the
// browser's own speech recognition (Chrome and Safari have it), which needs the internet; where it is
// missing, the microphone button is simply not shown and typing still works.
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from 'react';
import { ArrowUpIcon, MicrophoneIcon, StopIcon } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';

function useSpeech(onText: (text: string) => void) {
  const [supported, setSupported] = React.useState(false);
  const [listening, setListening] = React.useState(false);
  const rec = React.useRef<any>(null);
  const callback = React.useRef(onText);
  callback.current = onText;

  React.useEffect(() => {
    const SR = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    if (!SR) return;
    const r = new SR();
    r.lang = 'en-GB';
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e: any) => {
      let text = '';
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
      callback.current(text);
    };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    rec.current = r;
    setSupported(true);
    return () => { try { r.abort(); } catch { /* already stopped */ } };
  }, []);

  const toggle = React.useCallback(() => {
    const r = rec.current;
    if (!r) return;
    if (listening) { r.stop(); setListening(false); return; }
    try { r.start(); setListening(true); } catch { setListening(false); }
  }, [listening]);

  return { supported, listening, toggle };
}

export function Composer({ value, onChange, onSend, canSend, running, readOnly, suggestions, onPick, extra, note }: {
  value: string; onChange: (v: string) => void; onSend: () => void; canSend: boolean; running: boolean; readOnly?: boolean;
  suggestions?: { label: string; text: string }[]; onPick?: (text: string) => void; extra?: React.ReactNode; note?: string;
}) {
  const speech = useSpeech(onChange);
  const box = React.useRef<HTMLTextAreaElement>(null);

  // The box grows with the request, up to four lines.
  React.useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [value]);

  return (
    <div className="flex flex-col gap-2.5">
      {suggestions?.length ? (
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0" aria-label="Rehearsed requests">
          {suggestions.map((s) => (
            <Button key={s.label} size="sm" variant="outline" className="shrink-0 rounded-full bg-card" disabled={running} onClick={() => onPick?.(s.text)}>{s.label}</Button>
          ))}
        </div>
      ) : null}
      <div className={`flex items-end gap-2 rounded-3xl border bg-card p-2 pl-5 shadow-lg ${speech.listening ? 'border-(--brand-blue) ring-4 ring-(--brand-blue)/15' : ''}`}>
        <label htmlFor="request" className="sr-only">Request to the treasurer</label>
        <textarea
          id="request" ref={box} rows={1} value={value} readOnly={readOnly}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (canSend) onSend(); } }}
          placeholder={speech.listening ? 'Listening' : 'Ask the treasurer to pay or buy something'}
          className="min-h-11 flex-1 resize-none bg-transparent py-2.5 text-lg leading-snug outline-none placeholder:text-muted-foreground"
        />
        {extra}
        {speech.supported && !readOnly ? (
          <Button type="button" size="icon-lg" variant={speech.listening ? 'default' : 'ghost'} className={`size-11 rounded-full ${speech.listening ? 'bg-(--brand-blue) text-white hover:bg-(--brand-blue)/90' : ''}`}
            onClick={speech.toggle} disabled={running} aria-pressed={speech.listening} aria-label={speech.listening ? 'Stop listening' : 'Speak a request'}>
            {speech.listening ? <StopIcon weight="fill" /> : <MicrophoneIcon weight="fill" />}
          </Button>
        ) : null}
        <Button type="button" size="icon-lg" className="size-11 rounded-full" onClick={onSend} disabled={!canSend} aria-label={running ? 'Working' : 'Send'}>
          {running ? <Spinner /> : <ArrowUpIcon weight="bold" />}
        </Button>
      </div>
      {note ? <p className="px-2 text-sm text-muted-foreground">{note}</p> : null}
    </div>
  );
}
