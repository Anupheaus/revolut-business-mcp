import type { RevolutConfig } from './config.js';
import { TokenManager, type FetchLike } from './auth.js';
import type { GetTransactionInput, ListTransactionsInput } from './validation.js';
import { buildListQuery } from './validation.js';

export class RevolutApiError extends Error { constructor(message: string, readonly status: number, readonly retryAfter?: string) { super(message); this.name = 'RevolutApiError'; } }

export function safeOperationalError(error: unknown): string {
  if (error instanceof RevolutApiError) return error.message;
  if (error instanceof DOMException && error.name === 'TimeoutError') return 'Revolut API request timed out. Try again later.';
  if (error instanceof Error && (error.name === 'AbortError' || /timed out|timeout/i.test(error.message))) return 'Revolut API request timed out. Try again later.';
  if (error instanceof TypeError) return 'Revolut API network request failed. Check connectivity and try again.';
  return 'Revolut API request failed unexpectedly. Try again later.';
}

export class RevolutApiClient {
  constructor(private readonly config: RevolutConfig, private readonly tokens: TokenManager, private readonly fetcher: FetchLike = fetch) {}
  listTransactions(input: ListTransactionsInput): Promise<unknown> { return this.request(`/transactions${buildListQuery(input)}`); }
  getTransaction(input: GetTransactionInput): Promise<unknown> { const path = `/transaction/${encodeURIComponent(input.id)}${input.id_type ? '?id_type=request_id' : ''}`; return this.request(path); }
  private async request(path: string): Promise<unknown> {
    let token = await this.tokens.getAccessToken();
    let response = await this.send(path, token);
    if (response.status === 401) { this.tokens.invalidateIfCurrent(token); token = await this.tokens.getAccessToken(); response = await this.send(path, token); }
    if (!response.ok) { const body = await response.text(); const suffix = response.status === 429 || response.status === 503 ? ` Retry-After: ${response.headers.get('retry-after') ?? 'not provided'}.` : ''; throw new RevolutApiError(`Revolut API request failed (${response.status}). ${safeFailureMessage(body)}${suffix}`, response.status, response.headers.get('retry-after') ?? undefined); }
    const text = await response.text();
    try { return JSON.parse(text); } catch { throw new RevolutApiError('Revolut API returned a non-JSON success response.', response.status); }
  }
  private send(path: string, token: string): Promise<Response> { return this.fetcher(`${this.config.baseUrl}${path}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, signal: AbortSignal.timeout(this.config.httpTimeoutMs) }); }
}

function safeFailureMessage(body: string): string {
  try {
    const data = JSON.parse(body) as Record<string, unknown>;
    const value = data.message ?? data.error_description ?? data.code;
    if (typeof value !== 'string' || !value.trim()) return 'No safe error details.';
    return value.replace(/Bearer\s+[A-Za-z0-9._~-]+/gi, 'Bearer [REDACTED]').replace(/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED]').slice(0, 300);
  } catch { return 'No safe error details.'; }
}
