import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { RevolutApiClient, safeOperationalError } from './api.js';
import { getTransactionSchema, listTransactionsSchema } from './validation.js';

const textResult = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] });
const errorResult = (error: unknown) => ({ content: [{ type: 'text' as const, text: safeOperationalError(error) }], isError: true as const });

export function createMcpServer(api: RevolutApiClient): McpServer {
  const server = new McpServer({ name: 'revolut-business', version: '0.1.0' });
  server.registerTool('revolut_list_transactions', { description: 'List Revolut Business transactions. Single-page passthrough only; use from/to for pagination. Returns API payload without lossy field mapping.', inputSchema: listTransactionsSchema, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true } }, async (input) => { try { return textResult(await api.listTransactions(input)); } catch (error) { return errorResult(error); } });
  server.registerTool('revolut_get_transaction', { description: 'Get one Revolut Business transaction. Single-page passthrough. id_type=request_id is limited to transactions created within the last 2 weeks.', inputSchema: getTransactionSchema, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true } }, async (input) => { try { return textResult(await api.getTransaction(input)); } catch (error) { return errorResult(error); } });
  return server;
}
