import { spawn } from 'node:child_process';
import { mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

function runTar(args, { outputFd, inspectLines } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('tar', args, { stdio: ['ignore', outputFd ?? 'pipe', 'ignore'] });
    let bad = false;
    let timedOut = false;
    if (inspectLines) {
      const lines = createInterface({ input: child.stdout });
      lines.on('line', (line) => {
        const path = line.replace(/^\.\//, '');
        if (path.includes('t003-canary') || /(^|\/)\.env[^/]*(\/|$)/.test(path)
          || /(^|\/)\.git(\/|$)/.test(path) || /(^|\/)\.test-dist(\/|$)/.test(path)) bad = true;
      });
    }
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, 120000);
    child.on('error', () => { clearTimeout(timer); reject(new Error('layer audit failed')); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 || bad || timedOut) reject(new Error('layer audit failed'));
      else resolve();
    });
  });
}

export async function listTarLayer(archive, layer) {
  const dir = await mkdtemp(join(tmpdir(), 'auth-layer-audit-'));
  const path = join(dir, 'layer');
  try {
    const file = await open(path, 'wx');
    try { await runTar(['-xOf', archive, layer], { outputFd: file.fd }); }
    finally { await file.close(); }
    // GNU tar detects compression from a seekable file, unlike a stdin pipe.
    await runTar(['-tf', path], { inspectLines: true });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
