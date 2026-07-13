import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { loadConfig, normalisePrivateKey, validatePrivateKey } from '../src/config.js';

const rsaPrivateKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

test('loads environment-specific base URL and escaped PEM key', () => {
  const config = loadConfig({ REVOLUT_ENV: 'production', REVOLUT_CLIENT_ID: 'client', REVOLUT_JWT_ISS: 'example.test', REVOLUT_PRIVATE_KEY: `"${rsaPrivateKey.replaceAll('\n', '\\r\\n')}"`, REVOLUT_REFRESH_TOKEN: 'refresh' });
  assert.equal(config.baseUrl, 'https://b2b.revolut.com/api/1.0');
  assert.equal(config.privateKey, rsaPrivateKey.trim());
  assert.equal(config.httpTimeoutMs, 15_000);
  assert.equal(normalisePrivateKey('"value\\n"'), 'value');
});

test('rejects invalid environment and missing credentials', () => {
  assert.throws(() => loadConfig({ REVOLUT_ENV: 'local' }), /REVOLUT_ENV/);
  assert.throws(() => loadConfig({ REVOLUT_ENV: 'sandbox' }), /REVOLUT_CLIENT_ID/);
  assert.throws(() => loadConfig({ REVOLUT_ENV: 'sandbox', REVOLUT_CLIENT_ID: 'c', REVOLUT_JWT_ISS: 'i', REVOLUT_PRIVATE_KEY: 'k', REVOLUT_REFRESH_TOKEN: 'r', REVOLUT_HTTP_TIMEOUT_MS: '99' }), /REVOLUT_HTTP_TIMEOUT_MS/);
});

test('accepts RSA PEM private keys and rejects public, certificate, EC, and undersized keys', () => {
  assert.equal(validatePrivateKey(rsaPrivateKey), rsaPrivateKey.trim());
  const publicKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const certificate = '-----BEGIN CERTIFICATE-----\nnot-a-certificate\n-----END CERTIFICATE-----';
  const ecKey = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const rsaPssKey = generateKeyPairSync('rsa-pss', { modulusLength: 2048, hashAlgorithm: 'sha256', mgf1HashAlgorithm: 'sha256' }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const smallKey = generateKeyPairSync('rsa', { modulusLength: 1024 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  assert.throws(() => validatePrivateKey(publicKey), /public key/);
  assert.throws(() => validatePrivateKey(certificate), /certificate/);
  assert.throws(() => validatePrivateKey(ecKey), /RSA private key/);
  assert.throws(() => validatePrivateKey(rsaPssKey), /RSA private key/);
  assert.throws(() => validatePrivateKey(smallKey), /2048/);
});
