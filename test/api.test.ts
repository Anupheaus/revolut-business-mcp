import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { RevolutApiClient, RevolutApiError, safeOperationalError } from '../src/api.js';
import { TokenManager } from '../src/auth.js';
import type { RevolutConfig } from '../src/config.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const config: RevolutConfig = { environment: 'sandbox', baseUrl: 'https://sandbox-b2b.revolut.com/api/1.0', clientId: 'client', jwtIss: 'example.test', privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), refreshToken: 'refresh', httpTimeoutMs: 15_000 };
const response = (body: string, status = 200, headers?: Record<string, string>) => new Response(body, { status, headers });

test('lists and gets transactions through authenticated HTTP', async () => {
  const requests: string[] = [];
  const token = new TokenManager(config, async () => response(JSON.stringify({ access_token: 'access', expires_in: 2400 })));
  const api = new RevolutApiClient(config, token, async (input, init) => { requests.push(`${input}`); assert.equal((init?.headers as Record<string, string>).authorization, 'Bearer access'); return response(JSON.stringify({ id: '1', legs: [] })); });
  assert.deepEqual(await api.listTransactions({ count: 2, type: 'transfer' }), { id: '1', legs: [] });
  assert.deepEqual(await api.getTransaction({ id: 'request/value', id_type: 'request_id' }), { id: '1', legs: [] });
  assert.equal(requests[0], 'https://sandbox-b2b.revolut.com/api/1.0/transactions?count=2&type=transfer');
  assert.equal(requests[1], 'https://sandbox-b2b.revolut.com/api/1.0/transaction/request%2Fvalue?id_type=request_id');
});

test('refreshes once on 401, then retries once', async () => {
  let apiCalls = 0; let authCalls = 0;
  const token = new TokenManager(config, async () => { authCalls++; return response(JSON.stringify({ access_token: `access-${authCalls}`, expires_in: 2400 })); });
  const api = new RevolutApiClient(config, token, async (_input, init) => { apiCalls++; return apiCalls === 1 ? response('expired', 401) : response(JSON.stringify({ ok: true })); });
  assert.deepEqual(await api.getTransaction({ id: 'id' }), { ok: true });
  assert.equal(apiCalls, 2); assert.equal(authCalls, 2);
});

test('does not invalidate a newer token after delayed stale 401', async () => {
  let authCalls = 0; let apiCalls = 0; let release401!: () => void;
  const delayed401 = new Promise<void>((resolve) => { release401 = resolve; });
  const token = new TokenManager(config, async () => { authCalls++; return response(JSON.stringify({ access_token: `access-${authCalls}`, expires_in: 2400 })); });
  const api = new RevolutApiClient(config, token, async (_input, init) => {
    if (String(init?.headers && (init.headers as Record<string, string>).authorization).endsWith('access-1')) { apiCalls++; await delayed401; return response('expired', 401); }
    apiCalls++;
    assert.equal((init?.headers as Record<string, string>).authorization, 'Bearer access-2');
    return response(JSON.stringify({ ok: true }));
  });
  const request = api.getTransaction({ id: 'id' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(await token.getAccessToken(true), 'access-2');
  release401();
  assert.deepEqual(await request, { ok: true });
  assert.equal(authCalls, 2);
  assert.equal(apiCalls, 2);
});

test('reports non-JSON and rate-limit errors with retry guidance', async () => {
  const token = new TokenManager(config, async () => response(JSON.stringify({ access_token: 'access', expires_in: 2400 })));
  const api = new RevolutApiClient(config, token, async () => response('busy', 429, { 'retry-after': '30' }));
  await assert.rejects(() => api.getTransaction({ id: 'id' }), (error: RevolutApiError) => error.status === 429 && error.message.includes('Retry-After: 30'));
  const successApi = new RevolutApiClient(config, token, async () => response('<html>', 200));
  await assert.rejects(() => successApi.getTransaction({ id: 'id' }), /non-JSON success response/);
});

test('does not expose raw upstream error bodies or token-like values', async () => {
  const token = new TokenManager(config, async () => response(JSON.stringify({ access_token: 'access', expires_in: 2400 })));
  const api = new RevolutApiClient(config, token, async () => response(JSON.stringify({ unexpected: 'transaction payload' }), 400));
  await assert.rejects(() => api.getTransaction({ id: 'id' }), (error: RevolutApiError) => !error.message.includes('transaction payload') && error.message.includes('No safe error details'));
});

test('uses bounded cancellation and classifies network failures safely', async () => {
  const token = new TokenManager(config, async () => response(JSON.stringify({ access_token: 'access', expires_in: 2400 })));
  let signal: AbortSignal | undefined;
  const api = new RevolutApiClient(config, token, async (_input, init) => { signal = init?.signal as AbortSignal; throw new TypeError('fetch failed'); });
  await assert.rejects(() => api.getTransaction({ id: 'id' }), (error: unknown) => safeOperationalError(error).includes('network request failed'));
  assert.ok(signal);
  assert.equal(signal?.aborted, false);
});

test('converts real AbortSignal timeout into safe operational error', async () => {
  const timeoutConfig = { ...config, httpTimeoutMs: 1 };
  const token = new TokenManager(timeoutConfig, async () => response(JSON.stringify({ access_token: 'access', expires_in: 2400 })));
  const api = new RevolutApiClient(timeoutConfig, token, async (_input, init) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('timed out', 'TimeoutError')), { once: true });
  }));
  await assert.rejects(() => api.getTransaction({ id: 'id' }), (error: unknown) => safeOperationalError(error) === 'Revolut API request timed out. Try again later.');
});
