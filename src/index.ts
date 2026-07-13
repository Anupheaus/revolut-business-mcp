import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig } from './config.js';
import { TokenManager } from './auth.js';
import { RevolutApiClient } from './api.js';
import { createMcpServer } from './server.js';

const config = loadConfig();
const tokens = new TokenManager(config);
const server = createMcpServer(new RevolutApiClient(config, tokens));
await server.connect(new StdioServerTransport());
