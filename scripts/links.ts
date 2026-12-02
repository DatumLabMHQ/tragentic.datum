// Prints the links for the day. Run it yourself in a terminal: the unlock and approval links are
// secrets, so keep them off the projector and out of chat.
//
// There are two consoles on the day. The main one (port 4580) follows .env, which is real money
// during the talk. The second (port 4590, `npm run demo:test`) is always test money, and it is the
// one the room's request form talks to.
import os from 'node:os';
import './env';

const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address ?? 'localhost';
const pub = process.env.PUBLIC_URL?.trim().replace(/\/$/, '');
const presenter = process.env.PRESENTER_TOKEN ?? '(no PRESENTER_TOKEN in .env)';
const approver = process.env.APPROVER_TOKEN ?? '(no APPROVER_TOKEN in .env)';

console.log('On this laptop');
console.log(`  Unlock (open once):        http://localhost:4580/unlock/${presenter}`);
console.log('  Main console:              http://localhost:4580');
console.log('  Test-money console:        http://localhost:4590   (after `npm run demo:test`)');
console.log('\nFor the nominated phone, on the same network as this laptop');
console.log(`  Approval page:             http://${lan}:4580/approve/${approver}`);
console.log('\nFor the room');
console.log(`  Request form:              ${pub ?? `http://${lan}:4590`}/ask`);
console.log(`  Audit CSV for the notebook: ${pub ?? `http://${lan}:4590`}/api/public/audit.csv`);
if (!pub) console.log('\nPUBLIC_URL is not set, so the room can only reach the form on the same network as the laptop.');
