// Checks the Bitrefill side as far as it can go without buying anything.
//
//   npm run bitrefill:check                 connect, list the tools, find the UK Greggs, Costa and Amazon cards
//   npm run bitrefill:check -- --save       also write the confirmed product ids into config/shop.json
//   npm run bitrefill:check -- --invoice greggs 1
//                                           also create an UNPAID invoice for a £1 Greggs card and show its
//                                           amount, then leave it to expire. Nothing is paid.
import fs from 'node:fs';
import path from 'node:path';
import './env';
import { ROOT } from './env';
import { BitrefillClient, deepFind } from '../lib/treasury/bitrefill';
import { readInvoiceAmount, shopCatalogue } from '../lib/treasury/shop';
import { formatUsdc, parseUsdc } from '../lib/treasury/rules';

const save = process.argv.includes('--save');
const invoiceAt = process.argv.indexOf('--invoice');

function products(result: unknown): { id: string; name: string; country: string }[] {
  const out: { id: string; name: string; country: string }[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      const id = o.product_id ?? o.slug ?? o.id;
      if (typeof id === 'string' && typeof o.name === 'string') out.push({ id, name: o.name, country: String(o.country ?? o.country_code ?? '') });
      Object.values(o).forEach(walk);
    }
  };
  walk(result);
  return out;
}

async function main() {
  if (!process.env.BITREFILL_API_KEY?.trim()) {
    console.log('BITREFILL_API_KEY is not set in .env. Create a Bitrefill account, verify the email, make an API key, and paste it there.');
    process.exit(2);
  }
  const client = new BitrefillClient();
  const tools = await client.toolNames();
  console.log(`Connected to Bitrefill's MCP server (key sent in the ${client.authUsed === 'url' ? 'address' : 'Authorization header'}).`);
  if (client.authUsed !== (process.env.BITREFILL_AUTH === 'header' ? 'header' : 'url')) console.log(`  Set BITREFILL_AUTH=${client.authUsed} in .env so the first attempt is the one that works.`);
  console.log('Tools:');
  for (const t of tools) console.log(`  ${t.name}(${t.args.join(', ')})${t.required.length ? `  required: ${t.required.join(', ')}` : ''}`);

  const file = path.join(ROOT, 'config', 'shop.json');
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  const { country, brands } = shopCatalogue();
  console.log(`\nCatalogue search, country ${country}:`);
  for (const b of brands) {
    const found = products(await client.search(b.query, country));
    const uk = found.filter((p) => b.match.some((m) => p.name.toLowerCase().includes(m) || p.id.toLowerCase().includes(m)));
    const best = uk.find((p) => p.id === b.productId) ?? uk.find((p) => /uk|united|gb/i.test(p.id + p.country)) ?? uk[0];
    if (!best) { console.log(`  ${b.name}: NOT FOUND (${found.length} results, none matching)`); continue; }
    let detail = '';
    try {
      const d = await client.productDetails(best.id, 'USDC');
      const methods = JSON.stringify(deepFind(d, ['payment_methods', 'paymentMethods', 'accepted_payment_methods']) ?? '');
      detail = `denominations: ${client.denominations(d).slice(0, 12).join(', ') || 'not listed'}; usdc_base ${methods.includes('usdc_base') ? 'accepted' : methods ? 'NOT in the listed methods' : 'not stated'}`;
      const p1 = client.packagePrice(d, 1), p5 = client.packagePrice(d, 5);
      if (p1 !== null || p5 !== null) detail += `; listed price £1 = ${p1 ?? 'n/a'}, £5 = ${p5 ?? 'n/a'}`;
    } catch (err) { detail = `details failed: ${String((err as Error).message).slice(0, 120)}`; }
    console.log(`  ${b.name}: ${best.id} "${best.name}"${best.id === b.productId ? '' : `  (config has ${b.productId})`}\n      ${detail}`);
    if (save) cfg.brands[b.key].productId = best.id;
  }
  const mcd = products(await client.search("McDonald's", country)).filter((p) => /mcdonald/i.test(p.name));
  console.log(`  McDonald's: ${mcd.length ? mcd.map((p) => p.id).join(', ') : 'no card in the UK catalogue, as the research expected'}`);
  if (save) { cfg.note = `Product ids confirmed against Bitrefill's catalogue on ${new Date().toISOString().slice(0, 10)}.`; fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n'); console.log('\nSaved the confirmed product ids to config/shop.json.'); }

  if (invoiceAt > -1) {
    const brand = shopCatalogue().brands.find((b) => b.key === process.argv[invoiceAt + 1]);
    const gbp = Number(process.argv[invoiceAt + 2]);
    if (!brand || !gbp) throw new Error('Use --invoice <greggs|costa|amazon> <pounds>.');
    console.log(`\nCreating an UNPAID invoice for a £${gbp} ${brand.name} card (it expires by itself, and nothing is paid):`);
    const raw = await client.buy(brand.productId, gbp);
    const response = (raw && typeof raw === 'object' && 'response' in raw ? (raw as { response: unknown }).response : raw) as Record<string, unknown>;
    const info = deepFind(response, ['payment_info', 'paymentInfo']);
    const rate = Number(process.env.GBP_USD_ESTIMATE ?? '1.35');
    const amount = readInvoiceAmount(info, parseUsdc((gbp * rate).toFixed(2))!) ?? readInvoiceAmount(response, parseUsdc((gbp * rate).toFixed(2))!);
    console.log(`  invoice id: ${deepFind(response, ['invoice_id', 'id'])}`);
    console.log(`  fields in the reply: ${Object.keys(response).join(', ')}`);
    console.log(`  fields in payment_info: ${info && typeof info === 'object' ? Object.keys(info).join(', ') : 'none'}`);
    console.log(`  pays to a Base address: ${/^0x[0-9a-fA-F]{40}$/.test(String(deepFind(info, ['address']) ?? '')) ? 'yes' : 'NO'}`);
    console.log(`  amount read: ${amount === null ? 'COULD NOT BE READ. Tell Claude the field names above.' : formatUsdc(amount) + ' USDC'}`);
    console.log(`  x402 payment address offered: ${deepFind(response, ['x402_payment_url']) ? 'yes' : 'no'}`);
    console.log(`  expires in: ${deepFind(response, ['expiration_minutes']) ?? 'not stated'} minutes`);
  }
  await client.close();
}

main().then(() => process.exit(0)).catch((err) => { console.error(String(err?.message ?? err)); process.exit(1); });
