const { spawn } = require('child_process');
const path = require('path');

const TARGET_PORT = process.env.TARGET_PORT || '4001';
const GATEWAY_PORT = process.env.PORT || '4000';
const TARGET_SERVICE_URL = process.env.TARGET_SERVICE_URL || `http://127.0.0.1:${TARGET_PORT}`;

const children = [];
let shuttingDown = false;

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;

  for (const child of children) {
    if (!child.killed) {
      child.kill('SIGTERM');
    }
  }

  setTimeout(() => {
    for (const child of children) {
      if (!child.killed) {
        child.kill('SIGKILL');
      }
    }
    process.exit(exitCode);
  }, 1500).unref();
}

function startService(name, scriptRelativePath, envOverrides = {}) {
  const scriptPath = path.join(__dirname, scriptRelativePath);
  const child = spawn(process.execPath, [scriptPath], {
    cwd: path.dirname(scriptPath),
    env: { ...process.env, ...envOverrides },
    stdio: 'inherit'
  });

  children.push(child);

  child.on('error', (err) => {
    console.error(`[RUNNER] Failed to start ${name}:`, err.message);
    shutdown(1);
  });

  child.on('exit', (code, signal) => {
    if (!shuttingDown) {
      console.error(`[RUNNER] ${name} exited unexpectedly (code=${code}, signal=${signal}). Stopping all services.`);
      shutdown(code && code !== 0 ? code : 1);
    }
  });

  return child;
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

console.log(`[RUNNER] Starting target-service on internal port ${TARGET_PORT}...`);
startService('target-service', 'target-service/server.js', {
  PORT: TARGET_PORT
});

console.log(`[RUNNER] Starting gateway on port ${GATEWAY_PORT} -> ${TARGET_SERVICE_URL}...`);
startService('gateway', 'gateway/server.js', {
  PORT: GATEWAY_PORT,
  TARGET_SERVICE_URL
});

