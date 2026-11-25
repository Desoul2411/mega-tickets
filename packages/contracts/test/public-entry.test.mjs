import assert from 'node:assert/strict';
import { test } from 'node:test';

test('AC-3: package public entry point can be imported', async () => {
  const contracts = await import('@mega/contracts');

  assert.equal(typeof contracts, 'object');
});
