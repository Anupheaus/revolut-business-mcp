import { createSign } from 'node:crypto';
import type { RevolutConfig } from './config.js';

const ASSERTION_TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer';
const AUDIENCE = 'https://revolut.com';

const base64url = (value: string | Buffer) => Buffer.from(value).toString('base64url');

export function createClientAssertion(config: Pick<RevolutConfig, 'clientId' | 'jwtIss' | 'privateKey'>, now = Math.floor(Date.now() / 1000)): string {
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64url(JSON.stringify({ iss: config.jwtIss, sub: config.clientId, aud: AUDIENCE, exp: now + 300 }));
  const signingInput = `${header}.${payload}`;
  const signer = createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  return `${signingInput}.${signer.sign(config.privateKey).toString('base64url')}`;
}

export interface TokenResponse { access_token?: unknown; expires_in?: unknown; refresh_token?: unknown; token_type?: unknown }
export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export class TokenManager {
  private token?: { value: string; expiresAt: number };
  private refreshInFlight?: Promise<string>;
  private refreshToken: string;
  constructor(private readonly config: RevolutConfig, private readonly fetcher: FetchLike = fetch, private readonly skewSeconds = 60) { this.refreshToken = config.refreshToken; }
  get currentRefreshToken(): string { return this.refreshToken; }
  invalidateIfCurrent(value: string): void { if (this.token?.value === value) this.token = undefined; }
  async getAccessToken(force = false): Promise<string> {
    if (this.refreshInFlight) return this.refreshInFlight;
    if (!force && this.token && this.token.expiresAt > Date.now() + this.skewSeconds * 1000) return this.token.value;
    if (!this.refreshInFlight) this.refreshInFlight = this.refresh().finally(() => { this.refreshInFlight = undefined; });
    return this.refreshInFlight;
  }
  private async refresh(): Promise<string> {
    const response = await this.fetcher(`${this.config.baseUrl}/auth/token`, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: this.refreshToken, client_assertion_type: ASSERTION_TYPE, client_assertion: createClientAssertion(this.config) }),
      signal: AbortSignal.timeout(this.config.httpTimeoutMs),
    });
    if (!response.ok) throw new Error(`Revolut authentication failed (${response.status}). ${safeFailureMessage(await response.text())}`);
    let data: TokenResponse;
    try { data = await response.json() as TokenResponse; } catch { throw new Error('Revolut authentication returned an invalid JSON response.'); }
    if (typeof data.access_token !== 'string' || !data.access_token.trim()) throw new Error('Revolut authentication response did not include a valid access token.');
    if (data.refresh_token !== undefined && (typeof data.refresh_token !== 'string' || !data.refresh_token.trim())) throw new Error('Revolut authentication response included an invalid refresh token.');
    if (typeof data.expires_in !== 'number' || !Number.isInteger(data.expires_in) || !Number.isFinite(data.expires_in) || data.expires_in <= 0) throw new Error('Revolut authentication response included an invalid expires_in value.');
    if (data.token_type !== undefined && (typeof data.token_type !== 'string' || data.token_type.trim().toLowerCase() !== 'bearer')) throw new Error('Revolut authentication response included an invalid token_type.');
    // Rotated refresh tokens are intentionally process-local; no secret is written to disk by default.
    if (typeof data.refresh_token === 'string') this.refreshToken = data.refresh_token.trim();
    const accessToken = data.access_token.trim();
    this.token = { value: accessToken, expiresAt: Date.now() + data.expires_in * 1000 };
    return accessToken;
  }
}

function safeFailureMessage(body: string): string {
  try {
    const data = JSON.parse(body) as Record<string, unknown>;
    return sanitiseMessage(data.error_description ?? data.message ?? data.code);
  } catch { return 'No safe error details.'; }
}

function sanitiseMessage(value: unknown): string { return typeof value === 'string' && value.trim() ? value.replace(/Bearer\s+[A-Za-z0-9._~-]+/gi, 'Bearer [REDACTED]').replace(/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED]').slice(0, 300) : 'No safe error details.'; }
