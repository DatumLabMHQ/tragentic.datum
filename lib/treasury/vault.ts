// Where gift card codes live. A code is cash, so it goes into a private file under data/vault and
// nowhere else: it is never written to the audit log, never returned to the model, never sent to the
// projector unmasked and never printed by a script unless the presenter asks for exactly that.
import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './config';

export type VaultEntry = {
  requestId: string;
  savedAt: string;
  network: string;
  shop: string;
  brand: string;
  amountGbp: number;
  invoiceId: string;
  /** The code, PIN or link exactly as the shop returned it. */
  redemption: unknown;
};

function dir(): string {
  const d = path.join(dataDir(), 'vault');
  fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  return d;
}

export function saveToVault(entry: VaultEntry): void {
  fs.writeFileSync(path.join(dir(), `${entry.requestId}.json`), JSON.stringify(entry, null, 2), { mode: 0o600 });
}

export function readVault(requestId: string): VaultEntry | null {
  if (!/^[\w-]+$/.test(requestId)) return null;
  const file = path.join(dir(), `${requestId}.json`);
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as VaultEntry) : null;
}

export function listVault(): (Omit<VaultEntry, 'redemption'> & { masked: string })[] {
  return fs.readdirSync(dir()).filter((f) => f.endsWith('.json')).map((f) => {
    const { redemption, ...rest } = JSON.parse(fs.readFileSync(path.join(dir(), f), 'utf8')) as VaultEntry;
    return { ...rest, masked: maskRedemption(redemption) };
  }).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

/** The longest code-like string in whatever the shop returned. */
export function mainCode(redemption: unknown): string {
  const found: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === 'string' && v.trim()) found.push(v.trim());
    else if (typeof v === 'number') found.push(String(v));
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(redemption);
  // Dates such as an expiry time are not codes. Bitrefill sends some cards (Costa) as a link plus
  // an expirationTime, and without this the timestamp won as the longest "code".
  const isDate = (s: string) => /^\d{4}-\d\d-\d\d([T ][\d:.]+)?(Z|[+-]\d\d:?\d\d)?$/.test(s);
  const useful = found.filter((s) => !isDate(s));
  const codes = useful.filter((s) => !/^https?:\/\//i.test(s) && !/\s/.test(s));
  return (codes.length ? codes : useful).sort((a, b) => b.length - a.length)[0] ?? '';
}

/** What the projector may show: the shape of the code with almost all of it hidden. */
export function maskRedemption(redemption: unknown): string {
  const code = mainCode(redemption);
  if (!code) return 'delivered (hidden)';
  if (/^https?:\/\//i.test(code)) return 'redemption link (hidden)';
  const keep = code.length >= 10 ? 2 : 1;
  return code.slice(0, keep) + code.slice(keep, -keep).replace(/[A-Za-z0-9]/g, '•') + code.slice(-keep);
}
