/** Planisteps over MCP, on stdio: log with console.error only. */
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { accessToken } from './auth';
import { createServer } from './tools';

await createServer(accessToken).connect(new StdioServerTransport());
