// Saves finished runs as a recording that the Recordings page can play with the network unplugged.
//
//   npm run record -- "Rehearsal on Base Sepolia"        the last 5 runs on the current network
//   npm run record -- "Mainnet rehearsal" 3              the last 3 runs
//   npm run record -- "Act one" run_ab12 run_cd34        these runs, in this order
import './env';
import { network } from '../lib/treasury/config';
import { saveRecording } from '../lib/treasury/recordings';
import { recentRuns } from '../lib/treasury/runs';
import { treasuryStatus } from '../lib/treasury/status';

async function main() {
  const [title, ...rest] = process.argv.slice(2);
  if (!title) { console.log('Usage: npm run record -- "<title>" [how many | run ids]'); process.exit(2); }
  const ids = rest.filter((r) => r.startsWith('run_'));
  const count = Number(rest.find((r) => /^\d+$/.test(r)) ?? 5);
  const runs = ids.length ? ids : recentRuns(network().key, 200).filter((r) => r.status !== 'running').slice(0, count).reverse().map((r) => r.id);
  if (!runs.length) { console.log('There are no finished runs on this network to record.'); process.exit(1); }
  const rec = saveRecording(title, title, runs, await treasuryStatus());
  console.log(`Saved recordings/${rec.name}.json with ${rec.runs.length} request(s):`);
  for (const r of rec.runs) console.log(`  ${r.prompt}`);
  console.log(`The recording starts from a balance of ${rec.status.usdc} USDC, which is where the wallet stood before these runs.`);
}

main().then(() => process.exit(0)).catch((err) => { console.error(String(err?.message ?? err)); process.exit(1); });
