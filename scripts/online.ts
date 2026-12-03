// Opens the hosted consoles in this laptop's browser, already unlocked, the same way `npm run demo`
// does for the local ones. The token is read from .env and goes straight into the browser, so it is
// never printed. The server must hold the same PRESENTER_TOKEN as this .env.
//
//   npm run online
import { spawn } from 'node:child_process';
import './env';

const token = process.env.PRESENTER_TOKEN?.trim();
const main = (process.env.MAIN_PUBLIC_URL?.trim() || 'https://tragentic.datumlab.xyz').replace(/\/$/, '');
const test = (process.env.TEST_PUBLIC_URL?.trim() || 'https://test.tragentic.datumlab.xyz').replace(/\/$/, '');

if (!token) {
  console.error('PRESENTER_TOKEN is not set in .env, so there is nothing to unlock with.');
  process.exit(1);
}

spawn('open', [`${test}/unlock/${token}`], { stdio: 'ignore' });
setTimeout(() => {
  spawn('open', [`${main}/unlock/${token}`], { stdio: 'ignore' });
  console.log(`Opened ${main} and ${test} in your browser, unlocked.`);
}, 1200);
