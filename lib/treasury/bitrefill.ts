// A thin client for Bitrefill's MCP server. The model never talks to this server: the purchase tool
// calls it from code, so the invoice address goes from Bitrefill's reply to pay() without passing
// through anything the model writes.
//
// Bitrefill's two documentation pages disagree on details (whether the key goes in the address or in
// a header, and whether a cart item names its denomination `package_id` or `package_value`), and the
// server will not describe its tools without a key. So this client asks the server for its tool
// schemas when it connects and builds each call from what the server says it accepts.
import { decode as decodeToon } from '@toon-format/toon';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const SERVER = 'https://api.bitrefill.com/mcp';
type ToolInfo = { name: string; inputSchema?: { properties?: Record<string, unknown>; required?: string[] } };

export class BitrefillClient {
  private client: Client | null = null;
  private tools: ToolInfo[] = [];
  authUsed: 'url' | 'header' | null = null;

  private key(): string {
    const k = process.env.BITREFILL_API_KEY?.trim();
    if (!k) throw new Error('BITREFILL_API_KEY is not set in .env.');
    return k;
  }

  private async open(auth: 'url' | 'header'): Promise<Client> {
    const key = this.key();
    const transport = auth === 'url'
      ? new StreamableHTTPClientTransport(new URL(`${SERVER}/${encodeURIComponent(key)}`))
      : new StreamableHTTPClientTransport(new URL(SERVER), { requestInit: { headers: { Authorization: `Bearer ${key}` } } });
    const client = new Client({ name: 'agent-treasurer', version: '0.1.0' });
    await client.connect(transport);
    return client;
  }

  async connect(): Promise<Client> {
    if (this.client) return this.client;
    const first = process.env.BITREFILL_AUTH === 'header' ? 'header' : 'url';
    const order: ('url' | 'header')[] = first === 'url' ? ['url', 'header'] : ['header', 'url'];
    let lastError: unknown;
    for (const auth of order) {
      try {
        const client = await this.open(auth);
        this.tools = (await client.listTools()).tools as ToolInfo[];
        this.client = client;
        this.authUsed = auth;
        return client;
      } catch (err) {
        lastError = err;
      }
    }
    // The key is part of the address in 'url' mode, so never let a raw error message out.
    throw new Error(`Could not connect to Bitrefill's MCP server with the key in .env (${scrub(String((lastError as Error)?.message ?? lastError), this.key())}).`);
  }

  async toolNames(): Promise<{ name: string; args: string[]; required: string[] }[]> {
    await this.connect();
    return this.tools.map((t) => ({ name: t.name, args: Object.keys(t.inputSchema?.properties ?? {}), required: t.inputSchema?.required ?? [] }));
  }

  private accepts(tool: string, arg: string): boolean {
    return Boolean(this.tools.find((t) => t.name === tool)?.inputSchema?.properties?.[arg]);
  }

  /** The property names the server lists for a cart item, read out of the buy-products schema. */
  private cartItemKeys(): string[] {
    const cart = this.tools.find((t) => t.name === 'buy-products')?.inputSchema?.properties?.cart_items as { items?: { properties?: Record<string, unknown> } } | undefined;
    return Object.keys(cart?.items?.properties ?? {});
  }

  async call(tool: string, args: Record<string, unknown>): Promise<unknown> {
    const client = await this.connect();
    const result = await client.callTool({ name: tool, arguments: args }, undefined, { timeout: 60_000 });
    const text = ((result.content ?? []) as { type: string; text?: string }[]).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n');
    const parsed = parseReply(text);
    if (result.isError) {
      const message = deepFind(parsed, ['error', 'message']) ?? text.slice(0, 300);
      throw new Error(`Bitrefill ${tool}: ${scrub(String(message), this.key())}`);
    }
    return parsed;
  }

  async search(query: string, country = 'GB') {
    await this.connect();
    const args: Record<string, unknown> = { query, country };
    if (this.accepts('search-products', 'intent')) args.intent = 'Find a UK gift card to buy for a student society.';
    if (this.accepts('search-products', 'per_page')) args.per_page = 20;
    return this.call('search-products', args);
  }

