// One command for the whole demo. It builds the app, starts everything, and opens both consoles in
// the default browser already unlocked, so there is nothing to copy, paste or click first.
//
//   npm run demo          build, start, open
//   npm start             start and open, using the last build
//
// What it starts:
//   port 4580  the main console, which follows .env (real money during the talk)
//   port 4590  the test-money console, always Base Sepolia and the practice shop
//   port 4592  the paid data service for act two
// Ctrl+C stops all three.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import './env';

const root = path.resolve(__dirname, '..');
const bin = (name: string) => path.join(root, 'node_modules', '.bin', name);
const args = process.argv.slice(2);
// The ports are fixed for the day. They can be moved for a test run without touching the real ones.
const MAIN = process.env.DEMO_MAIN_PORT ?? '4580';
const TEST = process.env.DEMO_TEST_PORT ?? '4590';
const DATA = process.env.DEMO_DATA_PORT ?? '4592';

if (!args.includes('--no-build')) {
  console.log('Building the console. This takes about a minute.');
  const built = spawnSync(bin('next'), ['build'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
  if (built.status !== 0) { console.error('The build failed, so nothing was started.'); process.exit(1); }
}

const quiet = { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] as ['ignore', 'ignore', 'inherit'] };
const testEnv = { ...process.env, NETWORK: 'base-sepolia', BITREFILL_MODE: 'practice', MAINNET_ARMED: '', PORT: TEST, X402_PORT: DATA, X402_SERVICE_URL: `http://localhost:${DATA}` };
const children: ChildProcess[] = [
  spawn(bin('next'), ['start', '-p', MAIN, '-H', '0.0.0.0'], { ...quiet, env: { ...process.env, PORT: MAIN } }),
  spawn(bin('next'), ['start', '-p', TEST, '-H', '0.0.0.0'], { ...quiet, env: testEnv }),
  spawn(bin('tsx'), ['scripts/x402-server.ts'], { ...quiet, env: testEnv }),
];

let stopping = false;
const stop = (code = 0) => {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill('SIGTERM');
  setTimeout(() => process.exit(code), 500);
};
for (const c of children) c.on('exit', (code) => { if (!stopping) { console.error('One of the three servers stopped, so the others were stopped too. Is another copy already running?'); stop(code ?? 1); } });
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

async function up(url: string): Promise<boolean> {
  for (let i = 0; i < 120; i++) {
    try { await fetch(url, { signal: AbortSignal.timeout(1500) }); return true; } catch { await new Promise((r) => setTimeout(r, 500)); }
  }
  return false;
}

async function main() {
  const ready = await Promise.all([up(`http://localhost:${MAIN}/ask`), up(`http://localhost:${TEST}/ask`), up(`http://localhost:${DATA}/`)]);
  if (ready.includes(false)) { console.error('The servers did not all come up.'); return stop(1); }

  const network = (process.env.NETWORK ?? 'base-sepolia') === 'base' ? 'Base mainnet, REAL money' : 'Base Sepolia, test money';
  console.log('\nEverything is running.');
  console.log(`  Main console        http://localhost:${MAIN}   (${network})`);
  console.log(`  Test-money console  http://localhost:${TEST}   (Base Sepolia, test money, and act two)`);
  console.log('  Leave this window open. Ctrl+C stops everything.\n');

  const token = process.env.PRESENTER_TOKEN?.trim();
  if (args.includes('--no-open') || !token) return;
  // The unlock address sets the presenter cookie and lands on the console. Opening it here means the
  // code never has to be read off a screen or typed.
  spawn('open', [`http://localhost:${TEST}/unlock/${token}`], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1200));
  spawn('open', [`http://localhost:${MAIN}/unlock/${token}`], { stdio: 'ignore' });
  console.log('Both consoles are open in your browser, unlocked.');
}

main();
