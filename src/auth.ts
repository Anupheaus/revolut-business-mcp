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

export interface TokenResponse { access_token: string; expires_in?: number; refresh_token?: string }
export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export class TokenManager {
  private token?: { value: string; expiresAt: number };
  private refreshInFlight?: Promise<string>;
  private refreshToken: string;
  constructor(private readonly config: RevolutConfig, private readonly fetcher: FetchLike = fetch, private readonly skewSeconds = 60) { this.refreshToken = config.refreshToken; }
  get currentRefreshToken(): string { return this.refreshToken; }
  invalidate(): void { this.token = undefined; }
  async getAccessToken(force = false): Promise<string> {
    if (!force && this.token && this.token.expiresAt > Date.now() + this.skewSeconds * 1000) return this.token.value;
    if (!this.refreshInFlight) this.refreshInFlight = this.refresh().finally(() => { this.refreshInFlight = undefined; });
    return this.refreshInFlight;
  }
  private async refresh(): Promise<string> {
    const response = await this.fetcher(`${this.config.baseUrl}/auth/token`, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: this.refreshToken, client_assertion_type: ASSERTION_TYPE, client_assertion: createClientAssertion(this.config) }),
    });
    if (!response.ok) throw new Error(`Revolut authentication failed (${response.status}). ${await safeBody(response)}`);
    const data = await response.json() as TokenResponse;
    if (!data.access_token) throw new Error('Revolut authentication response did not include an access token.');
    if (data.refresh_token) this.refreshToken = data.refresh_token;
    const lifetime = Number(data.expires_in ?? 2400);
    this.token = { value: data.access_token, expiresAt: Date.now() + Math.max(1, lifetime) * 1000 };
    return data.access_token;
  }
}

async function safeBody(response: Response): Promise<string> { const text = await response.text(); return text ? text.slice(0, 500) : 'No response body.'; }
