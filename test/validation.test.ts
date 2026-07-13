import assert from 'node:assert/strict';
import test from 'node:test';
import { buildListQuery, getTransactionSchema, listTransactionsSchema } from '../src/validation.js';

test('validates transaction filters and safely encodes query', () => {
  const input = listTransactionsSchema.parse({ from: '2026-01-01T00:00:00Z', to: '2026-01-02T00:00:00+01:00', account: '550e8400-e29b-41d4-a716-446655440000', count: 10, type: 'card_payment' });
  assert.equal(buildListQuery(input), '?from=2026-01-01T00%3A00%3A00Z&to=2026-01-02T00%3A00%3A00%2B01%3A00&account=550e8400-e29b-41d4-a716-446655440000&count=10&type=card_payment');
  assert.throws(() => listTransactionsSchema.parse({ count: 1001 }));
  assert.equal(listTransactionsSchema.parse({ from: '2026-01-01' }).from, '2026-01-01');
  assert.throws(() => listTransactionsSchema.parse({ from: '2026-02-30' }));
  assert.throws(() => listTransactionsSchema.parse({ from: '2026-01-01T25:00:00Z' }));
  assert.throws(() => listTransactionsSchema.parse({ from: '2026-01-01T24:00:00Z' }));
  assert.throws(() => listTransactionsSchema.parse({ from: '2026-01-01T23:60:00Z' }));
  assert.throws(() => listTransactionsSchema.parse({ from: '2026-01-01T23:59:60Z' }));
  assert.throws(() => listTransactionsSchema.parse({ from: '2026-01-01T23:00:00+24:00' }));
  assert.equal(listTransactionsSchema.parse({ from: '2026-01-01T23:59:59.999+23:59' }).from, '2026-01-01T23:59:59.999+23:59');
  assert.throws(() => listTransactionsSchema.parse({ to: '2026-02-29' }));
});

test('validates get transaction identifiers', () => {
  assert.equal(getTransactionSchema.parse({ id: 'abc', id_type: 'request_id' }).id, 'abc');
  assert.throws(() => getTransactionSchema.parse({ id: '   ' }));
  assert.throws(() => getTransactionSchema.parse({ id: 'abc', id_type: 'transaction_id' }));
});
