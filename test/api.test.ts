import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { RevolutApiClient, RevolutApiError } from '../src/api.js';
import { TokenManager } from '../src/auth.js';
import type { RevolutConfig } from '../src/config.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const config: RevolutConfig = { environment: 'sandbox', baseUrl: 'https://sandbox-b2b.revolut.com/api/1.0', clientId: 'client', jwtIss: 'example.test', privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), refreshToken: 'refresh' };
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

test('reports non-JSON and rate-limit errors with retry guidance', async () => {
  const token = new TokenManager(config, async () => response(JSON.stringify({ access_token: 'access', expires_in: 2400 })));
  const api = new RevolutApiClient(config, token, async () => response('busy', 429, { 'retry-after': '30' }));
  await assert.rejects(() => api.getTransaction({ id: 'id' }), (error: RevolutApiError) => error.status === 429 && error.message.includes('Retry-After: 30'));
  const successApi = new RevolutApiClient(config, token, async () => response('<html>', 200));
  await assert.rejects(() => successApi.getTransaction({ id: 'id' }), /non-JSON success response/);
});
