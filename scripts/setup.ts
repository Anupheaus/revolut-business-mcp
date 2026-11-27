// Interactive setup helper: npm run setup
// 1. generates an RSA key + self-signed certificate (needs `openssl`, which ships with Git for Windows)
// 2. walks you through registering the certificate in Revolut Business
// 3. exchanges the one-time authorization code for a refresh token
// 4. writes .env, verifies it against the API, and prints the MCP client config
// Nothing is sent anywhere except Revolut's own API. Secrets are never printed.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { createClientAssertion, TokenManager } from '../src/auth.js';
import { RevolutApiClient } from '../src/api.js';
import { loadConfig, validatePrivateKey } from '../src/config.js';

const root = resolve(import.meta.dirname, '..');
const secretsDir = resolve(root, 'secrets');
const keyPath = resolve(secretsDir, 'privatekey.pem');
const certPath = resolve(secretsDir, 'publiccert.cer');
const envPath = resolve(root, '.env');
const rl = createInterface({ input: process.stdin, output: process.stdout });
const ask = async (q: string, fallback = '') => ((await rl.question(fallback ? `${q} [${fallback}]: ` : `${q}: `)).trim() || fallback);

async function main() {
  console.log('\nRevolut Business MCP setup (read-only transactions)\n');
  const environment = (await ask('Environment (sandbox / production)', 'sandbox')).toLowerCase();
  if (environment !== 'sandbox' && environment !== 'production') throw new Error('Environment must be sandbox or production.');

  // Step 1: key + certificate
  mkdirSync(secretsDir, { recursive: true });
  if (!existsSync(keyPath) || !existsSync(certPath)) {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyPath, '-out', certPath, '-days', '1825', '-subj', '/CN=revolut-business-mcp'], { stdio: 'ignore' });
    console.log(`\nCreated a new key pair in ${secretsDir}`);
  } else {
    console.log(`\nReusing the key pair in ${secretsDir}`);
  }
  const privateKey = validatePrivateKey(readFileSync(keyPath, 'utf8'));

  // Step 2: register the certificate
  console.log(`
Now, in Revolut Business (${environment === 'production' ? 'business.revolut.com' : 'sandbox-business.revolut.com'}):
  Settings -> APIs -> Business API -> add / configure an API certificate
  1. Paste the PUBLIC certificate below (the file is ${certPath}).
  2. Set the OAuth redirect URI to a public https URL you control or a placeholder such as https://example.com
  3. Under permissions, grant READ-ONLY access only.
  4. Save, then copy the Client ID.

--- public certificate ---
${readFileSync(certPath, 'utf8').trim()}
--------------------------
`);
  const clientId = await ask('Client ID');
  if (!clientId) throw new Error('Client ID is required.');
  const redirectUri = await ask('Redirect URI you registered', 'https://example.com');
  const jwtIss = new URL(redirectUri).hostname;

  // Step 3: authorization code -> refresh token
  const base = environment === 'production' ? 'https://business.revolut.com' : 'https://sandbox-business.revolut.com';
  const api = environment === 'production' ? 'https://b2b.revolut.com/api/1.0' : 'https://sandbox-b2b.revolut.com/api/1.0';
  console.log(`\nOpen this URL in your browser, sign in, and approve access:\n\n  ${base}/app-confirm?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code\n`);
  console.log('Your browser will end up at the redirect URI with ?code=... in the address bar (the page itself may be an error or blank; that is fine).');
  const pasted = await ask('Paste the full redirect URL (or just the code)');
  let code = pasted;
  try { code = new URL(pasted).searchParams.get('code') ?? pasted; } catch { /* not a URL, treat as a bare code */ }
  if (!code) throw new Error('No authorization code provided.');

  const response = await fetch(`${api}/auth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({
      grant_type: 'authorization_code', code, client_id: clientId,
      client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
      client_assertion: createClientAssertion({ clientId, jwtIss, privateKey }),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await response.json().catch(() => ({})) as { refresh_token?: unknown; error_description?: unknown; message?: unknown };
  if (!response.ok || typeof body.refresh_token !== 'string') {
    throw new Error(`Token exchange failed (${response.status}): ${String(body.error_description ?? body.message ?? 'no details')}. Authorization codes are single-use and expire quickly, so re-run the browser step.`);
  }

  // Step 4: write .env
  if (existsSync(envPath) && (await ask('.env already exists. Overwrite? (y/N)', 'n')).toLowerCase() !== 'y') throw new Error('Left the existing .env untouched.');
  writeFileSync(envPath, [
    `REVOLUT_ENV=${environment}`,
    `REVOLUT_CLIENT_ID=${clientId}`,
    `REVOLUT_JWT_ISS=${jwtIss}`,
    `REVOLUT_PRIVATE_KEY="${privateKey.replaceAll('\n', '\\n')}"`,
    `REVOLUT_REFRESH_TOKEN=${body.refresh_token}`,
    'REVOLUT_HTTP_TIMEOUT_MS=15000',
    '',
  ].join('\n'));
  console.log(`\nWrote ${envPath}`);

  // Step 5: verify
  const config = loadConfig({ ...process.env, ...Object.fromEntries(readFileSync(envPath, 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')])) });
  const client = new RevolutApiClient(config, new TokenManager(config));
  const sample = await client.listTransactions({ count: 1 });
  console.log(`Verified against the ${environment} API (got ${Array.isArray(sample) ? sample.length : 0} sample transaction).`);

  // Step 6: client config. Secrets stay in .env, not in the client config.
  const distEntry = resolve(root, 'dist', 'src', 'index.js').replaceAll('\\', '/');
  const envFile = envPath.replaceAll('\\', '/');
  const entry = { command: 'node', args: [`--env-file=${envFile}`, distEntry] };
  console.log(`
Build once with:  npm run build

Claude Desktop / generic client config (secrets stay in .env):
${JSON.stringify({ mcpServers: { 'revolut-business': entry } }, null, 2)}

Claude Code:
  claude mcp add revolut-business -- node --env-file="${envFile}" "${distEntry}"
`);
}

main().catch((error) => { console.error(`\nSetup failed: ${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1; }).finally(() => rl.close());
