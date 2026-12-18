import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runSmoke } from './staging-smoke.mjs';

const DIGEST = /^sha256:[0-9a-f]{64}$/;
const REVISION = /^[0-9a-f]{40}$/;
const SSH_HOST = /^(?=.{1,253}$)[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?$/;
const SSH_USER = /^[a-z_][a-z0-9_-]{0,31}$/;
const PHASES = new Set(['liveness', 'readiness', 'bootstrap', 'login', 'me', 'logout']);
const HOST_FAILURES = new Set([
  'config_mismatch', 'conflicting_release', 'database_not_ready', 'docker_failed', 'docker_output_invalid',
  'docker_unavailable', 'image_mismatch', 'input_closed', 'input_timeout', 'invalid_command',
  'invalid_container', 'invalid_digest', 'invalid_image', 'invalid_request', 'invalid_smoke_ack',
  'invalid_state', 'lock_timeout', 'migration_failed', 'migration_pending',
  'migration_requires_inspection', 'migration_unknown', 'root_required', 'stale_release',
  'unknown_recovery', 'internal_error',
]);
const MAX_LINE_BYTES = 4096;
const SESSION_TIMEOUT_MS = 24 * 60 * 1000;

export async function stagingConfigHash(directory = resolve('infra/staging')) {
  const hash = createHash('sha256');
  for (const name of ['deploy.py', 'compose.yaml', 'Caddyfile']) {
    const content = await readFile(join(directory, name));
    const length = Buffer.alloc(8);
    length.writeBigUInt64BE(BigInt(content.length));
    hash.update(name).update(Buffer.from([0])).update(length).update(content);
  }
  return `sha256:${hash.digest('hex')}`;
}

function validateHostKey(host, hostKey) {
  if (typeof hostKey !== 'string' || hostKey.includes('\n') || hostKey.includes('\r')) return false;
  const parts = hostKey.trim().split(/\s+/);
  if (parts.length !== 3 || parts[0] !== host || !/^ssh-(ed25519|rsa)$/.test(parts[1])) return false;
  const decoded = Buffer.from(parts[2], 'base64');
  return decoded.length > 0 && decoded.toString('base64') === parts[2];
}

function validateInputs(config) {
  if (!SSH_HOST.test(config.host ?? '') || !SSH_USER.test(config.user ?? '')
    || !validateHostKey(config.host, config.hostKey) || !config.identity
    || !DIGEST.test(config.digest ?? '')) return false;
  if (config.mode === 'recover') return true;
  return config.mode === 'deploy' && REVISION.test(config.revision ?? '')
    && DIGEST.test(config.configHash ?? '') && Number.isSafeInteger(config.run) && config.run > 0
    && Number.isSafeInteger(config.attempt) && config.attempt > 0;
}

function sshArguments(config, identityPath, knownHostsPath) {
  const args = [
    '-F', '/dev/null',
    '-i', identityPath,
    '-o', 'IdentitiesOnly=yes',
    '-o', 'IdentityAgent=none',
    '-o', 'BatchMode=yes',
    '-o', 'StrictHostKeyChecking=yes',
    '-o', `UserKnownHostsFile=${knownHostsPath}`,
    '-o', 'GlobalKnownHostsFile=/dev/null',
    '-o', 'ClearAllForwardings=yes',
    '-o', 'ForwardAgent=no',
    '-o', 'RequestTTY=no',
    '-o', 'ControlMaster=no',
    '-o', 'ControlPath=none',
    '-o', 'PermitLocalCommand=no',
    '-o', 'ProxyCommand=none',
    '-o', 'ProxyJump=none',
    '-o', 'CanonicalizeHostname=no',
    '-o', 'ConnectTimeout=20',
    '-o', 'LogLevel=ERROR',
    '-l', config.user,
    config.host,
  ];
  if (config.mode === 'recover') {
    args.push(`sudo -n /opt/mega-staging/deploy.py recover ${config.digest}`);
  }
  return args;
}

function exchange(child, config, smoke, timeoutMs) {
  return new Promise((resolveResult) => {
    let state = 'ready';
    let buffer = Buffer.alloc(0);
    let migration;
    let finished = false;
    let failedPhase = 'ssh';
    const resultFailure = () => ({ result: 'fail', phase: failedPhase, ...(migration ? { migration } : {}) });
    const removeSignals = () => {
      process.removeListener('SIGINT', fail);
      process.removeListener('SIGTERM', fail);
    };
    const fail = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      removeSignals();
      child.kill('SIGKILL');
      resolveResult(resultFailure());
    };
    const timer = setTimeout(fail, timeoutMs);
    process.once('SIGINT', fail);
    process.once('SIGTERM', fail);
    child.on('error', fail);
    child.stdin.on('error', fail);
    child.stdout.on('error', fail);
    child.stdout.on('data', (chunk) => {
      if (finished) return;
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length > MAX_LINE_BYTES) return fail();
      let end = buffer.indexOf(10);
      while (end !== -1) {
        const line = buffer.subarray(0, end).toString('utf8');
        buffer = buffer.subarray(end + 1);
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          return fail();
        }
        if (state === 'ready' && message && Object.keys(message).join(',') === 'phase'
          && HOST_FAILURES.has(message.phase)) {
          failedPhase = message.phase;
          state = 'host_failed';
        } else if (state === 'ready') {
          if (!message || Object.keys(message).sort().join(',') !== 'bootstrap,migration,phase'
            || message.phase !== 'ready_for_smoke' || typeof message.bootstrap !== 'boolean'
            || !['applied', 'skipped'].includes(message.migration)
            || (config.mode === 'recover' && message.bootstrap)) return fail();
          migration = message.migration;
          state = 'smoke';
          Promise.resolve().then(() => smoke({ ...config.smoke, bootstrap: message.bootstrap })).then((result) => {
            if (finished) return;
            if (!result || !((result.result === 'pass' && result.phase === 'complete')
              || (result.result === 'fail' && PHASES.has(result.phase)))) return fail();
            failedPhase = result.result === 'fail' ? result.phase : 'ssh_confirmation';
            state = result.result === 'pass' ? 'verified' : 'smoke_failed';
            child.stdin.end(`${JSON.stringify({ result: result.result, phase: result.phase })}\n`);
          }).catch(fail);
        } else if (state === 'verified' && message && Object.keys(message).join(',') === 'phase'
          && message.phase === 'verified') {
          state = 'complete';
        } else if (state === 'verified' && message && Object.keys(message).join(',') === 'phase'
          && HOST_FAILURES.has(message.phase)) {
          failedPhase = message.phase;
          state = 'host_failed';
        } else if (state === 'smoke_failed' && message && Object.keys(message).join(',') === 'phase'
          && message.phase === `smoke_${failedPhase}`) {
          state = 'host_failed';
        } else {
          return fail();
        }
        end = buffer.indexOf(10);
      }
    });
    child.on('close', (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      removeSignals();
      if (code === 0 && state === 'complete' && buffer.length === 0) {
        resolveResult({ result: 'pass', phase: 'complete', migration });
      } else {
        resolveResult(resultFailure());
      }
    });
    if (config.mode === 'deploy') {
      child.stdin.write(`${JSON.stringify({
        version: 1,
        run: config.run,
        attempt: config.attempt,
        revision: config.revision,
        digest: config.digest,
        config_hash: config.configHash,
      })}\n`);
    }
  });
}

