// Starts the two things the test-money half of the talk needs, and stops both together:
//   - the test-money console on port 4590 (always Base Sepolia and the practice shop)
//   - the paid data service for act two on port 4592
// Run `npm run demo` first, in another terminal, because this uses the build it makes.
//
//   npm run demo:test
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const bin = (name: string) => path.join(root, 'node_modules', '.bin', name);
const env = { ...process.env, NETWORK: 'base-sepolia', BITREFILL_MODE: 'practice', PORT: '4590', MAINNET_ARMED: '' };

const children: ChildProcess[] = [
  spawn(bin('tsx'), ['scripts/x402-server.ts'], { cwd: root, env, stdio: 'inherit' }),
  spawn(bin('next'), ['start', '-p', '4590', '-H', '0.0.0.0'], { cwd: root, env, stdio: 'inherit' }),
];

let stopping = false;
const stop = (code = 0) => {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill('SIGTERM');
  setTimeout(() => process.exit(code), 500);
};
for (const c of children) c.on('exit', (code) => stop(code ?? 0));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
