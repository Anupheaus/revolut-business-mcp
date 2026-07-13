export type RevolutEnvironment = 'sandbox' | 'production';

export interface RevolutConfig {
  environment: RevolutEnvironment;
  baseUrl: string;
  clientId: string;
  jwtIss: string;
  privateKey: string;
  refreshToken: string;
  httpTimeoutMs: number;
}

export function normalisePrivateKey(value: string): string {
  let key = value.trim();
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) key = key.slice(1, -1).trim();
  return key.replaceAll('\\n', '\n').trim();
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): RevolutConfig {
  const environment = env.REVOLUT_ENV ?? 'sandbox';
  if (environment !== 'sandbox' && environment !== 'production') throw new Error('REVOLUT_ENV must be sandbox or production.');
  const required: Record<string, string | undefined> = {
    REVOLUT_CLIENT_ID: env.REVOLUT_CLIENT_ID,
    REVOLUT_JWT_ISS: env.REVOLUT_JWT_ISS,
    REVOLUT_PRIVATE_KEY: env.REVOLUT_PRIVATE_KEY,
    REVOLUT_REFRESH_TOKEN: env.REVOLUT_REFRESH_TOKEN,
  };
  for (const [name, value] of Object.entries(required)) if (!value?.trim()) throw new Error(`${name} is required.`);
  const httpTimeoutMs = env.REVOLUT_HTTP_TIMEOUT_MS === undefined ? 15_000 : Number(env.REVOLUT_HTTP_TIMEOUT_MS);
  if (!Number.isInteger(httpTimeoutMs) || httpTimeoutMs < 100 || httpTimeoutMs > 120_000) throw new Error('REVOLUT_HTTP_TIMEOUT_MS must be an integer between 100 and 120000.');
  return {
    environment,
    baseUrl: environment === 'production' ? 'https://b2b.revolut.com/api/1.0' : 'https://sandbox-b2b.revolut.com/api/1.0',
    clientId: required.REVOLUT_CLIENT_ID!,
    jwtIss: required.REVOLUT_JWT_ISS!,
    privateKey: normalisePrivateKey(required.REVOLUT_PRIVATE_KEY!),
    refreshToken: required.REVOLUT_REFRESH_TOKEN!,
    httpTimeoutMs,
  };
}
