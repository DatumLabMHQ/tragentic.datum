// Creates the wallets the demo needs and writes their keys straight into .env.
// It prints addresses only. A key is never shown, and an existing key is never replaced.
//
//   npm run wallet:new               the Base Sepolia treasurer, three test payees, and the page tokens
//   npm run wallet:new -- --mainnet  the Base mainnet treasurer (a fresh wallet for the demo float)
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { ensureEnvFile, ROOT, setIfEmpty } from './env';

const mainnet = process.argv.includes('--mainnet');
ensureEnvFile();

function keyFor(name: string): { address: string; created: boolean } {
  const created = setIfEmpty(name, generatePrivateKey());
  const key = process.env[name]!.trim();
  return { address: privateKeyToAccount((key.startsWith('0x') ? key : `0x${key}`) as `0x${string}`).address, created };
}

if (mainnet) {
  const t = keyFor('TREASURER_KEY_MAINNET');
  console.log(`Base mainnet treasurer: ${t.address} ${t.created ? '(new)' : '(already set, left alone)'}`);
  console.log('Fund this address yourself with about 34 USDC and about 1 dollar of ETH, both on Base.');
  console.log('Then add your own receiving address for each payee under "base" in config/payees.json.');
} else {
  const t = keyFor('TREASURER_KEY_SEPOLIA');
  console.log(`Base Sepolia treasurer: ${t.address} ${t.created ? '(new)' : '(already set, left alone)'}`);

  const file = path.join(ROOT, 'config', 'payees.json');
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8')) as { payees: { id: string; kind?: string; addresses?: Record<string, string> }[] };
  const names: Record<string, string> = { 'events-officer': 'SEPOLIA_PAYEE_KEY_EVENTS', 'welfare-officer': 'SEPOLIA_PAYEE_KEY_WELFARE', 'print-shop': 'SEPOLIA_PAYEE_KEY_PRINT', 'data-service': 'SEPOLIA_PAYEE_KEY_DATA' };
  for (const p of cfg.payees) {
    if (p.kind === 'invoice' || !names[p.id]) continue;
    p.addresses ??= {};
    if (!p.addresses['base-sepolia']) {
      p.addresses['base-sepolia'] = keyFor(names[p.id]).address;
      console.log(`  test payee ${p.id}: ${p.addresses['base-sepolia']}`);
    }
  }
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n');

  const shop = keyFor('SEPOLIA_PRACTICE_SHOP_KEY');
  console.log(`  practice shop: ${shop.address}`);
  if (setIfEmpty('PRESENTER_TOKEN', randomBytes(18).toString('base64url'))) console.log('Presenter token written to .env.');
  if (setIfEmpty('APPROVER_TOKEN', randomBytes(9).toString('base64url'))) console.log('Approver token written to .env.');
  console.log('\nFund the treasurer address with test USDC at https://faucet.circle.com (Base Sepolia) and a little Base Sepolia ETH for fees.');
}
