import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { listTarLayer } from './auth-image-audit.mjs';

async function fixture(compressed, forbidden) {
  const dir = await mkdtemp(join(tmpdir(), 'auth-audit-test-'));
  const source = join(dir, 'source');
  await mkdir(source);
  await writeFile(join(source, forbidden ? '.env.synthetic' : 'safe.txt'), 'synthetic fixture');
  const raw = join(dir, 'raw.tar');
  execFileSync('tar', ['-cf', raw, '-C', source, '.']);
  const layer = join(dir, 'layer');
  const bytes = await readFile(raw);
  await writeFile(layer, compressed ? gzipSync(bytes) : bytes);
  const outer = join(dir, 'image.tar');
  execFileSync('tar', ['-cf', outer, '-C', dir, 'layer']);
  return { dir, outer };
}
for (const compressed of [false, true]) {
  test(`004 R003: audits ${compressed ? 'gzip' : 'raw'} layer`, async () => {
    const f = await fixture(compressed, false);
    try { await listTarLayer(f.outer, 'layer'); } finally { await rm(f.dir, { recursive: true, force: true }); }
  });
}
test('004 R003: rejects forbidden path inside gzip layer', async () => {
  const f = await fixture(true, true);
  try { await assert.rejects(listTarLayer(f.outer, 'layer'), /layer audit failed/); }
  finally { await rm(f.dir, { recursive: true, force: true }); }
});
