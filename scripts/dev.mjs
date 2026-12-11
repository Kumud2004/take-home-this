import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function resolveEntry(pkgRelPath, workspaceDir) {
  const rootCandidate = path.join(rootDir, 'node_modules', pkgRelPath);
  if (fs.existsSync(rootCandidate)) return rootCandidate;
  return path.join(rootDir, workspaceDir, 'node_modules', pkgRelPath);
}

const tsxCli = resolveEntry(path.join('tsx', 'dist', 'cli.mjs'), 'server');
const viteCli = resolveEntry(path.join('vite', 'bin', 'vite.js'), 'client');

function launch(name, args, cwd) {
  const proc = spawn(process.execPath, args, {
    cwd,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  proc.on('error', (err) => {
    console.error(`[${name}] failed to start:`, err);
  });
  proc.on('exit', (code) => {
    if (code !== null && code !== 0) {
      console.error(`[${name}] exited with code ${code}`);
    }
  });
  return proc;
}

const server = launch('server', [tsxCli, 'watch', 'src/index.ts'], path.join(rootDir, 'server'));
const client = launch('client', [viteCli], path.join(rootDir, 'client'));

function shutdown() {
  server.kill();
  client.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
