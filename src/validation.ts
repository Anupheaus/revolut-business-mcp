import { z } from 'zod';

export const transactionTypes = ['atm', 'card_payment', 'card_refund', 'card_chargeback', 'card_credit', 'charge', 'charge_refund', 'exchange', 'transfer', 'loan', 'fee', 'refund', 'topup', 'topup_return', 'tax', 'tax_refund'] as const;
const rfc3339 = z.string().refine((v) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(v) && !Number.isNaN(Date.parse(v)), 'Must be an RFC3339 date-time.');
const uuid = z.string().uuid();

export const listTransactionsSchema = z.object({ from: rfc3339.optional(), to: rfc3339.optional(), account: uuid.optional(), count: z.number().int().min(1).max(1000).optional(), type: z.enum(transactionTypes).optional() }).strict();
export const getTransactionSchema = z.object({ id: z.string().trim().min(1), id_type: z.literal('request_id').optional() }).strict();
export type ListTransactionsInput = z.infer<typeof listTransactionsSchema>;
export type GetTransactionInput = z.infer<typeof getTransactionSchema>;

export function buildListQuery(input: ListTransactionsInput): string {
  const query = new URLSearchParams();
  for (const key of ['from', 'to', 'account', 'count', 'type'] as const) { const value = input[key]; if (value !== undefined) query.set(key, String(value)); }
  const result = query.toString();
  return result ? `?${result}` : '';
}
