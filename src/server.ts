import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { RevolutApiClient } from './api.js';
import { getTransactionSchema, listTransactionsSchema } from './validation.js';

const textResult = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] });

export function createMcpServer(api: RevolutApiClient): McpServer {
  const server = new McpServer({ name: 'revolut-business', version: '0.1.0' });
  server.registerTool('revolut_list_transactions', { description: 'List Revolut Business transactions. Single-page passthrough only; use from/to for pagination. Returns API payload without lossy field mapping.', inputSchema: listTransactionsSchema.shape }, async (input) => textResult(await api.listTransactions(input)));
  server.registerTool('revolut_get_transaction', { description: 'Get one Revolut Business transaction. Single-page passthrough. id_type=request_id is limited to transactions created within the last 2 weeks.', inputSchema: getTransactionSchema.shape }, async (input) => textResult(await api.getTransaction(input)));
  return server;
}
