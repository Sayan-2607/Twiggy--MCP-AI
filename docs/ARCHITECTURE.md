# Architecture

## Runtime Stack

- **Server**: Express 4 + TypeScript (`server.ts`), running on port `3000` with `vite.middlewares` mounted in development and static `dist/` served in production.
- **Storage**: Atomic local JSON store (`data/twiggy-store.json`) with temp-file rename writes and in-memory indexes for fast filtering over 120 restaurants and 3,000 dishes.
- **Shared Tool Layer**: `server/tools.ts` implements all 8 commerce tools once. REST routes (`/api/*`), the remote MCP endpoint (`/mcp`), and the Gemini agent (`server/agent.ts`) invoke the exact same handlers.
- **AI Agent**: Server-side `@google/genai` Interactions API (`model: "gemini-helium"`, `store: false`) running multi-round function calling with SSE streaming to the client.
- **Frontend**: React 19 + Vite 8 + Tailwind CSS v4 SPA using fetch-based SSE streaming for both Genie chat and live order tracking (keeping Bearer tokens in `Authorization` headers).

## ETA Intelligence Assumptions

`server/eta.ts` calculates delivery time using:
- Haversine great-circle distance from restaurant `lat`/`lng` to user coordinates (falling back to dataset city centroid when street coordinates are unset).
- Effective urban travel speed: `22 km/h` (bounded between `0.8 km` and `25 km` for preview display sanity while reporting actual distance).
- Pickup/handoff buffer: `6 minutes`.
- Total ETA = `prep_minutes + travelMinutes + 6`.

## Order Lifecycle Simulator

Orders progress through:
`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`

Cancellations are allowed only in `PLACED` or `ACCEPTED` status. All transitions persist an `OrderEvent` entry and push immediately over Server-Sent Events (`/api/orders/:id/events`).
