const { execSync, spawn } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');
require('./backend/node_modules/dotenv').config({
  path: path.resolve(__dirname, 'backend/.env'),
  quiet: true
});

function checkPortAvailable(port) {
  return new Promise((resolve) => {
    const tester = net
      .createServer()
      .once('error', (err) => {
        resolve(err.code !== 'EADDRINUSE');
      })
      .once('listening', () => {
        tester.close(() => resolve(true));
      })
      .listen(port);
  });
}

function launch(label, subDir, npmArgs) {
  const cwd = path.resolve(__dirname, subDir);
  const child = spawn(`npm ${npmArgs.join(' ')}`, {
    cwd,
    stdio: 'inherit',
    shell: true
  });

  child.on('error', (err) => {
    console.error(`[${label}] Failed to start:`, err.message);
  });

  child.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`[${label}] Exited with code ${code}`);
    }
  });

  return child;
}

function killTree(child) {
  if (!child || !child.pid) return;
  try {
    if (process.platform === 'win32') {
      execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    // Ignore already exited processes
  }
}

(async () => {
  const backendPort = Number(process.env.PORT) || 5000;
  const free = await checkPortAvailable(backendPort);
  if (!free) {
    console.error(
      `\n[ERROR] Port ${backendPort} is already in use by an older backend process!\n` +
        `Please close any existing terminal running the dashboard (or run: taskkill /F /IM node.exe)\n` +
        `and start "npm run dev" again so the live app connects to the updated backend.\n`
    );
    process.exit(1);
  }

  console.log('Starting Spheronix Hackathon Dashboard (Backend :5000 [watch] + Frontend :3000)...');
  const backend = launch('Backend', 'backend', ['run', 'dev']);
  const frontend = launch('Frontend', 'frontend', ['run', 'dev']);

  function shutdown() {
    killTree(backend);
    killTree(frontend);
    process.exit(0);
  }

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
})();
