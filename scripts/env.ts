// Loads .env for scripts and gives them one safe way to add a line to it.
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

export const ROOT = path.resolve(__dirname, '..');
export const ENV_FILE = path.join(ROOT, '.env');

process.env.TREASURER_ROOT ??= ROOT;
dotenv.config({ path: ENV_FILE, quiet: true });

/** Sets a value in .env only if that name has no value yet. Returns true when it wrote one. */
export function setIfEmpty(name: string, value: string): boolean {
  const text = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf8') : '';
  const line = new RegExp(`^${name}=(.*)$`, 'm');
  const found = text.match(line);
  if (found && found[1].trim() !== '') return false;
  const next = found ? text.replace(line, `${name}=${value}`) : `${text}${text.endsWith('\n') || text === '' ? '' : '\n'}${name}=${value}\n`;
  fs.writeFileSync(ENV_FILE, next, { mode: 0o600 });
  fs.chmodSync(ENV_FILE, 0o600);
  process.env[name] = value;
  return true;
}

export function ensureEnvFile(): void {
  if (!fs.existsSync(ENV_FILE)) {
    fs.copyFileSync(path.join(ROOT, '.env.example'), ENV_FILE);
    fs.chmodSync(ENV_FILE, 0o600);
  }
}
