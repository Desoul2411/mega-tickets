import { spawn } from 'node:child_process';
import { createServer, connect, type Socket } from 'node:net';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export async function waitFor(
  condition: () => boolean | Promise<boolean>,
  timeoutMs = 15000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const remaining = deadline - Date.now();
      const matched = await Promise.race([
        Promise.resolve().then(condition),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Timed out waiting for test condition')), remaining);
        }),
      ]);
      if (matched) return;
    } finally {
      if (timer) clearTimeout(timer);
    }
    const remaining = deadline - Date.now();
    if (remaining > 0) await delay(Math.min(100, remaining));
  }
  throw new Error('Timed out waiting for test condition');
}

export async function startRedisGate(targetHost: string, targetPort: number) {
  let open = false;
  const sockets = new Set<Socket>();
  const server = createServer((client) => {
    if (!open) {
      client.destroy();
      return;
    }

    const upstream = connect({ host: targetHost, port: targetPort });
    sockets.add(client);
    sockets.add(upstream);
    client.on('error', () => undefined);
    upstream.on('error', () => undefined);
    client.once('close', () => {
      sockets.delete(client);
      upstream.destroy();
    });
    upstream.once('close', () => {
      sockets.delete(upstream);
      client.destroy();
    });
    client.pipe(upstream);
    upstream.pipe(client);
  });
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolveListen();
    });
  });
  server.on('error', () => undefined);
  const address = server.address();
  if (!address || typeof address === 'string') {
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    throw new Error('Redis gate could not bind a loopback port');
  }
  return {
    host: '127.0.0.1',
    port: address.port,
    setOpen(value: boolean): void {
      open = value;
      if (!open) for (const socket of sockets) socket.destroy();
    },
    async close(): Promise<void> {
      open = false;
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolveClose, reject) => {
        server.close((error) => error ? reject(error) : resolveClose());
      });
    },
  };
}

export interface JobsProcessOptions {
  redisHost: string;
  redisPort: number;
  smtpHost: string;
  smtpPort: number;
  cleanupCron?: string;
}

export async function startJobsProcess(options: JobsProcessOptions) {
  const databaseUrl = process.env.DATABASE_URL;
  const signingKey = process.env.JWT_ACCESS_SECRET;
  if (!databaseUrl || !signingKey) throw new Error('Isolated database and signing key are required');

  const reservation = createServer();
  await new Promise<void>((resolveListen, reject) => {
    reservation.once('error', reject);
    reservation.listen(0, '127.0.0.1', () => {
      reservation.removeListener('error', reject);
      resolveListen();
    });
  });
  const address = reservation.address();
  if (!address || typeof address === 'string') {
    await new Promise<void>((resolveClose) => reservation.close(() => resolveClose()));
    throw new Error('Could not reserve a loopback port');
  }
  const port = address.port;
  await new Promise<void>((resolveClose, reject) => {
    reservation.close((error) => error ? reject(error) : resolveClose());
  });

  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    DATABASE_URL: databaseUrl,
    JWT_ACCESS_SECRET: signingKey,
    PORT: String(port),
    AUTH_JOBS_ENABLED: 'true',
    REDIS_HOST: options.redisHost,
    REDIS_PORT: String(options.redisPort),
    SMTP_HOST: options.smtpHost,
    SMTP_PORT: String(options.smtpPort),
    SMTP_FROM: 'welcome@megatickets.test',
  };
  if (options.cleanupCron !== undefined) env.REFRESH_CLEANUP_CRON = options.cleanupCron;

  const child = spawn(process.execPath, [resolve(process.cwd(), '.test-dist/src/main.js')], {
    cwd: process.cwd(),
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const logs: string[] = [];
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => logs.push(chunk));
  child.stderr.on('data', (chunk: string) => logs.push(chunk));
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolveExit, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolveExit({ code, signal }));
  });
  const url = `http://127.0.0.1:${port}`;
  let stopFlight: Promise<void> | undefined;

  const stop = (): Promise<void> => {
    stopFlight ??= (async () => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
      let timer: ReturnType<typeof setTimeout> | undefined;
      const result = await Promise.race([
        exited,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            child.kill('SIGKILL');
            reject(new Error('Auth process did not stop in time'));
          }, 20000);
        }),
      ]).finally(() => { if (timer) clearTimeout(timer); });
      if (result.code !== 0 && result.signal !== 'SIGTERM') {
        throw new Error('Auth process exited unexpectedly');
      }
    })();
    return stopFlight;
  };

  try {
    await waitFor(async () => {
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error('Auth process exited before becoming ready');
      }
      try {
        const response = await fetch(`${url}/health`, { signal: AbortSignal.timeout(1000) });
        return response.ok;
      } catch {
        return false;
      }
    }, 30000);
  } catch (error) {
    try {
      await stop();
    } catch {
      // The original startup failure remains the useful diagnostic.
    }
    throw error;
  }

  return { url, logs, stop };
}
