// Reopens both local consoles in Chrome, already unlocked, without starting anything. Use it when a
// console shows "Locked" while `npm run demo` is already running. The token goes straight from .env
// into the browser and is never printed.
//
//   npm run unlock
import { spawn } from 'node:child_process';
import './env';

const token = process.env.PRESENTER_TOKEN?.trim();
if (!token) {
  console.error('PRESENTER_TOKEN is not set in .env, so there is nothing to unlock with.');
  process.exit(1);
}
const MAIN = process.env.DEMO_MAIN_PORT ?? '4580';
const TEST = process.env.DEMO_TEST_PORT ?? '4590';
const open = (url: string) => spawn('open', ['-a', 'Google Chrome', url], { stdio: 'ignore' });

open(`http://localhost:${TEST}/unlock/${token}`);
setTimeout(() => {
  open(`http://localhost:${MAIN}/unlock/${token}`);
  console.log('Both consoles are open in Chrome, unlocked.');
}, 1200);