  async productDetails(productId: string, currency = 'USDC') {
    await this.connect();
    return this.call('get-product-details', { product_id: productId, currency });
  }

  /** Creates an invoice payable in USDC on Base. This costs nothing until the invoice is paid. */
  async buy(productId: string, amountGbp: number) {
    await this.connect();
    const keys = this.cartItemKeys();
    const denomination = Number.isInteger(amountGbp) ? String(amountGbp) : String(amountGbp);
    const item: Record<string, unknown> = { product_id: productId };
    if (keys.includes('package_value') || !keys.includes('package_id')) item.package_value = denomination;
    if (keys.includes('package_id')) item.package_id = denomination;
    return this.call('buy-products', { cart_items: [item], payment_method: 'usdc_base' });
  }

  async invoice(invoiceId: string, accessToken?: string) {
    await this.connect();
    const args: Record<string, unknown> = { invoice_id: invoiceId };
    if (accessToken && this.accepts('get-invoice-by-id', 'invoice_access_token')) args.invoice_access_token = accessToken;
    return this.call('get-invoice-by-id', args);
  }

  /** The listed price of one denomination, if the product details carry one. */
  packagePrice(details: unknown, amountGbp: number): number | null {
    const packages = deepFind(details, ['packages']);
    if (!Array.isArray(packages)) return null;
    const want = String(amountGbp);
    const hit = packages.find((p) => [p?.package_value, p?.value, p?.package_id, p?.amount].map((v) => String(v ?? '')).some((v) => v === want || v === `${want}.00`));
    if (!hit) return null;
    const price = firstNumber(deepFind(hit, ['price', 'usdc_price', 'usd_price', 'prices', 'amount_usdc']));
    return price === null ? null : Number(price);
  }

  denominations(details: unknown): string[] {
    const packages = deepFind(details, ['packages']);
    if (Array.isArray(packages)) return packages.map((p) => String(p?.package_value ?? p?.value ?? p?.package_id ?? '')).filter(Boolean);
    const range = deepFind(details, ['range']) as { min?: unknown; max?: unknown; step?: unknown } | null;
    return range ? [`range ${range.min} to ${range.max}, step ${range.step}`] : [];
  }

  async close(): Promise<void> {
    await this.client?.close().catch(() => undefined);
    this.client = null;
  }
}

/** Most of Bitrefill's tools answer in TOON, and buy-products answers in JSON. Accept either. */
export function parseReply(text: string): unknown {
  const t = text.trim();
  if (!t) return {};
  try { return JSON.parse(t); } catch { /* not JSON */ }
  try { return decodeToon(t); } catch { /* not TOON */ }
  return { text: t };
}

/** The first value found under any of these keys, searching the whole structure breadth-first. */
export function deepFind(source: unknown, keys: string[]): unknown {
  const queue: unknown[] = [source];
  while (queue.length) {
    const v = queue.shift();
    if (!v || typeof v !== 'object') continue;
    if (!Array.isArray(v)) {
      for (const k of keys) {
        const hit = (v as Record<string, unknown>)[k];
        if (hit !== undefined && hit !== null && hit !== '') return hit;
      }
    }
    queue.push(...Object.values(v as object));
  }
  return null;
}

/** "1.37", 1.37 or { amount: "1.37" } -> "1.37". */
export function firstNumber(v: unknown): string | null {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v === 'string') {
    const m = v.trim().match(/^\$?(\d+(?:\.\d+)?)(?:\s*(?:USDC|USD))?$/i);
    return m ? m[1] : null;
  }
  if (v && typeof v === 'object') {
    for (const inner of Object.values(v as object)) {
      const n = firstNumber(inner);
      if (n !== null) return n;
    }
  }
  return null;
}

function scrub(message: string, key: string): string {
  return message.split(key).join('[key]').split(encodeURIComponent(key)).join('[key]').slice(0, 240);
}
