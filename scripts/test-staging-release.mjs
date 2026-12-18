import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { runRelease, stagingConfigHash } from './staging-release.mjs';

const digest = `sha256:${'a'.repeat(64)}`;
const revision = 'b'.repeat(40);
const hostKey = `staging.example.test ssh-ed25519 ${Buffer.from('fixture-key').toString('base64')}`;
const privateKey = 'synthetic-private-key-sentinel';
const smokeSecret = 'synthetic-password-sentinel';

async function fixture(mode) {
  const directory = await mkdtemp(join(tmpdir(), 'mega-release-test-'));
  const program = join(directory, 'ssh.mjs');
  const record = join(directory, 'record.json');
  await writeFile(program, `
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const [mode, record, ...args] = process.argv.slice(2);
const identity = args[args.indexOf('-i') + 1];
const knownHosts = args.find((arg) => arg.startsWith('UserKnownHostsFile=')).split('=')[1];
const saved = { args, identity: readFileSync(identity, 'utf8'), mode: statSync(identity).mode & 0o777, knownHosts: readFileSync(knownHosts, 'utf8'), lines: [] };
const lines = createInterface({ input: process.stdin });
function save() { writeFileSync(record, JSON.stringify(saved)); }
function ready() { process.stdout.write(JSON.stringify({ phase: 'ready_for_smoke', bootstrap: false, migration: 'applied' }) + '\\n'); }
if (mode === 'recover') ready();
lines.on('line', (line) => {
  saved.lines.push(JSON.parse(line));
  save();
  if (saved.lines.length === 1 && mode !== 'recover') return ready();
  if (mode !== 'missing' && saved.lines.at(-1).result === 'pass') {
    process.stdout.write(JSON.stringify({ phase: 'verified' }) + '\\n');
  }
  process.exit(0);
});
`);
  return {
    directory,
    record,
    spawnSsh: (args) => spawn(process.execPath, [program, mode, record, ...args], { stdio: ['pipe', 'pipe', 'ignore'] }),
  };
}

function configuration() {
  return {
    mode: 'deploy',
    host: 'staging.example.test',
    user: 'deploy',
    hostKey,
    identity: Buffer.from(privateKey),
    digest,
    revision,
    run: 42,
    attempt: 1,
    configHash: `sha256:${'c'.repeat(64)}`,
    smoke: { password: smokeSecret },
  };
}

test('config hash matches host controller byte framing', async () => {
  const python = spawnSync('python3', ['-c', "import sys; sys.path.insert(0, 'infra/staging'); import deploy; print(deploy.config_hash(deploy.Path('infra/staging')))"], { encoding: 'utf8' });
  assert.equal(python.status, 0, python.stderr);
  assert.equal(await stagingConfigHash(), python.stdout.trim());
});

test('deploy sends exact digest and verifies SSH completion with protected inputs', async () => {
  const fake = await fixture('deploy');
  const config = configuration();
  try {
    const result = await runRelease(config, {
      spawnSsh: fake.spawnSsh,
      smoke: async ({ bootstrap }) => {
        assert.equal(bootstrap, false);
        return { result: 'pass', phase: 'complete' };
      },
      timeoutMs: 5000,
    });
    assert.deepEqual(result, { result: 'pass', phase: 'complete', migration: 'applied' });
    const record = JSON.parse(await readFile(fake.record, 'utf8'));
    assert.equal(record.lines[0].digest, digest);
    assert.equal(record.lines[0].revision, revision);
    assert.equal(record.lines[0].config_hash, config.configHash);
    assert.deepEqual(record.lines[1], { result: 'pass', phase: 'complete' });
    assert.equal(record.mode, 0o600);
    assert.equal(record.identity, privateKey);
    assert.equal(record.knownHosts, `${hostKey}\n`);
    assert.ok(record.args.includes('StrictHostKeyChecking=yes'));
    assert.ok(record.args.includes('IdentityAgent=none'));
    assert.equal(record.args.at(-1), config.host);
    assert.ok(!JSON.stringify(record.args).includes(privateKey));
    assert.ok(!JSON.stringify(result).includes(smokeSecret));
    const identityPath = record.args[record.args.indexOf('-i') + 1];
    await assert.rejects(readFile(identityPath));
  } finally {
    await rm(fake.directory, { recursive: true, force: true });
  }
});

test('missing verified acknowledgement fails and smoke errors stay redacted', async () => {
  const fake = await fixture('missing');
  try {
    const result = await runRelease(configuration(), {
      spawnSsh: fake.spawnSsh,
      smoke: async () => ({ result: 'pass', phase: 'complete' }),
      timeoutMs: 5000,
    });
    assert.deepEqual(result, { result: 'fail', phase: 'ssh_confirmation', migration: 'applied' });
    assert.ok(!JSON.stringify(result).includes(smokeSecret));
  } finally {
    await rm(fake.directory, { recursive: true, force: true });
  }
});

test('failed smoke sends its phase and cannot report release success', async () => {
  const fake = await fixture('deploy');
  try {
    const result = await runRelease(configuration(), {
      spawnSsh: fake.spawnSsh,
      smoke: async () => ({ result: 'fail', phase: 'login' }),
      timeoutMs: 5000,
    });
    assert.deepEqual(result, { result: 'fail', phase: 'login', migration: 'applied' });
    const record = JSON.parse(await readFile(fake.record, 'utf8'));
    assert.deepEqual(record.lines[1], { result: 'fail', phase: 'login' });
  } finally {
    await rm(fake.directory, { recursive: true, force: true });
  }
});

test('operator recovery sends only the fixed command and smoke acknowledgement', async () => {
  const fake = await fixture('recover');
  try {
    const result = await runRelease({ ...configuration(), mode: 'recover' }, {
      spawnSsh: fake.spawnSsh,
      smoke: async () => ({ result: 'pass', phase: 'complete' }),
      timeoutMs: 5000,
    });
    assert.deepEqual(result, { result: 'pass', phase: 'complete', migration: 'applied' });
    const record = JSON.parse(await readFile(fake.record, 'utf8'));
    assert.equal(record.args.at(-1), `sudo -n /opt/mega-staging/deploy.py recover ${digest}`);
    assert.deepEqual(record.lines, [{ result: 'pass', phase: 'complete' }]);
  } finally {
    await rm(fake.directory, { recursive: true, force: true });
  }
});

test('unsafe or malformed SSH and release metadata is rejected before spawning', async () => {
  const config = configuration();
  for (const bad of [
    { host: '-oProxyCommand=evil' },
    { user: 'root;evil' },
    { hostKey: `${hostKey}\nevil.example ssh-ed25519 ZXZpbA==` },
    { digest: 'sha256:bad' },
    { revision: 'bad' },
    { run: 0 },
  ]) {
    const result = await runRelease({ ...config, ...bad }, { spawnSsh: () => { throw new Error('Must not spawn'); } });
    assert.deepEqual(result, { result: 'fail', phase: 'configuration' });
  }
});
