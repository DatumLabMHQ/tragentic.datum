// The allow-list: the only people the treasurer may pay. It is a file on disk (config/payees.json),
// read fresh on every payment, and nothing the model says can add to it.
import fs from 'node:fs';
import path from 'node:path';
import { getAddress, isAddress } from 'viem';
import { projectRoot, type NetworkKey } from './config';

export type PayeeEntry = {
  id: string;
  name: string;
  role?: string;
  aliases?: string[];
  /** 'invoice' payees have no fixed address: it arrives with each invoice, inside the purchase tool. */
  kind?: 'address' | 'invoice';
  addresses?: Partial<Record<NetworkKey, string>>;
};

export type ResolvedPayee = { id: string; name: string; address: `0x${string}` };

export function payeesFile(): string {
  return process.env.TREASURER_PAYEES ?? path.join(projectRoot(), 'config', 'payees.json');
}

export function loadPayees(): PayeeEntry[] {
  const raw = JSON.parse(fs.readFileSync(payeesFile(), 'utf8')) as { payees: PayeeEntry[] };
  return raw.payees;
}

const norm = (s: string) => s.toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Finds a payee by name, alias or id, or by an address that is already on the list.
 * An address that is not on the list resolves to nothing, however it is asked for.
 */
export function resolvePayee(input: string, net: NetworkKey, payees = loadPayees()): ResolvedPayee | null {
  const wanted = input.trim();
  const byAddress = isAddress(wanted, { strict: false });
  for (const p of payees) {
    if (p.kind === 'invoice') continue;
    const addr = p.addresses?.[net];
    if (!addr || !isAddress(addr, { strict: false })) continue;
    const names = [p.id, p.name, ...(p.aliases ?? [])].map(norm);
    const hit = byAddress ? addr.toLowerCase() === wanted.toLowerCase() : names.includes(norm(wanted));
    if (hit) return { id: p.id, name: p.name, address: getAddress(addr) };
  }
  return null;
}

export function invoicePayee(id: string, payees = loadPayees()): PayeeEntry | null {
  return payees.find((p) => p.kind === 'invoice' && p.id === id) ?? null;
}

/** What the console and the agent may see: names and roles, and whether each can be paid here. */
export function payeeDirectory(net: NetworkKey): { id: string; name: string; role: string; payable: boolean; address: string | null }[] {
  return loadPayees().map((p) => ({
    id: p.id,
    name: p.name,
    role: p.role ?? '',
    payable: p.kind === 'invoice' ? true : Boolean(p.addresses?.[net]),
    address: p.kind === 'invoice' ? null : p.addresses?.[net] || null,
  }));
}
