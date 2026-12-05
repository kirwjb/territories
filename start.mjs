import { execSync, spawn } from 'node:child_process';
import net from 'node:net';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 8000);
const vitePort = Number(process.env.VITE_PORT || 5173);
const viteBin = join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');

function hasLocalFlag() {
  if (process.argv.includes('--local') || process.env.npm_config_local === 'true') {
    return true;
  }
  try {
    let pid = process.ppid;
    for (let i = 0; i < 3 && pid > 1; i++) {
      const out = execSync(`ps -o ppid=,args= -p ${pid}`, { encoding: 'utf8' }).trim();
      if (/\s--local(\s|$)/.test(out)) return true;
      const nextPid = Number(out.split(/\s+/)[0]);
      if (!nextPid || nextPid === pid) break;
      pid = nextPid;
    }
  } catch {
  }
  return false;
}

const isLocalSinglePort = hasLocalFlag();

const c = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
};

function stripAnsi(str) {
  return str.replace(/\x1b\[[0-9;]*m/g, '');
}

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
    ? `${c.yellow}reused${c.reset}`
    : `${c.green}started${c.reset}`;

  const rows = isLocalSinglePort
    ? [
        `${c.bold}${c.cyan}TERRITORIES${c.reset} ${c.dim}•${c.reset} ${c.green}single-port${c.reset}`,
        '---',
        `${c.green}●${c.reset} Web      ${c.cyan}http://localhost:${vitePort}/territories/${c.reset}`,
        `${c.green}●${c.reset} LAN      ${c.cyan}${primaryLan}${c.reset}`,
        `${c.green}●${c.reset} Backend  ${c.dim}:${port} -> :${vitePort} (${backendStatus}${c.dim})${c.reset}`,
        `${c.dim}➜${c.reset} Ngrok    ${c.bold}ngrok http http://127.0.0.1:${vitePort}${c.reset}`,
      ]
    : [
        `${c.bold}${c.cyan}TERRITORIES${c.reset} ${c.dim}•${c.reset} ${c.green}split-ports${c.reset}`,
        '---',
        `${c.green}●${c.reset} Frontend  ${c.cyan}http://localhost:${vitePort}/territories/${c.reset}`,
        `${c.green}●${c.reset} LAN       ${c.cyan}${primaryLan}${c.reset}`,
        `${c.green}●${c.reset} Backend   ${c.cyan}http://localhost:${port}${c.reset} ${c.dim}(${backendStatus}${c.dim})${c.reset}`,
        `${c.dim}➜${c.reset} Single    ${c.dim}npm start --local${c.reset}`,
      ];

  const width = Math.max(...rows.filter((r) => r !== '---').map((r) => stripAnsi(r).length)) + 4;
  const line = '─'.repeat(width);

  console.log('');
  console.log(`${c.dim}╭${line}╮${c.reset}`);
  for (const row of rows) {
    if (row === '---') {
      console.log(`${c.dim}├${line}┤${c.reset}`);
      continue;
    }
    const pad = ' '.repeat(Math.max(0, width - 2 - stripAnsi(row).length));
    console.log(`${c.dim}│${c.reset}  ${row}${pad}${c.dim}│${c.reset}`);
  }
  console.log(`${c.dim}╰${line}╯${c.reset}`);
  console.log('');
}

const portBusy = await isPortInUse(port);
let serverProc = null;

if (!portBusy) {
  serverProc = spawn(process.execPath, [join(rootDir, 'server', 'index.js')], {
    cwd: join(rootDir, 'server'),
    stdio: ['ignore', 'ignore', 'inherit'],
    env: process.env,
  });
}

const viteEnv = isLocalSinglePort
  ? { ...process.env, LOCAL_SINGLE_PORT: '1', VITE_SINGLE_PORT: '1' }
  : process.env;

const viteProc = spawn(process.execPath, [viteBin], {
  cwd: rootDir,
  stdio: ['inherit', 'pipe', 'inherit'],
  env: viteEnv,
});

let bannerShown = false;
const showOnce = () => {
  if (bannerShown) return;
  bannerShown = true;
  printBanner(portBusy);
};

viteProc.stdout.on('data', (chunk) => {
  if (!bannerShown && chunk.toString().includes('ready in')) {
    showOnce();
  }
});

const fallbackTimer = setTimeout(showOnce, 2500);

function shutdown(code = 0) {
  clearTimeout(fallbackTimer);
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