export async function runRelease(config, dependencies = {}) {
  if (!validateInputs(config)) return { result: 'fail', phase: 'configuration' };
  let directory;
  let result;
  try {
    directory = await mkdtemp(join(tmpdir(), 'mega-staging-ssh-'));
    const identityPath = join(directory, 'identity');
    const knownHostsPath = join(directory, 'known_hosts');
    await writeFile(identityPath, config.identity, { mode: 0o600 });
    await writeFile(knownHostsPath, `${config.hostKey}\n`, { mode: 0o600 });
    const args = sshArguments(config, identityPath, knownHostsPath);
    const spawnSsh = dependencies.spawnSsh ?? ((sshArgs) => spawn('/usr/bin/ssh', sshArgs, {
      stdio: ['pipe', 'pipe', 'ignore'],
      env: { PATH: '/usr/bin:/bin' },
    }));
    const child = spawnSsh(args);
    result = await exchange(child, config, dependencies.smoke ?? runSmoke, dependencies.timeoutMs ?? SESSION_TIMEOUT_MS);
  } catch {
    result = { result: 'fail', phase: 'configuration' };
  } finally {
    if (directory) {
      try {
        await rm(directory, { recursive: true, force: true });
      } catch {
        result = { result: 'fail', phase: 'cleanup' };
      }
    }
  }
  return result;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--help') {
    process.stdout.write('Usage: node scripts/staging-release.mjs [recover <sha256:digest>]\n');
    process.stdout.write('Set STAGING_SSH_HOST, STAGING_SSH_USER, STAGING_SSH_KEY_FILE, STAGING_SSH_HOST_KEY, STAGING_URL, STAGING_CLIENT_CERT_FILE, STAGING_CLIENT_KEY_FILE, STAGING_EMAIL and STAGING_PASSWORD. Optional: STAGING_CA_FILE. Deploy also requires STAGING_IMAGE_DIGEST, GITHUB_SHA, GITHUB_RUN_NUMBER and GITHUB_RUN_ATTEMPT.\n');
    return;
  }
  let result = { result: 'fail', phase: 'configuration' };
  try {
    if (args.length !== 0 && !(args.length === 2 && args[0] === 'recover')) throw new Error('Invalid arguments');
    const mode = args.length === 0 ? 'deploy' : 'recover';
    const identity = await readFile(process.env.STAGING_SSH_KEY_FILE);
    const cert = await readFile(process.env.STAGING_CLIENT_CERT_FILE);
    const key = await readFile(process.env.STAGING_CLIENT_KEY_FILE);
    const ca = process.env.STAGING_CA_FILE ? await readFile(process.env.STAGING_CA_FILE) : undefined;
    result = await runRelease({
      mode,
      host: process.env.STAGING_SSH_HOST,
      user: process.env.STAGING_SSH_USER,
      hostKey: process.env.STAGING_SSH_HOST_KEY,
      identity,
      digest: mode === 'deploy' ? process.env.STAGING_IMAGE_DIGEST : args[1],
      revision: process.env.GITHUB_SHA,
      run: Number(process.env.GITHUB_RUN_NUMBER),
      attempt: Number(process.env.GITHUB_RUN_ATTEMPT),
      configHash: mode === 'deploy' ? await stagingConfigHash() : undefined,
      smoke: { url: process.env.STAGING_URL, email: process.env.STAGING_EMAIL, password: process.env.STAGING_PASSWORD, cert, key, ca },
    });
  } catch {
    // The command emits only allowlisted result fields.
  }
  process.stdout.write(`${JSON.stringify(result)}\n`);
  if (result.result !== 'pass') process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
