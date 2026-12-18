import { readFile } from 'node:fs/promises';
import { request } from 'node:https';
import { pathToFileURL } from 'node:url';

const REQUEST_TIMEOUT_MS = 5000;
const HEALTH_TIMEOUT_MS = 60000;
const MAX_RESPONSE_BYTES = 65536;

function jsonRequest(base, tls, path, method, body, token) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const headers = {};
    if (payload !== undefined) {
      headers['content-type'] = 'application/json';
      headers['content-length'] = Buffer.byteLength(payload);
    }
    if (token !== undefined) headers.authorization = `Bearer ${token}`;

    const req = request(new URL(path, base), {
      method,
      headers,
      cert: tls.cert,
      key: tls.key,
      rejectUnauthorized: true,
      ...(tls.ca ? { ca: tls.ca } : {}),
      ...(base.hostname === 'localhost' ? { family: 4 } : {}),
    }, (response) => {
      const chunks = [];
      let size = 0;
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_RESPONSE_BYTES) {
          req.destroy(new Error('Response limit exceeded'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => {
        let data;
        try {
          data = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined;
        } catch {
          reject(new Error('Invalid response'));
          return;
        }
        resolve({ status: response.statusCode, data });
      });
      response.on('error', reject);
    });
    const timer = setTimeout(() => req.destroy(new Error('Request deadline exceeded')), REQUEST_TIMEOUT_MS);
    req.on('close', () => clearTimeout(timer));
    req.on('error', reject);
    req.end(payload);
  });
}

async function health(base, tls, path, deadline) {
  while (Date.now() < deadline) {
    try {
      const response = await jsonRequest(base, tls, path, 'GET');
      if (response.status === 200 && response.data?.status === 'ok') return true;
    } catch {
      // A newly started service may not be reachable yet.
    }
    if (Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}

function tokenPair(response, status) {
  return response.status === status
    && typeof response.data?.accessToken === 'string'
    && response.data.accessToken.length > 0
    && typeof response.data?.refreshToken === 'string'
    && response.data.refreshToken.length > 0;
}

export async function runSmoke({ url, cert, key, ca, email, password, bootstrap = false }) {
  let phase = 'liveness';
  try {
    const base = new URL(url);
    if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/'
      || base.search || base.hash || !cert || !key || !email || !password || typeof bootstrap !== 'boolean') {
      return { result: 'fail', phase };
    }
    const tls = { cert, key, ca };
    const healthDeadline = Date.now() + HEALTH_TIMEOUT_MS;
    if (!await health(base, tls, '/health/live', healthDeadline)) return { result: 'fail', phase };
    phase = 'readiness';
    if (!await health(base, tls, '/health/ready', healthDeadline)) return { result: 'fail', phase };

    const credentials = { email, password };
    if (bootstrap) {
      phase = 'bootstrap';
      const registration = await jsonRequest(base, tls, '/auth/register', 'POST', credentials);
      if (registration.status === 201) {
        if (!tokenPair(registration, 201)) return { result: 'fail', phase };
        const logout = await jsonRequest(base, tls, '/auth/logout', 'POST', { refreshToken: registration.data.refreshToken });
        if (logout.status !== 204) return { result: 'fail', phase };
      } else if (registration.status !== 409) {
        return { result: 'fail', phase };
      }
    }

    phase = 'login';
    const login = await jsonRequest(base, tls, '/auth/login', 'POST', credentials);
    if (!tokenPair(login, 200)) return { result: 'fail', phase };

    phase = 'me';
    let accountVerified = false;
    try {
      const account = await jsonRequest(base, tls, '/auth/me', 'GET', undefined, login.data.accessToken);
      accountVerified = account.status === 200 && account.data?.email === email.toLowerCase() && account.data?.role === 'USER'
        && typeof account.data?.id === 'string'
        && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(account.data.id);
    } catch {
      // Revoke the login session even when the account request fails.
    }

    if (accountVerified) phase = 'logout';
    const logout = await jsonRequest(base, tls, '/auth/logout', 'POST', { refreshToken: login.data.refreshToken });
    if (!accountVerified || logout.status !== 204) return { result: 'fail', phase };
    return { result: 'pass', phase: 'complete' };
  } catch {
    return { result: 'fail', phase };
  }
}

async function main() {
  if (process.argv.slice(2).includes('--help')) {
    process.stdout.write('Usage: node scripts/staging-smoke.mjs [--bootstrap]\n');
    process.stdout.write('Set STAGING_URL, STAGING_CLIENT_CERT_FILE, STAGING_CLIENT_KEY_FILE, STAGING_EMAIL and STAGING_PASSWORD. Optional: STAGING_CA_FILE.\n');
    return;
  }
  let result = { result: 'fail', phase: 'liveness' };
  try {
    const args = process.argv.slice(2);
    if (args.some((arg) => arg !== '--bootstrap') || args.length > 1) throw new Error('Invalid arguments');
    const cert = await readFile(process.env.STAGING_CLIENT_CERT_FILE);
    const key = await readFile(process.env.STAGING_CLIENT_KEY_FILE);
    const ca = process.env.STAGING_CA_FILE ? await readFile(process.env.STAGING_CA_FILE) : undefined;
    result = await runSmoke({
      url: process.env.STAGING_URL,
      email: process.env.STAGING_EMAIL,
      password: process.env.STAGING_PASSWORD,
      bootstrap: args.includes('--bootstrap'),
      cert,
      key,
      ca,
    });
  } catch {
    // Only an allowlisted result is emitted.
  }
  process.stdout.write(`${JSON.stringify(result)}\n`);
  if (result.result !== 'pass') process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
