import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const image = 'postgres@sha256:e8a7960781a4aeb21928aa4565124f0e469bd27e0bcc4321d8b9102145312f84';
const marker = '12345678-1234-4234-8234-123456789abc';

test('encrypted PostgreSQL backup restores an isolated database and rejects corruption', { timeout: 240000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'mega-backup-test-'));
  const project = `mega-backup-test-${randomBytes(8).toString('hex')}`;
  const composeFile = join(directory, 'compose.yaml');
  const envFile = join(directory, 'empty.env');
  const bin = join(directory, 'bin');
  const store = join(directory, 'store');
  const identity = join(directory, 'identity');
  mkdirSync(bin);
  mkdirSync(store);
  writeFileSync(envFile, '');
  writeFileSync(composeFile, `services:
  postgres:
    image: ${image}
    platform: linux/amd64
    environment:
      POSTGRES_PASSWORD: synthetic
      POSTGRES_DB: auth_db
`);
  writeFileSync(join(bin, 'aws'), `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const value = (key) => args[args.indexOf(key) + 1];
const file = path.join(process.env.TEST_S3_DIR, value('--key').replaceAll('/', '_'));
if (args.includes('put-object')) {
  fs.copyFileSync(value('--body'), file);
  fs.writeFileSync(file + '.metadata', value('--metadata').split(',')[0].split('=')[1]);
  if (fs.existsSync(path.join(process.env.TEST_S3_DIR, 'fail-once'))) {
    fs.unlinkSync(path.join(process.env.TEST_S3_DIR, 'fail-once'));
    process.exit(1);
  }
} else if (args.includes('head-object')) {
  process.stdout.write(fs.readFileSync(file + '.metadata', 'utf8'));
} else if (args.includes('get-object')) {
  fs.copyFileSync(file, args.at(-1));
} else process.exit(1);
`, { mode: 0o700 });
  const environment = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    TEST_S3_DIR: store,
    BACKUP_STATE_DIR: join(directory, 'state'),
    BACKUP_COMPOSE_FILE: composeFile,
    BACKUP_ENV_FILE: envFile,
    BACKUP_PROJECT: project,
    BACKUP_BUCKET: 'synthetic-bucket',
    BACKUP_ENDPOINT: 'https://s3.example.test',
    RESTORE_BUCKET: 'synthetic-bucket',
    RESTORE_ENDPOINT: 'https://s3.example.test',
    RESTORE_IDENTITY_FILE: identity,
  };
  const command = (program, args, options = {}) => spawnSync(program, args, {
    encoding: 'utf8', env: environment, timeout: 180000, ...options,
  });
  const checked = (program, args, options) => {
    const result = command(program, args, options);
    assert.equal(result.status, 0, `${program} failed: ${result.stderr}`);
    return result.stdout.trim();
  };
  const compose = (...args) => checked('docker', ['compose', '-p', project, '--env-file', envFile, '-f', composeFile, ...args]);
  try {
    checked('age-keygen', ['-o', identity]);
    environment.BACKUP_RECIPIENT = checked('age-keygen', ['-y', identity]);
    compose('up', '-d', 'postgres');
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt++) {
      if (command('docker', ['compose', '-p', project, '--env-file', envFile, '-f', composeFile,
        'exec', '-T', 'postgres', 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'auth_db']).status === 0) {
        ready = true;
        break;
      }
      await new Promise((done) => setTimeout(done, 1000));
    }
    assert.ok(ready, 'PostgreSQL did not become ready');
    checked('docker', ['compose', '-p', project, '--env-file', envFile, '-f', composeFile,
      'exec', '-T', 'postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'auth_db'], {
      input: `CREATE TABLE "_prisma_migrations" (finished_at timestamptz);
INSERT INTO "_prisma_migrations" VALUES (now());
CREATE TABLE "User" (id uuid PRIMARY KEY);
INSERT INTO "User" VALUES ('${marker}');
`,
    });
    writeFileSync(join(store, 'fail-once'), '');
    const ambiguous = command('bash', ['infra/staging/backup.sh']);
    assert.notEqual(ambiguous.status, 0);
    const pendingKey = readFileSync(join(environment.BACKUP_STATE_DIR, 'pending', 'key'), 'utf8').trim();
    checked('bash', ['infra/staging/backup.sh']);
    const receipt = readFileSync(join(environment.BACKUP_STATE_DIR, 'last-success'), 'utf8').trim().split(' ');
    const object = receipt[1];
    assert.equal(object, pendingKey);
    checked('bash', ['infra/staging/backup.sh']);
    assert.equal(readdirSync(store).filter((file) => file.endsWith('.dump.age')).length, 1);
    const result = checked('bash', ['infra/staging/restore.sh', '--object', object, '--marker-id', marker]);
    assert.match(result, /^restore: verified in \d+ seconds$/);
    const objectFile = readdirSync(store).find((file) => file.endsWith('.dump.age'));
    assert.ok(objectFile);
    writeFileSync(join(store, objectFile), 'corrupted');
    const corrupted = command('bash', ['infra/staging/restore.sh', '--object', object, '--marker-id', marker]);
    assert.notEqual(corrupted.status, 0);
    assert.match(corrupted.stderr, /checksum mismatch/);
  } finally {
    command('docker', ['compose', '-p', project, '--env-file', envFile, '-f', composeFile, 'down', '--volumes', '--remove-orphans']);
    rmSync(directory, { recursive: true, force: true });
  }
});

