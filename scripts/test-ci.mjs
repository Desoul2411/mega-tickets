import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parse, parseDocument, stringify } from 'yaml';

const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
const nodeMajor = readFileSync('.nvmrc', 'utf8').trim();
function assertPolicy(workflow) {
  assert.equal(workflow.name, 'Baseline CI');
  assert.deepEqual(Object.keys(workflow).sort(), ['concurrency', 'jobs', 'name', 'on', 'permissions']);
  assert.deepEqual(Object.keys(workflow.on).sort(), ['pull_request', 'push']);
  for (const event of ['pull_request', 'push']) {
    assert.deepEqual(workflow.on[event], { branches: ['main'] });
  }
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.equal(workflow.concurrency.group, 'baseline-ci-${{ github.event_name }}-${{ github.event.pull_request.number || github.run_id }}');
  assert.equal(workflow.concurrency['cancel-in-progress'], "${{ github.event_name == 'pull_request' }}");
  assert.deepEqual(Object.keys(workflow.concurrency).sort(), ['cancel-in-progress', 'group']);
  assert.deepEqual(Object.keys(workflow.jobs), ['verify']);
  const job = workflow.jobs.verify;
  assert.equal(job.name, 'Workspace verification');
  assert.equal(job['runs-on'], 'ubuntu-24.04');
  assert.equal(job['timeout-minutes'], 30);
  assert.deepEqual(Object.keys(job).sort(), ['name', 'runs-on', 'steps', 'timeout-minutes']);
  assert.doesNotMatch(JSON.stringify(workflow), /\$\{\{\s*secrets\./i);

  const actions = job.steps.filter((step) => step.uses);
  assert.deepEqual(actions.map((step) => step.uses), [
    'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
    'actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1',
    'pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115',
  ]);
  assert.deepEqual(actions[0].with, { 'persist-credentials': false });
  assert.deepEqual(actions[1].with, { 'node-version-file': '.nvmrc', 'package-manager-cache': false });
  assert.deepEqual(actions[2].with, { cache: false });
  for (const step of job.steps) {
    // Restrict keys so conditions, failure suppression and injected environments cannot mask checks.
    const allowed = step.uses ? ['name', 'uses', 'with'] : ['name', 'run'];
    assert.deepEqual(Object.keys(step).sort(), allowed.sort());
    assert.equal(typeof step.name, 'string');
  }
  assert.deepEqual(job.steps.slice(0, 3), actions);
  const commands = job.steps.slice(3).map((step) => step.run);
  assert.deepEqual(commands, [
    'node --version\npnpm --version\n',
    'pnpm install --frozen-lockfile',
    "git diff --exit-code -- package.json ':(glob)**/package.json' pnpm-lock.yaml pnpm-workspace.yaml",
    'node --test scripts/test-ci.mjs',
    'pnpm lint',
    'pnpm build',
    'TURBO_FORCE=true pnpm test',
    "docker info --format '{{.ServerVersion}}'",
    'pnpm --filter @mega/auth-service test:e2e',
  ]);
}

const document = parseDocument(readFileSync('.github/workflows/ci.yml', 'utf8'));

test('AC-1, AC-3 and AC-5: workflow enforces security and execution policy', () => {
  assert.deepEqual(document.errors, []);
  assertPolicy(document.toJS());
});

test('AC-1 and AC-5: policy rejects unsafe changes and missing integration tests', () => {
  const original = document.toJS();
  const mutations = [
    (workflow) => { workflow.permissions.contents = 'write'; },
    (workflow) => { workflow.on.pull_request.paths = ['apps/**']; },
    (workflow) => { workflow.jobs.verify.steps[4]['continue-on-error'] = true; },
    (workflow) => { workflow.jobs.verify.steps.at(-1).run = 'echo skipped'; },
    (workflow) => { workflow.jobs.verify.steps[4].run = 'echo ${{ secrets.TOKEN }}'; },
  ];
  for (const mutate of mutations) {
    const changed = structuredClone(original);
    mutate(changed);
    assert.throws(() => assertPolicy(changed));
  }
});

test('AC-2: running Node and pnpm match the repository toolchain', () => {
  assert.equal(process.versions.node.split('.')[0], nodeMajor);
  assert.equal(`pnpm@${execFileSync('pnpm', ['--version'], { encoding: 'utf8' }).trim()}`, manifest.packageManager);
});

test('AC-2: frozen installation rejects an inconsistent manifest', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mega-ci-policy-'));
  try {
    const lockfile = parse(readFileSync('pnpm-lock.yaml', 'utf8'));
    writeFileSync(join(dir, 'pnpm-lock.yaml'), stringify({ lockfileVersion: lockfile.lockfileVersion, settings: lockfile.settings, importers: { '.': {} } }));
    const fixture = { name: 'ci-lock-mismatch', private: true, packageManager: manifest.packageManager };
    writeFileSync(join(dir, 'package.json'), JSON.stringify(fixture, null, 2));
    const baseline = spawnSync('pnpm', ['install', '--offline', '--frozen-lockfile', '--ignore-scripts'], { cwd: dir, encoding: 'utf8' });
    assert.equal(baseline.error, undefined);
    assert.equal(baseline.status, 0, baseline.stdout + baseline.stderr);
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ ...fixture, devDependencies: { yaml: '2.9.1' } }, null, 2));
    const result = spawnSync('pnpm', ['install', '--offline', '--frozen-lockfile', '--ignore-scripts'], { cwd: dir, encoding: 'utf8' });
    assert.equal(result.error, undefined);
    assert.notEqual(result.status, 0);
    assert.match(result.stdout + result.stderr, /ERR_PNPM_OUTDATED_LOCKFILE/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
