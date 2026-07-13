import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import test from 'node:test';
import { createMcpServer } from '../src/server.js';

test('registers strict read-only tools and returns MCP errors safely', async () => {
  const server = createMcpServer({
    listTransactions: async () => { throw new Error('secret upstream payload'); },
    getTransaction: async () => ({ id: '1', legs: [] }),
  } as never);
  const tools = (server as unknown as { _registeredTools: Record<string, { annotations?: Record<string, unknown>; inputSchema?: unknown; handler: (input: unknown) => Promise<unknown> }> })._registeredTools;
  assert.equal(tools.revolut_list_transactions.annotations?.readOnlyHint, true);
  assert.equal(tools.revolut_list_transactions.annotations?.destructiveHint, false);
  assert.ok(tools.revolut_list_transactions.inputSchema);
  const error = await tools.revolut_list_transactions.handler({});
  assert.deepEqual(error, { content: [{ type: 'text', text: 'Revolut API request failed unexpectedly. Try again later.' }], isError: true });
  const success = await tools.revolut_get_transaction.handler({ id: '1' });
  assert.deepEqual(success, { content: [{ type: 'text', text: '{"id":"1","legs":[]}' }] });
});

test('rejects unknown tool fields through MCP transport validation', async () => {
  const server = createMcpServer({ listTransactions: async () => [], getTransaction: async () => ({}) } as never);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  const result = await client.callTool({ name: 'revolut_list_transactions', arguments: { unknown: true } });
  assert.equal(result.isError, true);
  assert.match(String(result.content[0] && 'text' in result.content[0] ? result.content[0].text : ''), /unknown|unrecognized|invalid|schema/i);
  await client.close();
  await server.close();
});