test('restore rejects remote Docker and does not remove a colliding drill', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mega-restore-safety-'));
  const bin = join(directory, 'bin');
  const calls = join(directory, 'calls');
  const identity = join(directory, 'identity');
  mkdirSync(bin);
  writeFileSync(identity, 'synthetic');
  writeFileSync(calls, '');
  const writeCommand = (name, code) => writeFileSync(join(bin, name), `#!${process.execPath}
${code}
`, { mode: 0o700 });
  writeCommand('openssl', `const size = Number(process.argv.at(-1)); process.stdout.write('a'.repeat(size * 2));`);
  writeCommand('aws', `const fs = require('node:fs'); const crypto = require('node:crypto');
fs.appendFileSync(process.env.TEST_CALLS, 'aws\\n');
if (process.argv.includes('head-object')) process.stdout.write(crypto.createHash('sha256').update('archive').digest('hex'));
else fs.writeFileSync(process.argv.at(-1), 'archive');`);
  writeCommand('age', `require('node:fs').writeFileSync(process.argv[process.argv.indexOf('-o') + 1], 'dump');`);
  writeCommand('docker', `const fs = require('node:fs');
let args = process.argv.slice(2);
if (args[0] === '--host') args = args.slice(2);
fs.appendFileSync(process.env.TEST_CALLS, 'docker ' + args.join(' ') + '\\n');
if (args[0] === 'context' && args[1] === 'show') process.stdout.write('default\\n');
else if (args[0] === 'context' && args[1] === 'inspect') process.stdout.write(args.at(-1) === 'remote' ? 'ssh://remote.example\\n' : 'unix:///tmp/docker.sock\\n');
else if (args[0] === 'container' && args[1] === 'inspect') process.exit(0);
else if (args[0] === 'inspect') process.stdout.write('mega-restore-' + 'a'.repeat(24) + '\\n');
else if (args[0] === 'network' || args[0] === 'volume') process.exit(1);
`);
  const object = `postgres/2026-01-01/${'a'.repeat(32)}.dump.age`;
  const environment = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    TEST_CALLS: calls,
    RESTORE_BUCKET: 'synthetic-bucket',
    RESTORE_ENDPOINT: 'https://s3.example.test',
    RESTORE_IDENTITY_FILE: identity,
    DOCKER_CONTEXT: '',
    DOCKER_HOST: 'ssh://remote.example',
  };
  const run = () => spawnSync('bash', ['infra/staging/restore.sh', '--object', object, '--marker-id', marker], {
    encoding: 'utf8', env: environment, timeout: 10000,
  });
  try {
    const remote = run();
    assert.notEqual(remote.status, 0);
    assert.match(remote.stderr, /local Docker/);
    assert.ok(!readFileSync(calls, 'utf8').includes('aws'), 'Remote Docker must be rejected before S3 access');
    environment.DOCKER_CONTEXT = 'remote';
    environment.DOCKER_HOST = 'unix:///tmp/docker.sock';
    writeFileSync(calls, '');
    const remoteContext = run();
    assert.notEqual(remoteContext.status, 0);
    assert.match(remoteContext.stderr, /local Docker/);
    assert.ok(!readFileSync(calls, 'utf8').includes('aws'), 'Remote context takes precedence over DOCKER_HOST');
    environment.DOCKER_CONTEXT = 'default';
    environment.DOCKER_HOST = 'ssh://remote.example';
    writeFileSync(calls, '');
    const collision = run();
    assert.notEqual(collision.status, 0);
    assert.match(collision.stderr, /resource name collision/);
    const actions = readFileSync(calls, 'utf8');
    assert.match(actions, /docker context inspect/);
    assert.doesNotMatch(actions, /docker (?:rm|network rm|volume rm) /);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
