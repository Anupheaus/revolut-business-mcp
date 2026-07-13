import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import test from 'node:test';
import { createClientAssertion, TokenManager } from '../src/auth.js';
import type { RevolutConfig } from '../src/config.js';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const config: RevolutConfig = { environment: 'sandbox', baseUrl: 'https://sandbox-b2b.revolut.com/api/1.0', clientId: 'client', jwtIss: 'example.test', privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), refreshToken: 'refresh-old', httpTimeoutMs: 15_000 };

test('creates RS256 JWT with required claims and typ header', () => {
  const token = createClientAssertion(config, 1_700_000_000);
  const [encodedHeader, encodedPayload, signature] = token.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(encodedHeader, 'base64url').toString()), { alg: 'RS256', typ: 'JWT' });
  assert.deepEqual(JSON.parse(Buffer.from(encodedPayload, 'base64url').toString()), { iss: 'example.test', sub: 'client', aud: 'https://revolut.com', exp: 1_700_000_300 });
  assert.equal(signature.length > 0, true);
  assert.equal(verify('RSA-SHA256', Buffer.from(`${encodedHeader}.${encodedPayload}`), publicKey, Buffer.from(signature, 'base64url')), true);
});

test('coalesces refresh and retains old refresh token when response omits it', async () => {
  let calls = 0;
  const manager = new TokenManager(config, async (_input, init) => { calls++; assert.match(String(init?.body), /refresh_token=refresh-old/); return new Response(JSON.stringify({ access_token: 'access', expires_in: 2400 }), { status: 200 }); });
  const [first, second] = await Promise.all([manager.getAccessToken(), manager.getAccessToken()]);
  assert.deepEqual([first, second], ['access', 'access']);
  assert.equal(calls, 1);
  assert.equal(manager.currentRefreshToken, 'refresh-old');
});

test('adopts rotated refresh token and proactively refreshes', async () => {
  let calls = 0;
  const manager = new TokenManager(config, async () => { calls++; return new Response(JSON.stringify({ access_token: `access-${calls}`, expires_in: 1, refresh_token: 'refresh-new' }), { status: 200 }); }, 60);
  assert.equal(await manager.getAccessToken(), 'access-1');
  assert.equal(await manager.getAccessToken(), 'access-2');
  assert.equal(manager.currentRefreshToken, 'refresh-new');
});

test('rejects malformed token responses without exposing token values', async () => {
  const cases = [
    [JSON.stringify({ access_token: '', expires_in: 2400 }), /valid access token/],
    [JSON.stringify({ access_token: 'access', expires_in: 0 }), /invalid expires_in/],
    [JSON.stringify({ access_token: 'access', expires_in: '2400' }), /invalid expires_in/],
    [JSON.stringify({ access_token: 'access', expires_in: 1.5 }), /invalid expires_in/],
    [JSON.stringify({ access_token: 'access', expires_in: 2400, refresh_token: '' }), /invalid refresh token/],
    [JSON.stringify({ access_token: 'access', expires_in: 2400, token_type: 'Basic' }), /invalid token_type/],
    ['not-json', /invalid JSON/],
  ] as const;
  for (const [body, message] of cases) {
    const manager = new TokenManager(config, async () => new Response(body, { status: 200 }));
    await assert.rejects(() => manager.getAccessToken(), message);
  }
  const manager = new TokenManager(config, async () => new Response(JSON.stringify({ access_token: '  access  ', expires_in: 2400, refresh_token: '  refresh-new  ', token_type: 'bEaReR' }), { status: 200 }));
  assert.equal(await manager.getAccessToken(), 'access');
  assert.equal(manager.currentRefreshToken, 'refresh-new');
});

test('does not expose raw authentication error bodies', async () => {
  const manager = new TokenManager(config, async () => new Response(JSON.stringify({ error: 'invalid_grant', detail: 'refresh token secret' }), { status: 401 }));
  await assert.rejects(() => manager.getAccessToken(), (error: Error) => error.message.includes('No safe error details') && !error.message.includes('refresh token secret'));
});
