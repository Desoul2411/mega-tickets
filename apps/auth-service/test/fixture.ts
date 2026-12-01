import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { inspect } from 'node:util';
import { type INestApplication, type LoggerService, type Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';

export interface TestFixture {
  app: INestApplication;
  container: StartedPostgreSqlContainer;
  logs: string[];
  close(): Promise<void>;
}

export async function createFixture(moduleFactory?: (appModule: Type<unknown>) => Type<unknown>): Promise<TestFixture> {
  const oldDatabaseUrl = process.env.DATABASE_URL;
  const oldSecret = process.env.JWT_ACCESS_SECRET;
  const oldJobsEnabled = process.env.AUTH_JOBS_ENABLED;
  const logs: string[] = [];
  const logger: LoggerService = {
    log: (...args: unknown[]) => logs.push(args.map((arg) => inspect(arg, { depth: null })).join(' ')),
    error: (...args: unknown[]) => logs.push(args.map((arg) => inspect(arg, { depth: null })).join(' ')),
    warn: (...args: unknown[]) => logs.push(args.map((arg) => inspect(arg, { depth: null })).join(' ')),
  };

  const container = await new PostgreSqlContainer('postgres:16').start();
  let app: INestApplication | undefined;
  const restoreEnvironment = (): void => {
    if (oldDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = oldDatabaseUrl;
    if (oldSecret === undefined) delete process.env.JWT_ACCESS_SECRET;
    else process.env.JWT_ACCESS_SECRET = oldSecret;
    if (oldJobsEnabled === undefined) delete process.env.AUTH_JOBS_ENABLED;
    else process.env.AUTH_JOBS_ENABLED = oldJobsEnabled;
  };

  try {
    process.env.DATABASE_URL = container.getConnectionUri();
    process.env.JWT_ACCESS_SECRET = randomBytes(32).toString('base64');
    // This fixture covers HTTP and persistence. Job workers use isolated child processes.
    process.env.AUTH_JOBS_ENABLED = 'false';
    const migration = spawnSync(process.execPath, [
      resolve(process.cwd(), 'node_modules/prisma/build/index.js'),
      'migrate',
      'deploy',
    ], { cwd: process.cwd(), env: process.env, encoding: 'utf8' });

    if (migration.status !== 0) {
      throw new Error('Test database migration failed');
    }

    const { AppModule } = await import('../src/app.module.js');
    app = await NestFactory.create(moduleFactory ? moduleFactory(AppModule) : AppModule, { logger });
    await app.init();

    const readyApp = app;
    return {
      app: readyApp,
      container,
      logs,
      async close() {
        try {
          await readyApp.close();
        } finally {
          try {
            await container.stop();
          } finally {
            restoreEnvironment();
          }
        }
      },
    };
  } catch (error) {
    try {
      await app?.close();
      await container.stop();
    } finally {
      restoreEnvironment();
    }
    throw error;
  }
}
