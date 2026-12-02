import { spawn } from 'node:child_process';
import net from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 8000);
const viteBin = join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');

function isPortInUse(targetPort) {
  return new Promise((resolve) => {
    const tester = net
      .createServer()
      .once('error', (err) => resolve(err.code === 'EADDRINUSE'))
      .once('listening', () => tester.close(() => resolve(false)))
      .listen(targetPort);
  });
}

const portBusy = await isPortInUse(port);
let serverProc = null;

if (portBusy) {
  console.log(`Online server already running on port ${port}`);
} else {
  serverProc = spawn(process.execPath, [join(rootDir, 'server', 'index.js')], {
    cwd: join(rootDir, 'server'),
    stdio: 'inherit',
    env: process.env,
  });
}

const viteProc = spawn(process.execPath, [viteBin], {
  cwd: rootDir,
  stdio: 'inherit',
  env: process.env,
});

function shutdown(code = 0) {
  if (serverProc && !serverProc.killed) serverProc.kill('SIGTERM');
  if (!viteProc.killed) viteProc.kill('SIGTERM');
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

if (serverProc) {
  serverProc.on('exit', (code) => {
    if (code && code !== 0) shutdown(code);
  });
}

viteProc.on('exit', (code) => {
  shutdown(code ?? 0);
});
