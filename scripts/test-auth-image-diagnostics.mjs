import assert from 'node:assert/strict';
import { test } from 'node:test';
import { failureMessage } from './auth-image-diagnostics.mjs';

const marker = 'postgresql://x';
test('004 R004: assertion and JSON errors never disclose response content', () => {
  const errors = [];
  try { assert.deepEqual({ status: 503, message: marker }, { status: 503, message: 'Service Unavailable' }); }
  catch (error) { errors.push(error); }
  try { JSON.parse(marker); } catch (error) { errors.push(error); }
  assert.equal(errors.length, 2);
  for (const error of errors) {
    assert.ok(error.message.includes(marker), 'fixture reproduces error carrying marker');
    const output = failureMessage('database outage', error);
    assert.equal(output, 'FAIL: database outage');
    assert.ok(!output.includes(marker));
  }
});

test('004 R004: CLI setup errors use static output and fail nonzero', async () => {
  const { spawnSync } = await import('node:child_process');
  const result = spawnSync(process.execPath, ['scripts/test-auth-image.mjs'], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.equal(result.stderr.trim(), 'FAIL: setup');
  assert.equal(result.stdout, '');
});
