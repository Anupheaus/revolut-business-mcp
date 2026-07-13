import { z } from 'zod';

export const transactionTypes = ['atm', 'card_payment', 'card_refund', 'card_chargeback', 'card_credit', 'charge', 'charge_refund', 'exchange', 'transfer', 'loan', 'fee', 'refund', 'topup', 'topup_return', 'tax', 'tax_refund'] as const;
const isoDate = z.string().refine((v) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false; const [year, month, day] = v.split('-').map(Number); return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) === v; }, 'Must be a valid ISO calendar date.');
const dateTime = z.string().refine((v) => {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/.exec(v);
  if (!match || !isoDate.safeParse(match[1]).success) return false;
  const [, , hour, minute, second, offset] = match;
  const offsetHour = offset === 'Z' ? 0 : Number(offset.slice(1, 3));
  const offsetMinute = offset === 'Z' ? 0 : Number(offset.slice(4, 6));
  return Number(hour) <= 23 && Number(minute) <= 59 && Number(second) <= 59 && offsetHour <= 23 && offsetMinute <= 59 && !Number.isNaN(Date.parse(v));
}, 'Must be a valid RFC3339 date-time.');
const isoDateOrDateTime = z.union([isoDate, dateTime]);
const uuid = z.string().uuid();

export const listTransactionsSchema = z.object({ from: isoDateOrDateTime.optional(), to: isoDateOrDateTime.optional(), account: uuid.optional(), count: z.number().int().min(1).max(1000).optional(), type: z.enum(transactionTypes).optional() }).strict();
export const getTransactionSchema = z.object({ id: z.string().trim().min(1), id_type: z.literal('request_id').optional() }).strict();
export type ListTransactionsInput = z.infer<typeof listTransactionsSchema>;
export type GetTransactionInput = z.infer<typeof getTransactionSchema>;

export function buildListQuery(input: ListTransactionsInput): string {
  const query = new URLSearchParams();
  for (const key of ['from', 'to', 'account', 'count', 'type'] as const) { const value = input[key]; if (value !== undefined) query.set(key, String(value)); }
  const result = query.toString();
  return result ? `?${result}` : '';
}
