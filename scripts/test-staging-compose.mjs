import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const composeFile = resolve('infra/staging/compose.yaml');
const authImage = `ghcr.io/example/auth@sha256:${'a'.repeat(64)}`;
const values = {
  AUTH_IMAGE: authImage,
  DATABASE_URL: 'postgresql://auth:synthetic@postgres:5432/auth_db',
  JWT_ACCESS_SECRET: Buffer.alloc(32, 42).toString('base64'),
  POSTGRES_PASSWORD: 'synthetic-bootstrap',
  SMTP_FROM: 'welcome@example.test',
  STAGING_HOST: 'staging.example.test',
  CADDY_CLIENT_CA_FILE: '/tmp/synthetic-client-ca.pem',
};

function renderConfig(environment) {
  const directory = mkdtempSync(join(tmpdir(), 'mega-staging-config-'));
  try {
    const envFile = join(directory, 'synthetic.env');
    writeFileSync(envFile, Object.entries(environment).map(([key, value]) => `${key}=${value}`).join('\n'));
    return spawnSync('docker', [
      'compose', '--env-file', envFile, '-f', composeFile, '--profile', 'migration',
      'config', '--format', 'json',
    ], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH },
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('topology renders isolated services, persistent storage and matching release images', () => {
  const result = renderConfig(values);
  assert.equal(result.status, 0, result.stderr);
  const config = JSON.parse(result.stdout);
  const { auth, migrate, postgres, redis, mailpit, caddy } = config.services;

  assert.equal(config.name, 'mega-staging');
  assert.deepEqual(Object.keys(config.services).sort(), ['auth', 'caddy', 'mailpit', 'migrate', 'postgres', 'redis']);
  assert.equal(auth.image, authImage);
  assert.equal(migrate.image, authImage);
  assert.deepEqual(migrate.profiles, ['migration']);
  assert.deepEqual(migrate.command, ['node', 'node_modules/prisma/build/index.js', 'migrate', 'deploy']);
  assert.equal(auth.environment.DATABASE_URL, values.DATABASE_URL);
  assert.equal(migrate.environment.DATABASE_URL, values.DATABASE_URL);
  assert.equal(auth.environment.JWT_ACCESS_SECRET, values.JWT_ACCESS_SECRET);
  assert.equal(auth.environment.AUTH_JOBS_ENABLED, 'true');
  assert.equal(auth.environment.REDIS_HOST, 'redis');
  assert.equal(auth.environment.SMTP_HOST, 'mailpit');
  assert.equal(postgres.environment.POSTGRES_PASSWORD, values.POSTGRES_PASSWORD);
  assert.equal(postgres.environment.POSTGRES_USER, 'postgres');
  assert.equal(redis.command.includes('--appendonly'), true);
  assert.equal(redis.command.includes('noeviction'), true);
  assert.equal(config.networks.backend.internal, true);
  assert.notEqual(config.networks['mail-admin'].internal, true);
  assert.deepEqual(Object.keys(caddy.networks), ['frontend']);
  assert.deepEqual(Object.keys(auth.networks).sort(), ['backend', 'frontend']);
  assert.deepEqual(Object.keys(mailpit.networks).sort(), ['backend', 'mail-admin']);
  for (const service of [postgres, redis, migrate]) {
    assert.deepEqual(Object.keys(service.networks), ['backend']);
  }

  for (const service of [auth, migrate, postgres, redis]) {
    assert.equal(service.ports, undefined);
  }
  assert.deepEqual(mailpit.ports.map(({ host_ip, published, target }) => ({ host_ip, published, target })), [
    { host_ip: '127.0.0.1', published: '8025', target: 8025 },
  ]);
  assert.deepEqual(caddy.ports.map(({ published, target, protocol }) => ({ published, target, protocol })), [
    { published: '443', target: 443, protocol: 'tcp' },
  ]);

  for (const [service, target] of [[postgres, '/var/lib/postgresql/data'], [redis, '/data'], [caddy, '/data'], [caddy, '/config']]) {
    assert.ok(service.volumes.some((volume) => volume.type === 'volume' && volume.target === target));
  }
  for (const service of Object.values(config.services)) {
    assert.match(service.image, /@sha256:[0-9a-f]{64}$/);
    assert.equal(service.platform, 'linux/amd64');
    assert.equal(service.logging.options['max-size'], '10m');
    assert.equal(service.logging.options['max-file'], '3');
  }
  assert.equal(migrate.restart, 'no');
  assert.equal(auth.restart, 'unless-stopped');
  assert.equal(migrate.environment.JWT_ACCESS_SECRET, undefined);
  assert.equal(caddy.environment.JWT_ACCESS_SECRET, undefined);
  assert.equal(caddy.environment.DATABASE_URL, undefined);
});

test('topology rejects missing required configuration', () => {
  for (const required of Object.keys(values)) {
    const environment = { ...values };
    delete environment[required];
    const result = renderConfig(environment);
    assert.notEqual(result.status, 0, `Expected ${required} to be required`);
  }
});

test('Caddy enforces mTLS and Auth smoke verifies a disposable stack', { timeout: 300000 }, async () => {
  const { randomBytes } = await import('node:crypto');
  const { readFileSync } = await import('node:fs');
  const { request } = await import('node:https');

  const image = process.env.STAGING_TEST_IMAGE;
  assert.ok(image, 'Set STAGING_TEST_IMAGE to the existing Auth release image ID');
  const project = `mega-t002-${randomBytes(8).toString('hex')}`;
  const directory = mkdtempSync(join(tmpdir(), 'mega-t002-'));
  const files = {
    env: join(directory, 'staging.env'),
    override: join(directory, 'override.yaml'),
    fixtureOverride: join(directory, 'fixture.yaml'),
    fixtureConfig: join(directory, 'Caddyfile'),
    ca: join(directory, 'ca.pem'),
    caKey: join(directory, 'ca.key'),
    server: join(directory, 'server.pem'),
    serverKey: join(directory, 'server.key'),
    client: join(directory, 'client.pem'),
    clientKey: join(directory, 'client.key'),
  };
  const password = randomBytes(16).toString('hex');
  const environment = {
    ...values,
    AUTH_IMAGE: image,
    DATABASE_URL: `postgresql://auth:${password}@postgres:5432/auth_db`,
    POSTGRES_PASSWORD: password,
    JWT_ACCESS_SECRET: randomBytes(32).toString('base64'),
    STAGING_HOST: 'localhost',
    CADDY_CLIENT_CA_FILE: files.ca,
  };
  let composeStarted = false;

  function command(program, args, options = {}) {
    const result = spawnSync(program, args, {
      encoding: 'utf8',
      timeout: options.timeout ?? 120000,
      env: { ...process.env, ...environment },
    });
    if (result.status !== 0) {
      throw new Error(`${options.label ?? program} failed${result.error ? `: ${result.error.message}` : ''}`);
    }
    return result.stdout.trim();
  }

  function openssl(...args) {
    command('openssl', args, { label: 'Certificate generation' });
  }

  function compose(extraFiles, ...args) {
    const inputs = ['compose', '-p', project, '--env-file', files.env, '-f', composeFile, '-f', files.override];
    for (const file of extraFiles) inputs.push('-f', file);
    return command('docker', [...inputs, ...args], { label: `Compose ${args[0]}` });
  }

  async function poll(label, operation, timeout = 60000) {
    const deadline = Date.now() + timeout;
    let lastFailure;
    while (Date.now() < deadline) {
      try {
        return await operation();
      } catch (error) {
        lastFailure = error;
      }
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 500));
    }
    throw new Error(`${label} timed out`, { cause: lastFailure });
  }

  function httpsRequest(port, path, includeClient) {
    return new Promise((resolveRequest, rejectRequest) => {
      const options = {
        host: '127.0.0.1',
        servername: 'localhost',
        headers: { host: 'localhost' },
        port,
        path,
        ca: readFileSync(files.ca),
        timeout: 3000,
      };
      if (includeClient) {
        options.cert = readFileSync(files.client);
        options.key = readFileSync(files.clientKey);
      }
      const req = request(options, (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => { body += chunk; });
        response.on('end', () => resolveRequest({ statusCode: response.statusCode, body }));
        response.on('error', rejectRequest);
      });
      req.on('timeout', () => req.destroy(new Error('Request timed out')));
      req.on('error', rejectRequest);
      req.end();
    });
  }

  try {
    openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=Temporary staging CA', '-keyout', files.caKey, '-out', files.ca);
    for (const [name, cert, key, extension] of [
      ['server', files.server, files.serverKey, 'subjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\n'],
      ['client', files.client, files.clientKey, 'extendedKeyUsage=clientAuth\n'],
    ]) {
      const csr = join(directory, `${name}.csr`);
      const extensionFile = join(directory, `${name}.ext`);
      writeFileSync(extensionFile, extension);
      openssl('req', '-newkey', 'rsa:2048', '-nodes', '-subj', `/CN=${name}`, '-keyout', key, '-out', csr);
      openssl('x509', '-req', '-in', csr, '-CA', files.ca, '-CAkey', files.caKey, '-CAcreateserial', '-days', '1', '-extfile', extensionFile, '-out', cert);
    }

    writeFileSync(files.env, Object.entries(environment).map(([key, value]) => `${key}=${value}`).join('\n'));
    writeFileSync(files.override, `
services:
  postgres:
    environment:
      POSTGRES_USER: auth
      POSTGRES_DB: auth_db
  mailpit:
    ports: !override
      - "127.0.0.1::8025"
  caddy:
    ports: !override
      - "127.0.0.1::443"
  auth:
    pull_policy: never
  migrate:
    pull_policy: never
`);

    // Replace only the ACME issuer with a fixture certificate; keep the route and mTLS policy unchanged.
    const production = readFileSync(resolve('infra/staging/Caddyfile'), 'utf8');
    const issuer = 'tls {\n    issuer acme {\n      disable_http_challenge\n    }';
    assert.equal(production.split(issuer).length, 2, 'Expected one ACME issuer');
    writeFileSync(files.fixtureConfig, production.replace(issuer, 'tls /fixture/server.pem /fixture/server.key {'));
    writeFileSync(files.fixtureOverride, `
services:
  caddy:
    volumes:
      - ${JSON.stringify(files.fixtureConfig + ':/etc/caddy/Caddyfile:ro')}
      - ${JSON.stringify(files.server + ':/fixture/server.pem:ro')}
      - ${JSON.stringify(files.serverKey + ':/fixture/server.key:ro')}
`);

    composeStarted = true;
    compose([], 'run', '--rm', '--no-deps', 'caddy', 'caddy', 'validate', '--config', '/etc/caddy/Caddyfile');
    compose([files.fixtureOverride], 'up', '-d', 'postgres', 'redis', 'mailpit');
    await poll('PostgreSQL readiness', () => {
      compose([files.fixtureOverride], 'exec', '-T', 'postgres', 'pg_isready', '-h', '127.0.0.1', '-U', 'auth', '-d', 'auth_db');
    });
    compose([files.fixtureOverride], '--profile', 'migration', 'run', '--rm', 'migrate');
    compose([files.fixtureOverride], 'up', '-d', 'auth', 'caddy');
    const published = compose([files.fixtureOverride], 'port', 'caddy', '443');
    const port = Number(published.match(/^127\.0\.0\.1:(\d+)$/)?.[1]);
    assert.ok(port, 'Expected a dynamically assigned loopback HTTPS port');
    await poll('HTTPS readiness', async () => {
      const response = await httpsRequest(port, '/health/ready', true);
      assert.equal(response.statusCode, 200);
      assert.match(response.body, /^\s*\{\s*"status"\s*:\s*"ok"\s*\}\s*$/);
    });
    await assert.rejects(httpsRequest(port, '/health/ready', false), (error) => {
      assert.match(error.code ?? '', /^ERR_SSL_.*(?:CERTIFICATE_REQUIRED|HANDSHAKE_FAILURE)$/);
      return true;
    });
    assert.equal((await httpsRequest(port, '/unlisted', true)).statusCode, 404);

    const smokePassword = `${randomBytes(16).toString('hex')}Aa1`;
    const smokeEnvironment = {
      ...process.env,
      STAGING_URL: `https://localhost:${port}`,
      STAGING_CLIENT_CERT_FILE: files.client,
      STAGING_CLIENT_KEY_FILE: files.clientKey,
      STAGING_CA_FILE: files.ca,
      STAGING_EMAIL: `Smoke-${randomBytes(6).toString('hex')}@example.test`,
      STAGING_PASSWORD: smokePassword,
    };
    function smoke(args, overrides = {}) {
      return spawnSync(process.execPath, ['scripts/staging-smoke.mjs', ...args], {
        encoding: 'utf8',
        timeout: 150000,
        env: { ...smokeEnvironment, ...overrides },
      });
    }
    const bootstrap = smoke(['--bootstrap']);
    assert.equal(bootstrap.status, 0, 'Bootstrap smoke failed');
    assert.deepEqual(JSON.parse(bootstrap.stdout), { result: 'pass', phase: 'complete' });
    const existing = smoke([]);
    assert.equal(existing.status, 0, 'Existing-account smoke failed');
    assert.deepEqual(JSON.parse(existing.stdout), { result: 'pass', phase: 'complete' });
    const badPassword = `${smokePassword}-wrong`;
    const failed = smoke([], { STAGING_PASSWORD: badPassword });
    assert.equal(failed.status, 1, 'Invalid credentials must fail');
    assert.deepEqual(JSON.parse(failed.stdout), { result: 'fail', phase: 'login' });
    for (const result of [bootstrap, existing, failed]) {
      const output = result.stdout + result.stderr;
      for (const secret of [smokePassword, badPassword, smokeEnvironment.STAGING_EMAIL]) {
        assert.ok(!output.includes(secret), 'Smoke output contains sensitive input');
      }
      assert.equal(result.stderr, '');
    }
  } finally {
    if (composeStarted && /^mega-t002-[0-9a-f]{16}$/.test(project)) {
      try {
        compose([files.fixtureOverride], 'down', '--volumes', '--remove-orphans');
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    } else {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});
