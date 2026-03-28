'use strict';

const express = require('express');
const cors = require('cors');
const { spawn } = require('child_process');
const { execSync } = require('child_process');
const { mkdirSync, rmSync, writeFileSync } = require('fs');
const { join } = require('path');
const { randomUUID } = require('crypto');

const app = express();
app.use(cors());
app.use(express.json());

const REPO_URL = 'https://github.com/Courtney250/TRUTH-MD.git';
const BOTS_DIR = '/tmp/truth-md-bots';
const PORT_START = 16000;
const API_PORT = process.env.PORT || 9000;

// In-memory bot store
const bots = new Map();

function getNextPort() {
  const usedPorts = new Set([...bots.values()].map(b => b.port));
  let port = PORT_START;
  while (usedPorts.has(port)) port++;
  return port;
}

function toPublic(entry) {
  return {
    id: entry.id,
    port: entry.port,
    status: entry.status,
    ownerNumber: entry.ownerNumber,
    createdAt: entry.createdAt,
    pid: entry.pid || null,
    error: entry.error || null,
  };
}

// GET /api/bots — list all bots
app.get('/api/bots', (req, res) => {
  res.json({ bots: [...bots.values()].map(toPublic) });
});

// GET /api/bots/:id — get single bot
app.get('/api/bots/:id', (req, res) => {
  const entry = bots.get(req.params.id);
  if (!entry) return res.status(404).json({ error: 'not_found', message: 'Bot not found' });
  res.json(toPublic(entry));
});

// POST /api/bots — deploy new bot
app.post('/api/bots', async (req, res) => {
  const { sessionId, ownerNumber } = req.body || {};

  if (!sessionId || typeof sessionId !== 'string') {
    return res.status(400).json({ error: 'validation_error', message: 'sessionId is required' });
  }

  const id = randomUUID();
  const port = getNextPort();
  const botDir = join(BOTS_DIR, id);

  const entry = {
    id,
    port,
    status: 'starting',
    ownerNumber: ownerNumber || 'unknown',
    createdAt: new Date().toISOString(),
    pid: null,
    error: null,
    process: null,
    dir: botDir,
  };
  bots.set(id, entry);

  // Respond immediately so client isn't waiting
  res.status(201).json(toPublic(entry));

  // Deploy in background
  try {
    mkdirSync(BOTS_DIR, { recursive: true });

    console.log(`[${id.slice(0,8)}] Cloning TRUTH-MD repo...`);
    execSync(`git clone --depth 1 ${REPO_URL} ${botDir}`, { stdio: 'pipe', timeout: 120_000 });

    console.log(`[${id.slice(0,8)}] Installing dependencies...`);
    execSync('npm install --omit=dev --prefer-offline', { cwd: botDir, stdio: 'pipe', timeout: 300_000 });

    const env = {
      ...process.env,
      SESSION_ID: sessionId,
      PORT: String(port),
      ...(ownerNumber ? { OWNER_NUMBER: ownerNumber } : {}),
    };

    // Write .env file
    const envLines = Object.entries(env)
      .filter(([, v]) => v != null)
      .map(([k, v]) => `${k}=${v}`)
      .join('\n');
    writeFileSync(join(botDir, '.env'), envLines);

    console.log(`[${id.slice(0,8)}] Starting bot on port ${port}...`);
    const child = spawn('node', ['index.js'], {
      cwd: botDir,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    entry.process = child;
    entry.pid = child.pid;
    entry.status = 'running';

    child.stdout?.on('data', d => console.log(`[bot:${id.slice(0,8)}]`, d.toString().trim()));
    child.stderr?.on('data', d => console.warn(`[bot:${id.slice(0,8)}] ERR`, d.toString().trim()));

    child.on('exit', (code, signal) => {
      console.log(`[${id.slice(0,8)}] Exited code=${code} signal=${signal}`);
      const b = bots.get(id);
      if (b) { b.status = 'stopped'; b.pid = null; }
    });

    child.on('error', err => {
      console.error(`[${id.slice(0,8)}] Process error:`, err.message);
      const b = bots.get(id);
      if (b) { b.status = 'error'; b.error = err.message; b.pid = null; }
    });

    console.log(`[${id.slice(0,8)}] Bot deployed! PID=${child.pid} PORT=${port}`);
  } catch (err) {
    console.error(`[${id.slice(0,8)}] Deploy failed:`, err.message);
    entry.status = 'error';
    entry.error = err.message;
    try { rmSync(botDir, { recursive: true, force: true }); } catch {}
  }
});

// DELETE /api/bots/:id — stop bot
app.delete('/api/bots/:id', (req, res) => {
  const entry = bots.get(req.params.id);
  if (!entry) return res.status(404).json({ error: 'not_found', message: 'Bot not found' });

  if (entry.process && entry.status === 'running') {
    try { entry.process.kill('SIGTERM'); } catch {}
  }
  try { rmSync(entry.dir, { recursive: true, force: true }); } catch {}
  bots.delete(req.params.id);

  res.json({ message: `Bot ${req.params.id} stopped and removed` });
});

// Health check
app.get('/api/healthz', (req, res) => {
  res.json({ status: 'ok', service: 'truth-md-api', bots: bots.size });
});

app.listen(API_PORT, () => {
  console.log(`TRUTH-MD API running on port ${API_PORT}`);
});
