import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';
import { store, type StoredUser } from './store.ts';
import {
  addToCartInputSchema,
  cancelOrderInputSchema,
  getMenuInputSchema,
  MCP_TOOL_SCHEMAS,
  placeOrderInputSchema,
  previewOrderInputSchema,
  searchRestaurantsInputSchema,
  toolAddToCart,
  toolCancelOrder,
  toolGetMenu,
  toolPlaceOrder,
  toolPreviewOrder,
  toolSearchRestaurants,
  toolTrackOrder,
  toolViewCart,
  trackOrderInputSchema,
  viewCartInputSchema,
  type ToolResult,
} from './tools.ts';

function toMcpResponse(result: ToolResult) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(result, null, 2),
      },
    ],
    isError: !result.ok,
  };
}

function buildMcpServerForUser(user: StoredUser): McpServer {
  const server = new McpServer({
    name: 'twiggy-genie-mcp',
    version: '1.0.0',
  });

  server.tool(
    'search_restaurants',
    MCP_TOOL_SCHEMAS.find((t) => t.name === 'search_restaurants')!.description,
    searchRestaurantsInputSchema.shape,
    async (args) => toMcpResponse(toolSearchRestaurants(user, args, { forModel: true }))
  );

  server.tool(
    'get_menu',
    MCP_TOOL_SCHEMAS.find((t) => t.name === 'get_menu')!.description,
    getMenuInputSchema.shape,
    async (args) => toMcpResponse(toolGetMenu(user, args, { forModel: true }))
  );

  server.tool(
    'add_to_cart',
    MCP_TOOL_SCHEMAS.find((t) => t.name === 'add_to_cart')!.description,
    addToCartInputSchema.shape,
    async (args) => toMcpResponse(toolAddToCart(user, args))
  );

  server.tool(
    'view_cart',
    MCP_TOOL_SCHEMAS.find((t) => t.name === 'view_cart')!.description,
    viewCartInputSchema.shape,
    async (args) => toMcpResponse(toolViewCart(user, args))
  );

  server.tool(
    'preview_order',
    MCP_TOOL_SCHEMAS.find((t) => t.name === 'preview_order')!.description,
    previewOrderInputSchema.shape,
    async (args) => toMcpResponse(toolPreviewOrder(user, args))
  );

  server.tool(
    'place_order',
    MCP_TOOL_SCHEMAS.find((t) => t.name === 'place_order')!.description,
    placeOrderInputSchema.shape,
    async (args) => toMcpResponse(toolPlaceOrder(user, args))
  );

  server.tool(
    'track_order',
    MCP_TOOL_SCHEMAS.find((t) => t.name === 'track_order')!.description,
    trackOrderInputSchema.shape,
    async (args) => toMcpResponse(toolTrackOrder(user, args))
  );

  server.tool(
    'cancel_order',
    MCP_TOOL_SCHEMAS.find((t) => t.name === 'cancel_order')!.description,
    cancelOrderInputSchema.shape,
    async (args) => toMcpResponse(toolCancelOrder(user, args))
  );

  return server;
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

/**
 * Stateless Remote Streamable HTTP MCP handler mounted at /mcp.
 * Authenticates every request with Authorization: Bearer <token>.
 */
export async function handleMcpHttpRequest(req: Request, res: Response): Promise<void> {
  const token = extractBearerToken(req);
  const user = store.resolveToken(token);

  if (!user) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message: 'Unauthorized: valid Authorization: Bearer <token> header is required for /mcp.',
      },
      id: req.body?.id ?? null,
    });
    return;
  }

  // Only POST carries JSON-RPC commands in stateless Streamable HTTP mode;
  // GET / DELETE return 405 cleanly if no session channel is open.
  if (req.method !== 'POST') {
    res.status(405).json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Method not allowed in stateless MCP mode. Send JSON-RPC requests via POST /mcp.',
      },
      id: null,
    });
    return;
  }

  const server = buildMcpServerForUser(user);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  res.on('close', () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('MCP request error:', err instanceof Error ? err.message : String(err));
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: {
          code: -32603,
          message: 'Internal MCP server error.',
        },
        id: req.body?.id ?? null,
      });
    }
  }
}
