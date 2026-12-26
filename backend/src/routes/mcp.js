import { Router } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { userFromAuthHeader } from '../middleware/auth.js';
import { buildMcpServer } from '../mcp/server.js';

export const mcpRouter = Router();

const rpcError = (res, status, code, message) => res.status(status).json({ jsonrpc: '2.0', error: { code, message }, id: null });

// Remote MCP over Streamable HTTP, stateless: every request is authenticated on its own and gets
// a server instance bound to that user, so there is no session state that could leak between users.
mcpRouter.all('/', async (req, res) => {
  const user = await userFromAuthHeader(req.headers.authorization);
  if (!user) {
    res.set('WWW-Authenticate', 'Bearer realm="twiggy-mcp"');
    return rpcError(res, 401, -32001, 'Unauthorized: send "Authorization: Bearer <token>". Get a token from POST /api/eval/token or /api/auth/login.');
  }
  if (req.method !== 'POST') {
    res.set('Allow', 'POST');
    return rpcError(res, 405, -32000, 'Method not allowed: this server is stateless, use POST.');
  }
  const server = buildMcpServer(user);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => { transport.close(); server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});
