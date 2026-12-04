import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { listTarLayer } from './auth-image-audit.mjs';
import { failureMessage } from './auth-image-diagnostics.mjs';
import { promisify } from 'node:util';

async function main() {
const exec = promisify(execFile);
const image = process.argv[2];
if (!image || process.argv.length !== 3) throw new Error('Usage: node scripts/test-auth-image.mjs <image-reference>');
const prefix = `auth-image-${randomBytes(6).toString('hex')}`;
const names = { network: `${prefix}-net`, volume: `${prefix}-db`, db: `${prefix}-postgres`, auth: `${prefix}-auth`, redis: `${prefix}-redis`, mail: `${prefix}-mail`, jobs: `${prefix}-jobs` };
const temp = await mkdtemp(join(tmpdir(), 'auth-image-'));
const password = `${'𐐀'.repeat(127)}1`;
const email = `${prefix}@example.test`;
const jobsEmail = `jobs-${prefix}@example.test`;
const dbPassword = randomBytes(20).toString('hex');
const secret = randomBytes(32).toString('base64');
const dbUrl = `postgresql://smoke:${dbPassword}@${names.db}:5432/smoke`;

async function command(program, args, timeout = 120000) {
  try { return (await exec(program, args, { timeout, maxBuffer: 8 * 1024 * 1024 })).stdout.trim(); }
  catch { throw new Error(`${program} command failed or timed out (${args.slice(0, 2).join(' ')})`); }
}
const docker = (...args) => command('docker', args);
async function poll(label, fn, timeout = 60000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { if (await fn()) return; } catch { /* Retry until the deadline. */ }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`${label} timed out`);
}
async function http(port, path, options = {}) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, { ...options, signal: AbortSignal.timeout(3000) });
  const body = await response.json();
  return { status: response.status, body };
}
async function post(port, path, data) {
  return http(port, path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
}
async function port(name, internal) {
  const output = await docker('port', name, `${internal}/tcp`);
  const match = output.match(/127\.0\.0\.1:(\d+)/);
  assert.ok(match, 'expected loopback port');
  return Number(match[1]);
}
async function audit() {
  const context = join(temp, 'context');
  await mkdir(context);
  await copyFile('.dockerignore', join(context, '.dockerignore'));
  await mkdir(join(context, 'apps/auth-service'), { recursive: true });
  await copyFile('apps/auth-service/Dockerfile', join(context, 'apps/auth-service/Dockerfile'));
  const files = ['package.json', 'apps/auth-service/src/allowed.ts', '.env.t003-canary', 'apps/auth-service/src/.env.t003-canary', 'apps/auth-service/src/generated/t003-canary', 'apps/auth-service/node_modules/t003-canary', 'apps/auth-service/dist/t003-canary', 'packages/common/src/node_modules/t003-canary'];
  for (const file of files) { const path = join(context, file); await mkdir(dirname(path), { recursive: true }); await writeFile(path, 't003-canary'); }
  const output = join(temp, 'audit');
  await docker('buildx', 'build', '--target', 'context-audit', '--output', `type=local,dest=${output}`, '-f', join(context, 'apps/auth-service/Dockerfile'), context);
  const root = join(output, 'context');
  assert.equal(await readFile(join(root, 'apps/auth-service/src/allowed.ts'), 'utf8'), 't003-canary');
  async function walk(path) { for (const entry of await readdir(path, { withFileTypes: true })) { assert.ok(!entry.name.includes('t003-canary'), 'excluded canary reached build context'); if (entry.isDirectory()) await walk(join(path, entry.name)); } }
  await walk(root);
  const archive = join(temp, 'image.tar');
  await command('docker', ['save', '--output', archive, image], 300000);
  const manifest = JSON.parse(await command('tar', ['-xOf', archive, 'manifest.json']));
  const layers = manifest.flatMap((item) => item.Layers);
  assert.ok(layers.length, 'image has layers');
  for (const layer of layers) await listTarLayer(archive, layer);
  console.log('PASS: filtered build context and saved image layers');
}
async function gracefulStop(name) {
  await docker('kill', '--signal', 'TERM', name);
  await poll('graceful shutdown', async () => (await docker('inspect', '--format', '{{.State.Running}}', name)) === 'false', 20000);
  const state = JSON.parse(await docker('inspect', '--format', '{{json .State}}', name));
  assert.ok([0, 143].includes(state.ExitCode)); assert.equal(state.OOMKilled, false);
}
let phase = 'setup';
async function run() {
  phase = 'image identity';
  const info = JSON.parse(await docker('image', 'inspect', image))[0];
  assert.equal(info.Os, 'linux'); assert.equal(info.Architecture, 'amd64');
  assert.match(info.Config.Labels['org.opencontainers.image.revision'], /^[0-9a-f]{40}$/);
  assert.equal(info.Config.User, 'node'); assert.deepEqual(info.Config.Cmd, ['node', 'dist/main.js']);
  const runtime = await docker('run', '--rm', '--platform', 'linux/amd64', image, 'node', '-p', 'JSON.stringify({version:process.version,uid:process.getuid(),arch:process.arch})');
  const node = JSON.parse(runtime); assert.match(node.version, /^v26\./); assert.ok(node.uid > 0); assert.equal(node.arch, 'x64');
  await docker('run', '--rm', '--platform', 'linux/amd64', image, 'node', '-e', "require('argon2'); require('./dist/generated/prisma/client.js')");
  console.log('PASS: image platform, identity, native modules and process configuration');
  phase = 'context and layers';
  await audit();
  phase = 'migrations';
  await docker('network', 'create', names.network);
  await docker('volume', 'create', names.volume);
  await docker('run', '-d', '--name', names.db, '--network', names.network, '-e', 'POSTGRES_USER=smoke', '-e', `POSTGRES_PASSWORD=${dbPassword}`, '-e', 'POSTGRES_DB=smoke', '-v', `${names.volume}:/var/lib/postgresql/data`, 'postgres:16');
  await poll('PostgreSQL startup', async () => { await docker('exec', names.db, 'pg_isready', '-U', 'smoke', '-d', 'smoke'); return true; });
  const migrate = () => docker('run', '--rm', '--platform', 'linux/amd64', '--network', names.network, '-e', `DATABASE_URL=${dbUrl}`, image, 'node', 'node_modules/prisma/build/index.js', 'migrate', 'deploy');
  await migrate(); await migrate();
  const migrations = await docker('exec', names.db, 'psql', '-U', 'smoke', '-d', 'smoke', '-At', '-c', 'SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name');
  assert.deepEqual(migrations.split('\n'), ['20261125000000_basic_auth', '20261127000000_welcome_email']);
  console.log('PASS: migrations applied twice without duplicates');
  phase = 'authentication';
  const startAuth = (name, enabled, extra = []) => docker('run', '-d', '--name', name, '--network', names.network, '-p', '127.0.0.1::3001', '-e', `DATABASE_URL=${dbUrl}`, '-e', `JWT_ACCESS_SECRET=${secret}`, '-e', `AUTH_JOBS_ENABLED=${enabled}`, ...extra, image);
  await startAuth(names.auth, 'false');
  const authPort = await port(names.auth, 3001);
  await poll('Auth readiness', async () => (await http(authPort, '/health/ready')).status === 200);
  for (const path of ['/health', '/health/live', '/health/ready']) assert.equal((await http(authPort, path)).status, 200);
  const registration = await post(authPort, '/auth/register', { email, password });
  assert.equal(registration.status, 201); assert.deepEqual(Object.keys(registration.body).sort(), ['accessToken', 'refreshToken']);
  assert.ok(registration.body.accessToken && registration.body.refreshToken);
  const bad = await post(authPort, '/auth/login', { email, password: `${'𐐀'.repeat(127)}2` }); assert.equal(bad.status, 401);
  const login = await post(authPort, '/auth/login', { email, password }); assert.equal(login.status, 200); assert.deepEqual(Object.keys(login.body).sort(), ['accessToken', 'refreshToken']);
  const me = await http(authPort, '/auth/me', { headers: { authorization: `Bearer ${login.body.accessToken}` } });
  assert.equal(me.status, 200); assert.equal(me.body.email, email); assert.equal(me.body.role, 'USER'); assert.match(me.body.id, /^[0-9a-f-]{36}$/); assert.deepEqual(Object.keys(me.body).sort(), ['email', 'id', 'role']);
  const hashMatch = await docker('exec', names.db, 'psql', '-U', 'smoke', '-d', 'smoke', '-At', '-c', `SELECT "passwordHash" ~ '^\\$argon2id\\$v=19\\$m=19456,t=2,p=1\\$[A-Za-z0-9+/]{22}\\$[A-Za-z0-9+/]{43}$' FROM "User" WHERE email = '${email}'`);
  assert.equal(hashMatch, 't');
  console.log('PASS: Unicode registration, login, protected account and Argon2id profile');
  phase = 'database outage';
  await docker('stop', '-t', '5', names.db);
  await poll('readiness outage', async () => (await http(authPort, '/health/ready')).status === 503);
  for (const path of ['/health', '/health/live']) assert.equal((await http(authPort, path)).status, 200);
  assert.deepEqual((await http(authPort, '/health/ready')).body, { statusCode: 503, message: 'Service Unavailable' });
  await docker('start', names.db);
  await poll('readiness recovery', async () => (await http(authPort, '/health/ready')).status === 200);
  await gracefulStop(names.auth);
  console.log('PASS: database outage, recovery and graceful SIGTERM');
  phase = 'jobs and delivery';
  await docker('run', '-d', '--name', names.redis, '--network', names.network, 'redis:7');
  await docker('run', '-d', '--name', names.mail, '--network', names.network, '-p', '127.0.0.1::8025', 'axllent/mailpit:v1.34.0');
  const mailPort = await port(names.mail, 8025);
  await startAuth(names.jobs, 'true', ['-e', `REDIS_HOST=${names.redis}`, '-e', `SMTP_HOST=${names.mail}`, '-e', 'SMTP_PORT=1025']);
  const jobsPort = await port(names.jobs, 3001);
  await poll('jobs Auth readiness', async () => (await http(jobsPort, '/health/ready')).status === 200);
  assert.equal((await post(jobsPort, '/auth/register', { email: jobsEmail, password })).status, 201);
  await poll('welcome delivery', async () => { const result = await http(mailPort, '/api/v1/messages'); return result.body.messages?.some((message) => message.To?.some((recipient) => recipient.Address === jobsEmail) && message.Subject === 'Welcome to MegaTickets'); }, 90000);
  await gracefulStop(names.jobs);
  console.log('PASS: jobs-enabled welcome delivery and graceful shutdown');
}
try { await run(); }
catch { console.error(failureMessage(phase)); process.exitCode = 1; }
finally {
  for (const name of [names.jobs, names.auth, names.mail, names.redis, names.db]) { try { await docker('rm', '-f', name); } catch {} }
  try { await docker('network', 'rm', names.network); } catch {}
  try { await docker('volume', 'rm', names.volume); } catch {}
  await rm(temp, { recursive: true, force: true });
}

}
main().catch(() => { console.error(failureMessage('setup')); process.exitCode = 1; });
