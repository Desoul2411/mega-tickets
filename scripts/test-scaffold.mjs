import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const inputs = [
  '.gitignore',
  '.nvmrc',
  'package.json',
  'pnpm-workspace.yaml',
  'pnpm-lock.yaml',
  'turbo.json',
  'packages/contracts/package.json',
  'packages/contracts/tsconfig.json',
  'packages/contracts/eslint.config.mjs',
  'packages/contracts/src/index.ts',
  'packages/contracts/src/auth.ts',
  'packages/contracts/test/public-entry.test.mjs',
  'packages/contracts/test/auth.test.mjs',
  'scripts/test-scaffold.mjs',
];

function run(cwd, args, expectedSuccess = true) {
  const result = spawnSync('pnpm', args, { cwd, encoding: 'utf8' });
  const output = (result.stdout ?? '') + (result.stderr ?? '');
  assert.ifError(result.error);
  const command = `pnpm ${args.join(' ')}\n${output}`;
  if (expectedSuccess) {
    assert.equal(result.status, 0, command);
  } else {
    assert.notEqual(result.status, 0, command);
    assert.notEqual(result.status, null, command);
  }
  return output;
}

test('AC-1, AC-2 and AC-3: scaffold works in an isolated checkout', async (t) => {
  const fixture = mkdtempSync(join(tmpdir(), 'mega-tickets-scaffold-'));
  try {
    for (const path of inputs) {
      const destination = join(fixture, path);
      mkdirSync(dirname(destination), { recursive: true });
      copyFileSync(join(repository, path), destination);
    }
    const snapshot = new Map(inputs.map((path) => [path, readFileSync(join(fixture, path))]));

    const probe = join(fixture, 'apps', 'workspace-probe');
    mkdirSync(probe, { recursive: true });
    writeFileSync(join(probe, 'package.json'), JSON.stringify({
      name: '@mega/scaffold-workspace-probe',
      version: '0.0.0',
      private: true,
    }));
    const discovery = JSON.parse(run(fixture, [
      '--filter', '@mega/scaffold-workspace-probe', '--fail-if-no-match',
      'list', '--depth', '-1', '--json',
    ]));
    assert.equal(discovery.length, 1);
    assert.equal(discovery[0].name, '@mega/scaffold-workspace-probe');
    rmSync(probe, { recursive: true });
    assert.equal(existsSync(join(fixture, 'node_modules')), false);

    await t.test('AC-1: frozen installation preserves inputs', () => {
      assert.equal(process.versions.node.split('.')[0], '26');
      const manifest = JSON.parse(readFileSync(join(fixture, 'package.json'), 'utf8'));
      const version = run(fixture, ['--version']).trim();
      assert.match(manifest.packageManager, /^pnpm@11\.\d+\.\d+$/);
      assert.equal(manifest.packageManager, `pnpm@${version}`);
      run(fixture, ['install', '--frozen-lockfile']);
      for (const [path, original] of snapshot) {
        assert.deepEqual(readFileSync(join(fixture, path)), original, path);
      }
    });

    await t.test('AC-3: root tasks run after installation', () => {
      for (const task of ['lint', 'test', 'build']) {
        const output = run(fixture, [task]);
        assert.match(output, new RegExp(`@mega/contracts:${task}:`));
        if (task === 'test') {
          assert.match(output, /AC-3: package public entry point can be imported/);
        }
      }
    });

    await t.test('AC-2: workspace discovery and strict package build', () => {
      run(fixture, ['--filter', '@mega/contracts', '--fail-if-no-match', 'build']);
      const config = JSON.parse(run(fixture, [
        '--filter', '@mega/contracts', 'exec', 'tsc', '--showConfig',
      ]));
      assert.equal(config.compilerOptions.strict, true);
      assert.ok(existsSync(join(fixture, 'packages/contracts/dist/index.js')));
      assert.ok(existsSync(join(fixture, 'packages/contracts/dist/index.d.ts')));
    });

    await t.test('AC-3: root test propagates a package failure', () => {
      const marker = 'scaffold-intentional-failure';
      appendFileSync(
        join(fixture, 'packages/contracts/test/public-entry.test.mjs'),
        `\ntest('${marker}', () => assert.fail('${marker}'));\n`,
      );
      assert.match(run(fixture, ['test'], false), new RegExp(marker));
    });
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});
