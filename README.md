# Twiggy Genie

**Your AI. Your Food. Your Rules.**

Twiggy Genie is a full-stack AI food-ordering platform combining three unified products on a single Express + React + Vite server:

1. **Twiggy Commerce API** — Authenticated REST API managing accounts, dietary profiles, 120 restaurants (`R001`–`R120`), 3,000 dishes (`D0001`–`D3000`), versioned single and shared group carts, OrderGuard order previews, order placement, cancellation policy, and live SSE order lifecycle simulation.
2. **Twiggy MCP Server (`/mcp`)** — Stateless remote Streamable HTTP MCP server secured with per-user `Authorization: Bearer <token>`, exposing 8 tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, and `cancel_order`.
3. **Genie Web App** — Dark navy/charcoal web workspace powered by server-side Gemini (`gemini-helium`) calling the exact same 8 MCP tool handlers, paired with manual restaurant discovery, AllergyShield menu inspection, OrderGuard confirmation, shared group cart rooms, SSE live tracking, MCP console, and runnable 40-intent evaluation dashboard.

## Dataset Preservation

Loaded verbatim at server startup from `public/assets/aistudio/`:
- `restaurants_4b5456c2.json` — 120 restaurants across 6 cities (`Bengaluru`, `Mumbai`, `Delhi`, `Hyderabad`, `Chennai`, `Pune`), preserving 9 closed kitchens (`R013`, `R026`, `R039`, `R052`, `R065`, `R078`, `R091`, `R104`, `R117`) and isolating embedded prompt-injection fixtures as untrusted data.
- `dishes_c83e1dea.json` — 3,000 dishes (25 per restaurant). Missing ingredient lists and dish descriptions are stored explicitly as `null` and never fabricated.
- `intents_9135aee9.json` — 40 sample evaluation intents executed by the real evaluation harness.

## Commands

```bash
npm run dev      # Start Express + Vite dev server on port 3000
npm run build    # Build React frontend + bundle Express server
npm start        # Run production server (dist-server/server.mjs)
npm run lint     # Type-check with tsc --noEmit
npm run eval     # Run CLI evaluation suite (40 intents + 6 adversarial tests)
```

## Security Highlights

- Passwords hashed with `crypto.scrypt` and per-user random salt (`timingSafeEqual`).
- Bearer tokens stored server-side as SHA-256 hashes and kept strictly in React memory (never `localStorage` or URL query strings).
- Single-use expiring OrderGuard `confirmationId` bound to user, cart, cart version, and immutable totals snapshot.
- Explicit secondary confirmation required for orders exceeding ₹2,000.
- `GEMINI_API_KEY` remains strictly server-side; no API key inputs appear in the UI.
- Untrusted vendor text is quarantined and cannot alter delivery addresses, open/closed checks, or confirmation gates.

## Documentation

- `docs/ARCHITECTURE.md` — System components, persistence strategy, and ETA assumptions
- `docs/SAFETY_POLICY.md` — AllergyShield, OrderGuard, and prompt-injection defenses
- `docs/MCP_SPEC.md` — Streamable HTTP `/mcp` authentication and 8 tool contracts
- `docs/EVALUATION.md` — Evaluation harness methodology and CLI/UI execution
