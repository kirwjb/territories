import { spawn } from 'node:child_process';
import net from 'node:net';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 8000);
const vitePort = Number(process.env.VITE_PORT || 5173);
const viteBin = join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');

const c = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  blue: '\x1b[34m',
  yellow: '\x1b[33m',
};

function getLanIps() {
  const ips = [];
  const nets = os.networkInterfaces();
  for (const group of Object.values(nets)) {
    for (const addr of group || []) {
      if (addr.family === 'IPv4' && !addr.internal) {
        ips.push(addr.address);
      }
    }
  }
  return ips;
}

function isPortInUse(targetPort) {
  return new Promise((resolve) => {
    const tester = net
      .createServer()
      .once('error', (err) => resolve(err.code === 'EADDRINUSE'))
      .once('listening', () => tester.close(() => resolve(false)))
      .listen(targetPort);
  });
}

function printBanner(reusedBackend) {
  const lanIps = getLanIps();
  const primaryLan = lanIps[0] ? `http://${lanIps[0]}:${vitePort}/territories/` : '—';
  const backendStatus = reusedBackend
    ? `${c.yellow}подключён к уже запущенному${c.reset}`
    : `${c.green}запущен${c.reset}`;

  console.log('');
  console.log(`${c.dim}╭───────────────────────────────────────────────────────────╮${c.reset}`);
  console.log(
    `${c.dim}│${c.reset}  ${c.bold}${c.cyan}TERRITORIES${c.reset} ${c.dim}•${c.reset} ${c.green}Среда запущена${c.reset}                               ${c.dim}│${c.reset}`,
  );
  console.log(`${c.dim}├───────────────────────────────────────────────────────────┤${c.reset}`);
  console.log(
    `${c.dim}│${c.reset}  ${c.bold}Сервисы${c.reset}                                                   ${c.dim}│${c.reset}`,
  );
  console.log(
    `${c.dim}│${c.reset}  ${c.green}●${c.reset} Фронтенд  ${c.dim}React + Vite + Rust/WASM + ONNX V2 + NNUE${c.reset}   ${c.dim}│${c.reset}`,
  );
  console.log(
    `${c.dim}│${c.reset}  ${c.green}●${c.reset} Бэкенд    ${c.dim}boardgame.io + Socket.IO${c.reset} (${backendStatus})          ${c.dim}│${c.reset}`,
  );
  console.log(`${c.dim}│${c.reset}                                                           ${c.dim}│${c.reset}`);
  console.log(
    `${c.dim}│${c.reset}  ${c.bold}Адреса${c.reset}                                                    ${c.dim}│${c.reset}`,
  );
  console.log(
    `${c.dim}│${c.reset}  ${c.cyan}➜${c.reset} Локально  ${c.cyan}http://localhost:${vitePort}/territories/${c.reset}              ${c.dim}│${c.reset}`,
  );
  console.log(
    `${c.dim}│${c.reset}  ${c.cyan}➜${c.reset} В сети    ${c.cyan}${primaryLan}${c.reset}`,
  );
  console.log(
    `${c.dim}│${c.reset}  ${c.cyan}➜${c.reset} API       ${c.dim}http://localhost:${port} (проксируется через :${vitePort})${c.reset}`,
  );
  console.log(`${c.dim}│${c.reset}                                                           ${c.dim}│${c.reset}`);
  console.log(
    `${c.dim}│${c.reset}  ${c.bold}Как работает${c.reset}                                              ${c.dim}│${c.reset}`,
  );
  console.log(
    `${c.dim}│${c.reset}  • ИИ и 1 на 1 — в браузере (Web Worker + WASM)           ${c.dim}│${c.reset}`,
  );
  console.log(
    `${c.dim}│${c.reset}  • Сохранка    — автосохранение в localStorage            ${c.dim}│${c.reset}`,
  );
  console.log(
    `${c.dim}│${c.reset}  • Онлайн      — через :${vitePort} (лобби обновляется каждые 2с)  ${c.dim}│${c.reset}`,
  );
  console.log(
    `${c.dim}│${c.reset}  • Ngrok       — ${c.bold}ngrok http http://127.0.0.1:${vitePort}${c.reset}        ${c.dim}│${c.reset}`,
  );
  console.log(
    `${c.dim}│${c.reset}  • Выход       — ${c.dim}Ctrl+C останавливает оба сервиса${c.reset}          ${c.dim}│${c.reset}`,
  );
  console.log(`${c.dim}╰───────────────────────────────────────────────────────────╯${c.reset}`);
  console.log('');
}

const portBusy = await isPortInUse(port);
let serverProc = null;

if (!portBusy) {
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

const bannerTimer = setTimeout(() => printBanner(portBusy), 1200);

function shutdown(code = 0) {
  clearTimeout(bannerTimer);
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
