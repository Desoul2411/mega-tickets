import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parse, parseDocument, stringify } from 'yaml';

const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
const nodeMajor = readFileSync('.nvmrc', 'utf8').trim();
const document = parseDocument(readFileSync('.github/workflows/ci.yml', 'utf8'));
const step = (job, pattern) => {
  const found = job.steps.filter((item) => pattern.test(item.run ?? item.uses ?? ''));
  assert.equal(found.length, 1, `expected one step matching ${pattern}`);
  return found[0];
};
const requireRun = (job, pattern) => {
  const found = step(job, pattern);
  assert.ok(!found.if && !found['continue-on-error'], 'required check must run and fail normally');
  return found;
};
function assertPolicy(workflow) {
  assert.deepEqual(Object.keys(workflow.on).sort(), ['pull_request', 'push']);
  for (const event of ['pull_request', 'push']) {
    assert.deepEqual(workflow.on[event].branches, ['main']);
    assert.ok(!workflow.on[event].paths && !workflow.on[event]['paths-ignore']);
  }
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  const { verify, image, publish, 'validate-staging': validate, 'deploy-staging': deploy } = workflow.jobs;
  assert.ok(verify && image && publish && validate && deploy);
  for (const job of [verify, image]) {
    assert.ok(!job.if && !job['continue-on-error']);
  }
  for (const [name, job] of Object.entries(workflow.jobs)) {
    if (name === 'publish') continue;
    assert.ok(!job['continue-on-error']);
    const permissions = job.permissions ?? workflow.permissions;
    assert.ok(permissions && typeof permissions === 'object');
    assert.ok(Object.values(permissions).every((permission) => permission === 'read' || permission === 'none'));
    if (name !== 'deploy-staging') assert.doesNotMatch(JSON.stringify(job), /\$\{\{\s*secrets\./i);
  }
  for (const job of Object.values(workflow.jobs)) {
    for (const item of job.steps) {
      assert.ok(!item['continue-on-error'], 'steps cannot suppress failure');
      assert.doesNotMatch(item.run ?? '', /\|\|\s*true|set\s+\+e|\balways\(\)/);
    }
  }
  for (const command of [/pnpm install --frozen-lockfile/, /pnpm lint/, /pnpm build/,
    /TURBO_FORCE=true pnpm test/, /pnpm --filter @mega\/auth-service test:e2e/,
    /node --test scripts\/test-ci\.mjs.*scripts\/test-auth-image-audit\.mjs.*scripts\/test-auth-image-diagnostics\.mjs/]) requireRun(verify, command);
  assert.equal(image.needs, 'verify');
  assert.equal(publish.needs, 'image');
  assert.equal(publish.if, "github.event_name == 'push' && github.ref == 'refs/heads/main' && github.repository == 'Desoul2411/mega-tickets'");
  assert.deepEqual(publish.permissions, { contents: 'read', packages: 'write' });
  assert.match(publish.concurrency.group, /\$\{\{\s*github\.sha\s*\}\}/);
  assert.equal(publish.concurrency['cancel-in-progress'], false);
  assert.doesNotMatch(JSON.stringify(publish.env ?? {}), /\$\{\{\s*runner\./);

  const build = requireRun(image, /docker buildx build/);
  const smoke = requireRun(image, /node scripts\/test-auth-image\.mjs/);
  const staging = requireRun(image, /node --test scripts\/test-staging-compose\.mjs/);
  const archive = step(image, /docker save/);
  assert.ok(build.id && archive.id);
  assert.ok(image.steps.indexOf(build) < image.steps.indexOf(smoke) && image.steps.indexOf(smoke) < image.steps.indexOf(staging) && image.steps.indexOf(staging) < image.steps.indexOf(archive));
  assert.equal(image.steps.filter((item) => /docker buildx build/.test(item.run ?? '')).length, 1);
  assert.match(build.run, /docker image inspect[^\n]*\{\{\.Id\}\}/);
  assert.match(build.run, /imageId=\$image_id/);
  const selected = `\${{ steps.${build.id}.outputs.imageId }}`;
  assert.equal(smoke.env?.SMOKED_IMAGE_ID, selected);
  assert.equal(staging.env?.STAGING_TEST_IMAGE, selected);
  assert.match(smoke.run, /test-auth-image\.mjs "\$SMOKED_IMAGE_ID"/);
  assert.equal(archive.env?.SMOKED_IMAGE_ID, selected);
  const saveAt = archive.run.indexOf('docker save');
  const comparisons = [...archive.run.matchAll(/test [^\n]*docker image inspect[^\n]*= "\$SMOKED_IMAGE_ID"/g)].map((match) => match.index);
  assert.ok(comparisons.some((index) => index < saveAt) && comparisons.some((index) => index > saveAt));
  assert.match(archive.run, /sha256sum/);
  assert.equal(archive.if, "github.event_name == 'push' && github.ref == 'refs/heads/main'");
  for (const key of ['artifactName', 'checksum', 'imageRef', 'revision']) {
    assert.equal(image.outputs[key], `\${{ steps.${archive.id}.outputs.${key} }}`);
  }
  const upload = step(image, /^actions\/upload-artifact@/);
  assert.equal(upload.if, archive.if);
  assert.equal(upload.with.name, `\${{ steps.${archive.id}.outputs.artifactName }}`);
  assert.equal(upload.with['if-no-files-found'], 'error');
  const download = step(publish, /^actions\/download-artifact@/);
  assert.equal(download.with.name, '${{ needs.image.outputs.artifactName }}');
  assert.ok(!download.with['run-id'] && !download.with.repository && !download.with['github-token']);
  const load = requireRun(publish, /docker load/);
  assert.match(load.run, /sha256sum[^\n]*EXPECTED_CHECKSUM/);
  assert.ok(load.run.indexOf('sha256sum') < load.run.indexOf('docker load'));
  assert.match(load.run, /linux\/amd64/); assert.match(load.run, /org\.opencontainers\.image\.revision/);
  assert.match(load.run, /org\.opencontainers\.image\.source/);
  for (const [variable, output] of Object.entries({ EXPECTED_CHECKSUM: 'checksum', EXPECTED_IMAGE: 'imageRef', EXPECTED_REVISION: 'revision' })) {
    assert.equal(load.env[variable], `\${{ needs.image.outputs.${output} }}`);
  }
  const publishStep = requireRun(publish, /docker push/);
  assert.match(publishStep.env.DOCKER_CONFIG, /\$\{\{\s*runner\.temp\s*\}\}/);
  assert.equal(publishStep.env.GITHUB_TOKEN, '${{ secrets.GITHUB_TOKEN }}');
  assert.equal(publishStep.env.EXPECTED_IMAGE, '${{ needs.image.outputs.imageRef }}');
  assert.match(publishStep.run, /docker tag "\$EXPECTED_IMAGE" "\$release"/);
  assert.match(publishStep.run, /docker push "\$release"/);
  assert.match(publishStep.run, /imagetools inspect "\$release"/);
  assert.match(publishStep.run, /\^sha256:\[0-9a-f\]\{64\}\$/);
  assert.match(publishStep.run, /GITHUB_STEP_SUMMARY/);
  assert.equal(publish.outputs.digest, `\${{ steps.${publishStep.id}.outputs.digest }}`);
  assert.equal(publish.outputs.revision, '${{ needs.image.outputs.revision }}');
  assert.ok(publish.steps.indexOf(download) < publish.steps.indexOf(load) && publish.steps.indexOf(load) < publish.steps.indexOf(publishStep));
  assert.ok(!publish.steps.some((item) => /docker\s+(?:build(?:\s|$)|buildx\s+build)/.test(item.run ?? '')));

  for (const command of [/python3 scripts\/test-staging-deploy\.py/,
    /node --test scripts\/test-staging-release\.mjs scripts\/test-staging-backup\.mjs/,
    /apt-get install.*\bage\b/]) requireRun(verify, command);
  const guard = "github.event_name == 'push' && github.ref == 'refs/heads/main' && github.repository == 'Desoul2411/mega-tickets'";
  assert.deepEqual(validate.needs, ['image', 'publish']);
  assert.equal(validate.if, guard);
  assert.equal(deploy.needs, 'validate-staging');
  assert.equal(deploy.if, `${guard} && needs.validate-staging.result == 'success'`);
  assert.equal(deploy.environment, 'staging');
  assert.doesNotMatch(JSON.stringify(deploy.env ?? {}), /\$\{\{\s*secrets\./i);
  assert.equal(deploy.concurrency.group, 'mega-staging-deploy');
  assert.equal(deploy.concurrency['cancel-in-progress'], false);
  assert.equal(deploy['timeout-minutes'], 25);
  const validator = requireRun(validate, /PUBLISHED_DIGEST/);
  assert.equal(validator.env.PUBLISHED_DIGEST, '${{ needs.publish.outputs.digest }}');
  assert.equal(validator.env.PUBLISHED_REVISION, '${{ needs.publish.outputs.revision }}');
  assert.equal(validator.env.IMAGE_RESULT, '${{ needs.image.result }}');
  assert.equal(validator.env.PUBLISH_RESULT, '${{ needs.publish.result }}');
  assert.equal(validate.outputs.digest, '${{ steps.validate.outputs.digest }}');
  assert.equal(validate.outputs.revision, '${{ steps.validate.outputs.revision }}');
  const checkout = step(deploy, /^actions\/checkout@/);
  assert.match(checkout.uses, /^actions\/checkout@[0-9a-f]{40}$/);
  assert.equal(checkout.with.ref, '${{ needs.validate-staging.outputs.revision }}');
  assert.equal(checkout.with['persist-credentials'], false);
  assert.match(step(deploy, /^actions\/setup-node@/).uses, /^actions\/setup-node@[0-9a-f]{40}$/);
  const release = requireRun(deploy, /node scripts\/staging-release\.mjs/);
  assert.equal(release.env.STAGING_IMAGE_DIGEST, '${{ needs.validate-staging.outputs.digest }}');
  assert.equal(release.env.STAGING_REVISION, '${{ needs.validate-staging.outputs.revision }}');
  assert.match(release.run, /umask 077/);
  assert.match(release.run, /trap .*EXIT/);
  assert.ok(deploy.steps.every((item) => item === release || !/\$\{\{\s*secrets\./i.test(JSON.stringify(item))));
  assert.ok(Object.entries(workflow.jobs).every(([name, job]) => name === 'deploy-staging' || !job.environment));
  assert.equal(step(deploy, /staging-result\.json/).id, 'deploy');
}

test('004 R005: policy accepts benign name, order and independent-step edits', () => {
  const workflow = structuredClone(document.toJS());
  workflow.name = 'Renamed workflow';
  for (const job of Object.values(workflow.jobs)) {
    job.name = 'Renamed job';
    for (const item of job.steps) item.name = 'Renamed step';
  }
  const steps = workflow.jobs.verify.steps;
  const index = steps.findIndex((item) => /docker info/.test(item.run ?? ''));
  const [independent] = steps.splice(index, 1);
  steps.push({ name: 'Additional note', run: 'echo ready' }, independent);
  assertPolicy(workflow);
});

test('004 R005: additional jobs cannot obtain PR write access', () => {
  const workflow = structuredClone(document.toJS());
  workflow.jobs.report = { permissions: { contents: 'read', packages: 'write' }, steps: [{ run: 'echo report' }] };
  assert.throws(() => assertPolicy(workflow));
  workflow.jobs.report.permissions.packages = 'read';
  workflow.jobs.report.if = "github.event_name == 'pull_request'";
  assert.doesNotThrow(() => assertPolicy(workflow));
});

test('004 AC-6 and AC-7: workflow enforces release policy', () => {
  assert.deepEqual(document.errors, []);
  assertPolicy(document.toJS());
});

test('004: policy rejects representative unsafe mutations', () => {
  const changes = [
    (w) => { w.on.pull_request_target = {}; },
    (w) => { w.jobs.image.permissions.packages = 'write'; },
    (w) => { w.jobs.verify.steps.find((s) => /pnpm lint/.test(s.run ?? '')).if = 'false'; },
    (w) => { w.jobs.image.needs = 'other'; },
    (w) => { w.jobs.publish.if = "github.event_name == 'pull_request'"; },
    (w) => { w.jobs.publish.needs = 'verify'; },
    (w) => { w.jobs.publish.env = { DOCKER_CONFIG: '${{ runner.temp }}/config' }; },
    (w) => { w.jobs.image.steps.find((s) => /test-auth-image/.test(s.run ?? '')).run = 'node scripts/test-auth-image.mjs "mega-auth:$GITHUB_SHA"'; },
    (w) => { w.jobs.image.steps.find((s) => /docker buildx build/.test(s.run ?? '')).run = 'docker buildx build'; },
    (w) => { w.jobs.image.steps.find((s) => /docker save/.test(s.run ?? '')).run = w.jobs.image.steps.find((s) => /docker save/.test(s.run ?? '')).run.replace(' = "$SMOKED_IMAGE_ID"', ' = "$SMOKED_IMAGE_ID" || true'); },
    (w) => { w.jobs.publish.steps.find((s) => /download-artifact/.test(s.uses ?? '')).with['run-id'] = '123'; },
    (w) => { w.jobs.publish.steps.find((s) => /docker load/.test(s.run ?? '')).run = 'docker load'; },
    (w) => { const s = w.jobs.publish.steps.find((item) => /docker push/.test(item.run ?? '')); s.run = s.run.replace('docker tag "$EXPECTED_IMAGE"', 'docker tag "other"'); },
    (w) => { const s = w.jobs.publish.steps.find((item) => /docker push/.test(item.run ?? '')); s.run = s.run.replace('^sha256:[0-9a-f]{64}$', '.*'); },

    (w) => { w.jobs.publish.steps.find((s) => /docker push/.test(s.run ?? ''))['continue-on-error'] = true; },
  ];
  for (const change of changes) {
    const workflow = structuredClone(document.toJS());
    change(workflow);
    assert.throws(() => assertPolicy(workflow));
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

test('004 R006: publication step rejects missing digest or failed push', () => {
  const publication = step(document.toJS().jobs.publish, /docker push/);
  const dir = mkdtempSync(join(tmpdir(), 'mega-publish-test-'));
  try {
    const docker = join(dir, 'docker');
    writeFileSync(docker, `#!/bin/sh
case "$1" in
  login|tag) exit 0 ;;
  push) [ "$FAKE_RESULT" != pushfail ] ;;
  buildx) case "$FAKE_RESULT" in good) printf 'sha256:%064d\\n' 0 ;; invalid) printf 'invalid\\n' ;; empty) exit 0 ;; *) exit 1 ;; esac ;;
  *) exit 1 ;;
esac
`);
    chmodSync(docker, 0o755);
    for (const scenario of ['good', 'empty', 'invalid', 'digestfail', 'pushfail']) {
      const output = join(dir, `output-${scenario}`);
      const summary = join(dir, `summary-${scenario}`);
      const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, FAKE_RESULT: scenario,
        DOCKER_CONFIG: join(dir, 'config'), GITHUB_TOKEN: 'synthetic', GITHUB_ACTOR: 'fixture',
        EXPECTED_IMAGE: 'mega-auth:fixture', GITHUB_SHA: 'a'.repeat(40), GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary };
      const result = spawnSync('bash', ['-eo', 'pipefail', '-c', publication.run], { env, encoding: 'utf8' });
      if (scenario === 'good') {
        assert.equal(result.status, 0);
        assert.match(readFileSync(output, 'utf8'), /^digest=sha256:[0-9a-f]{64}\n$/);
        assert.match(readFileSync(summary, 'utf8'), /Pull by digest: ghcr\.io\/desoul2411\/mega-tickets\/auth-service@sha256:/);
      } else {
        assert.notEqual(result.status, 0, `${scenario}: ${result.stdout} ${result.stderr}`);
        assert.ok(!existsSync(summary) || !readFileSync(summary, 'utf8'));
        assert.ok(!existsSync(output) || !readFileSync(output, 'utf8'));
      }
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('005 AC-2: validator rejects untrusted or incomplete release inputs', () => {
  const validator = step(document.toJS().jobs['validate-staging'], /PUBLISHED_DIGEST/);
  const directory = mkdtempSync(join(tmpdir(), 'mega-staging-validator-'));
  try {
    const output = join(directory, 'output');
    const sha = 'a'.repeat(40);
    const digest = `sha256:${'b'.repeat(64)}`;
    const good = {
      EVENT_NAME: 'push', EVENT_REF: 'refs/heads/main', EVENT_REPOSITORY: 'Desoul2411/mega-tickets',
      EVENT_REVISION: sha, IMAGE_RESULT: 'success', PUBLISH_RESULT: 'success',
      PUBLISHED_DIGEST: digest, PUBLISHED_REVISION: sha, GITHUB_OUTPUT: output,
    };
    const execute = (changes = {}) => spawnSync('bash', ['-eo', 'pipefail', '-c', validator.run], {
      env: { ...process.env, ...good, ...changes }, encoding: 'utf8',
    });
    assert.equal(execute().status, 0);
    assert.equal(readFileSync(output, 'utf8'), `digest=${digest}\nrevision=${sha}\n`);
    for (const changes of [
      { EVENT_NAME: 'pull_request' }, { EVENT_REF: 'refs/heads/feature' },
      { EVENT_REPOSITORY: 'fork/mega-tickets' }, { IMAGE_RESULT: 'failure' },
      { PUBLISH_RESULT: 'failure' }, { PUBLISHED_DIGEST: '' },
      { PUBLISHED_DIGEST: 'sha256:invalid' }, { PUBLISHED_REVISION: 'b'.repeat(40) },
    ]) {
      writeFileSync(output, '');
      assert.notEqual(execute(changes).status, 0, JSON.stringify(changes));
      assert.equal(readFileSync(output, 'utf8'), '');
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('005 AC-2: staging policy rejects missing gates and secret exposure', () => {
  const changes = [
    (w) => { w.jobs['validate-staging'].if = "github.event_name == 'pull_request'"; },
    (w) => { w.jobs['validate-staging'].needs = ['image']; },
    (w) => { w.jobs['deploy-staging'].needs = 'publish'; },
    (w) => { w.jobs['deploy-staging'].environment = 'production'; },
    (w) => { w.jobs['deploy-staging'].if = "github.event_name == 'pull_request'"; },
    (w) => { w.jobs['deploy-staging'].concurrency['cancel-in-progress'] = true; },
    (w) => { w.jobs['deploy-staging'].steps.find((s) => s.id === 'deploy').env.STAGING_IMAGE_DIGEST = '${{ needs.publish.outputs.digest }}'; },
    (w) => { w.jobs['validate-staging'].steps[0].env.STAGING_PASSWORD = '${{ secrets.STAGING_PASSWORD }}'; },
  ];
  for (const change of changes) {
    const workflow = structuredClone(document.toJS());
    change(workflow);
    assert.throws(() => assertPolicy(workflow));
  }
});
