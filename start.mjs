import { spawn } from 'node:child_process';
import net from 'node:net';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 8000);
const vitePort = Number(process.env.VITE_PORT || 5173);
const viteBin = join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');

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
  const lanLine = lanIps.length
    ? lanIps.map((ip) => `http://${ip}:${vitePort}/territories/`).join(', ')
    : 'нет внешней сети';
  const apiLanLine = lanIps.length
    ? lanIps.map((ip) => `http://${ip}:${port}`).join(', ')
    : `http://localhost:${port}`;

  console.log('');
  console.log('============================================================');
  console.log('  TERRITORIES — СВОДКА ЗАПУСКА');
  console.log('============================================================');
  console.log('  Что работает:');
  console.log('    • Фронтенд: React + Vite + Rust/WASM + ONNX V2 (8ch) + NNUE');
  console.log(
    `    • Бэкенд:   boardgame.io + Socket.IO (${reusedBackend ? 'подключён к уже запущенному' : 'запущен заново'})`,
  );
  console.log('');
  console.log('  Где работает:');
  console.log(`    • Игра (локально):   http://localhost:${vitePort}/territories/`);
  console.log(`    • Игра (в сети):     ${lanLine}`);
  console.log(`    • Онлайн-API:        http://localhost:${port}`);
  console.log(`    • Онлайн-API (сеть): ${apiLanLine}`);
  console.log('');
  console.log('  Как работает:');
  console.log('    • Против ИИ / 2 игрока — локально в браузере (Web Worker + WASM)');
  console.log('    • Сохранение партии    — автоматически в localStorage при каждом ходе');
  console.log('    • Онлайн-комнаты       — через boardgame.io (проксируются через порт фронта)');
  console.log('    • Внешнее демо (ngrok) — один туннель: ngrok http ' + vitePort);
  console.log('    • Остановка            — Ctrl+C завершает оба процесса');
  console.log('============================================================');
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
