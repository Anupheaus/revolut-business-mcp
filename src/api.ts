import type { RevolutConfig } from './config.js';
import { TokenManager, type FetchLike } from './auth.js';
import type { GetTransactionInput, ListTransactionsInput } from './validation.js';
import { buildListQuery } from './validation.js';

export class RevolutApiError extends Error { constructor(message: string, readonly status: number, readonly retryAfter?: string) { super(message); this.name = 'RevolutApiError'; } }

export class RevolutApiClient {
  constructor(private readonly config: RevolutConfig, private readonly tokens: TokenManager, private readonly fetcher: FetchLike = fetch) {}
  listTransactions(input: ListTransactionsInput): Promise<unknown> { return this.request(`/transactions${buildListQuery(input)}`); }
  getTransaction(input: GetTransactionInput): Promise<unknown> { const path = `/transaction/${encodeURIComponent(input.id)}${input.id_type ? '?id_type=request_id' : ''}`; return this.request(path); }
  private async request(path: string): Promise<unknown> {
    let token = await this.tokens.getAccessToken();
    let response = await this.fetcher(`${this.config.baseUrl}${path}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' } });
    if (response.status === 401) { this.tokens.invalidate(); token = await this.tokens.getAccessToken(true); response = await this.fetcher(`${this.config.baseUrl}${path}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' } }); }
    if (!response.ok) { const body = await response.text(); const suffix = response.status === 429 || response.status === 503 ? ` Retry-After: ${response.headers.get('retry-after') ?? 'not provided'}.` : ''; throw new RevolutApiError(`Revolut API request failed (${response.status}). ${body ? body.slice(0, 1000) : 'No response body.'}${suffix}`, response.status, response.headers.get('retry-after') ?? undefined); }
    const text = await response.text();
    try { return JSON.parse(text); } catch { throw new RevolutApiError('Revolut API returned a non-JSON success response.', response.status); }
  }
}
