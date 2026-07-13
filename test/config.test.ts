import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig, normalisePrivateKey } from '../src/config.js';

test('loads environment-specific base URL and escaped PEM key', () => {
  const config = loadConfig({ REVOLUT_ENV: 'production', REVOLUT_CLIENT_ID: 'client', REVOLUT_JWT_ISS: 'example.test', REVOLUT_PRIVATE_KEY: '  -----BEGIN PRIVATE KEY-----\\nkey\\n-----END PRIVATE KEY-----  ', REVOLUT_REFRESH_TOKEN: 'refresh' });
  assert.equal(config.baseUrl, 'https://b2b.revolut.com/api/1.0');
  assert.equal(config.privateKey, '-----BEGIN PRIVATE KEY-----\nkey\n-----END PRIVATE KEY-----');
  assert.equal(config.httpTimeoutMs, 15_000);
  assert.equal(normalisePrivateKey('"value\\n"'), 'value');
});

test('rejects invalid environment and missing credentials', () => {
  assert.throws(() => loadConfig({ REVOLUT_ENV: 'local' }), /REVOLUT_ENV/);
  assert.throws(() => loadConfig({ REVOLUT_ENV: 'sandbox' }), /REVOLUT_CLIENT_ID/);
  assert.throws(() => loadConfig({ REVOLUT_ENV: 'sandbox', REVOLUT_CLIENT_ID: 'c', REVOLUT_JWT_ISS: 'i', REVOLUT_PRIVATE_KEY: 'k', REVOLUT_REFRESH_TOKEN: 'r', REVOLUT_HTTP_TIMEOUT_MS: '99' }), /REVOLUT_HTTP_TIMEOUT_MS/);
});
