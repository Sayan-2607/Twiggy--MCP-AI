# MCP Server Specification

- **Endpoint**: `POST /mcp`
- **Transport**: Streamable HTTP (`@modelcontextprotocol/sdk` `StreamableHTTPServerTransport`, stateless mode)
- **Auth**: `Authorization: Bearer <token>` required on every request (`401` JSON-RPC error when missing/invalid)

## Provisioning an Evaluator Token

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"profile":{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":600}}'
```

Returns `{ "token": "...", "userId": "...", "profile": { ... } }` scoped to a fresh isolated user account.

## Exposed Tools

1. `search_restaurants` — Filter restaurants by city, cuisine, query, open status, rating, price band
2. `get_menu` — Fetch restaurant menu with AllergyShield evaluations and ETA estimates
3. `add_to_cart` — Add dish to personal or authorized group cart with hard safety enforcement
4. `view_cart` — Return server-calculated totals, version, ETA, and items
5. `preview_order` — Lock immutable snapshot and issue single-use expiring `confirmationId`
6. `place_order` — Atomically consume valid `confirmationId` and place order
7. `track_order` — Return order status, ETA breakdown, and event history (owner-only)
8. `cancel_order` — Cancel order in `PLACED` or `ACCEPTED` status (owner-only)
