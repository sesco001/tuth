import { spawn, ChildProcess } from "child_process";
import { mkdirSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import { execSync } from "child_process";
import { randomUUID } from "crypto";
import { logger } from "./logger";

const REPO_URL = "https://github.com/kkeizza/Keith.git";
const BOTS_DIR = "/tmp/keith-bots";
const PORT_START = 15000;

export interface BotInstance {
  id: string;
  port: number;
  status: "starting" | "running" | "stopped" | "error";
  botName: string;
  ownerNumber: string;
  createdAt: string;
  pid: number | null;
  error: string | null;
}

interface BotProcessEntry extends BotInstance {
  process: ChildProcess | null;
  dir: string;
}

const bots = new Map<string, BotProcessEntry>();

function getNextPort(): number {
  const usedPorts = new Set([...bots.values()].map((b) => b.port));
  let port = PORT_START;
  while (usedPorts.has(port)) {
    port++;
  }
  return port;
}

export function toPublicInstance(entry: BotProcessEntry): BotInstance {
  return {
    id: entry.id,
    port: entry.port,
    status: entry.status,
    botName: entry.botName,
    ownerNumber: entry.ownerNumber,
    createdAt: entry.createdAt,
    pid: entry.pid,
    error: entry.error,
  };
}

export function listBots(): BotInstance[] {
  return [...bots.values()].map(toPublicInstance);
}

export function getBot(id: string): BotInstance | null {
  const entry = bots.get(id);
  if (!entry) return null;
  return toPublicInstance(entry);
}

export interface DeployOptions {
  sessionId: string;
  botName?: string;
  prefix?: string;
  mode?: string;
  ownerNumber: string;
  config?: Record<string, string>;
}

export async function deployBot(opts: DeployOptions): Promise<BotInstance> {
  const id = randomUUID();
  const port = getNextPort();
  const botDir = join(BOTS_DIR, id);
  const botName = opts.botName ?? "KEITH-MD";

  const entry: BotProcessEntry = {
    id,
    port,
    status: "starting",
    botName,
    ownerNumber: opts.ownerNumber,
    createdAt: new Date().toISOString(),
    pid: null,
    error: null,
    process: null,
    dir: botDir,
  };
  bots.set(id, entry);

  try {
    mkdirSync(BOTS_DIR, { recursive: true });

    logger.info({ id, port, botDir }, "Cloning bot repo");
    execSync(`git clone --depth 1 ${REPO_URL} ${botDir}`, {
      stdio: "pipe",
      timeout: 120_000,
    });

    logger.info({ id }, "Installing bot dependencies");
    execSync(`npm install --omit=dev --prefer-offline`, {
      cwd: botDir,
      stdio: "pipe",
      timeout: 300_000,
    });

    const env: Record<string, string> = {
      ...process.env as Record<string, string>,
      SESSION_ID: opts.sessionId,
      BOTNAME: botName,
      PREFIX: opts.prefix ?? ".",
      MODE: opts.mode ?? "public",
      OWNER_NUMBER: opts.ownerNumber,
      PORT: String(port),
      ...(opts.config ?? {}),
    };

    const envContent = Object.entries(env)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `${k}=${v}`)
      .join("\n");
    writeFileSync(join(botDir, ".env"), envContent);

    logger.info({ id, port }, "Starting bot process");
    const child = spawn("node", ["index.js"], {
      cwd: botDir,
      env,
      detached: false,
      stdio: ["ignore", "pipe", "pipe"],
    });

    entry.process = child;
    entry.pid = child.pid ?? null;
    entry.status = "running";

    child.stdout?.on("data", (data: Buffer) => {
      logger.info({ id, port }, `[bot:${id.slice(0, 8)}] ${data.toString().trim()}`);
    });

    child.stderr?.on("data", (data: Buffer) => {
      logger.warn({ id, port }, `[bot:${id.slice(0, 8)}] STDERR: ${data.toString().trim()}`);
    });

    child.on("exit", (code, signal) => {
      logger.info({ id, port, code, signal }, "Bot process exited");
      const b = bots.get(id);
      if (b) {
        b.status = "stopped";
        b.pid = null;
      }
    });

    child.on("error", (err) => {
      logger.error({ id, err }, "Bot process error");
      const b = bots.get(id);
      if (b) {
        b.status = "error";
        b.error = err.message;
        b.pid = null;
      }
    });

    logger.info({ id, port, pid: child.pid }, "Bot deployed successfully");
    return toPublicInstance(entry);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error({ id, err: message }, "Failed to deploy bot");
    entry.status = "error";
    entry.error = message;
    try {
      rmSync(botDir, { recursive: true, force: true });
    } catch {
    }
    throw new Error(`Bot deployment failed: ${message}`);
  }
}

export function stopBot(id: string): boolean {
  const entry = bots.get(id);
  if (!entry) return false;

  if (entry.process && entry.status === "running") {
    try {
      entry.process.kill("SIGTERM");
    } catch {
    }
  }

  try {
    rmSync(entry.dir, { recursive: true, force: true });
  } catch {
  }

  bots.delete(id);
  return true;
}
