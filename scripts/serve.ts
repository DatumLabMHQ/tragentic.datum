// The start command on the server (the Dockerfile runs it). It starts the same three things as
// `npm run demo`, on ports only the container can reach, and puts one front door in front of them on
// the port the host gives us:
//
//   tragentic.datumlab.xyz, www.tragentic.datumlab.xyz   the main console (follows the variables)
//   test.tragentic.datumlab.xyz                          the test-money console, always Base Sepolia
//
// The paid data service for act two stays inside the container, where the test console reaches it.
// Both consoles share one data folder, which must be the host's persistent volume
// (TREASURER_DATA_DIR), so the ledger, the audit log and the stop button survive a restart.
import { spawn, type ChildProcess } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import './env';

const root = path.resolve(__dirname, '..');
const bin = (name: string) => path.join(root, 'node_modules', '.bin', name);
const PORT = Number(process.env.PORT ?? 8080);
// Inside the container these never clash. They can be moved to try the server on the laptop while
// the real consoles are running.
const MAIN = Number(process.env.SERVE_MAIN_PORT ?? 4580);
const TEST = Number(process.env.SERVE_TEST_PORT ?? 4590);
const DATA = Number(process.env.SERVE_DATA_PORT ?? 4592);

if (!process.env.TREASURER_DATA_DIR) {
  console.error('TREASURER_DATA_DIR is not set. Point it at the persistent volume (for example /data), or every restart starts a new ledger.');
  process.exit(1);
}
if (!process.env.PRESENTER_TOKEN?.trim() || !process.env.APPROVER_TOKEN?.trim()) {
  console.error('PRESENTER_TOKEN and APPROVER_TOKEN must both be set, or the consoles cannot be unlocked.');
  process.exit(1);
}

const out = { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] as ['ignore', 'inherit', 'inherit'] };
const mainEnv = { ...process.env, PORT: String(MAIN), PUBLIC_URL: process.env.MAIN_PUBLIC_URL ?? '' };
const testEnv = {
  ...process.env,
  NETWORK: 'base-sepolia', BITREFILL_MODE: 'practice', MAINNET_ARMED: '',
  PORT: String(TEST), X402_PORT: String(DATA), X402_SERVICE_URL: `http://localhost:${DATA}`,
  PUBLIC_URL: process.env.TEST_PUBLIC_URL ?? '',
};
const children: ChildProcess[] = [
  spawn(bin('next'), ['start', '-p', String(MAIN), '-H', '127.0.0.1'], { ...out, env: mainEnv }),
  spawn(bin('next'), ['start', '-p', String(TEST), '-H', '127.0.0.1'], { ...out, env: testEnv }),
  spawn(bin('tsx'), ['scripts/x402-server.ts'], { ...out, env: testEnv }),
];

let stopping = false;
const stop = (code = 0) => {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill('SIGTERM');
  setTimeout(() => process.exit(code), 500);
};
// If one part dies, stop the lot so the host restarts the container cleanly.
for (const c of children) c.on('exit', (code) => { if (!stopping) { console.error('One of the three servers stopped, so the container is stopping.'); stop(code ?? 1); } });
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

/** test.<anything> goes to the test-money console, every other name to the main console. */
function target(host: string | undefined): number {
  return (host ?? '').toLowerCase().startsWith('test.') ? TEST : MAIN;
}

const front = http.createServer((req, res) => {
  const port = target(req.headers.host);
  const upstream = http.request(
    { host: '127.0.0.1', port, method: req.method, path: req.url, headers: req.headers },
    (up) => {
      res.writeHead(up.statusCode ?? 502, up.headers);
      up.pipe(res);
    },
  );
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('The console is still starting. Try again in a few seconds.');
  });
  req.pipe(upstream);
});
// The treasurer's panel streams for as long as a purchase takes, so no idle timeout on the front door.
front.requestTimeout = 0;
front.headersTimeout = 60_000;
front.keepAliveTimeout = 65_000;
front.listen(PORT, '0.0.0.0', () => {
  console.log(`Front door on port ${PORT}: main console behind it on ${MAIN}, test-money console on ${TEST} (test.* names).`);
});
