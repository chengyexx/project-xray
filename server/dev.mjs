import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const serverProc = spawn(process.execPath, ['server/index.mjs'], {
  cwd: root,
  stdio: 'inherit',
});

const viteCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const viteProc = spawn(viteCmd, ['vite'], {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

function shutdown() {
  try { serverProc.kill(); } catch {}
  try { viteProc.kill(); } catch {}
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
