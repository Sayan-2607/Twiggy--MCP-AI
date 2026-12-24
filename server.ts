import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { runGenieAgentTurn } from './server/agent.ts';
import { runEvaluationSuite } from './server/evaluator.ts';
import {
  buildFirewallAudit,
  buildFoodDna,
  optimizeBudgetMeals,
  runWhatIfSimulation,
} from './server/intelligence.ts';
import { extractBearerToken, handleMcpHttpRequest } from './server/mcp.ts';
import { inspectDishIngredients } from './server/safety.ts';
import { store, toPublicProfile, type StoredUser } from './server/store.ts';
import {
  advanceOrderStage,
  executeSharedTool,
  MCP_TOOL_SCHEMAS,
  toolAddToCart,
  toolCancelOrder,
  toolGetMenu,
  toolPlaceOrder,
  toolPreviewOrder,
  toolSearchRestaurants,
  toolTrackOrder,
  toolViewCart,
} from './server/tools.ts';

declare global {
  namespace Express {
    interface Request {
      authUser?: StoredUser;
      authToken?: string;
    }
  }
}

const app = express();
const PORT = Number(process.env.PORT ?? 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const IS_VERCEL = Boolean(process.env.VERCEL);

// Basic hardening headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});

app.use(express.json({ limit: '1mb' }));

// ---------- Auth Middleware ----------
function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const user = store.resolveToken(token);
  if (!user || !token) {
    res.status(401).json({ ok: false, code: 'UNAUTHORIZED', message: 'Valid Bearer authentication token required.' });
    return;
  }
  req.authUser = user;
  req.authToken = token;
  next();
}

function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const user = store.resolveToken(token);
  if (user && token) {
    req.authUser = user;
    req.authToken = token;
  }
  next();
}

// ---------- Health & Dataset Stats ----------
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'twiggy-genie',
    timestamp: new Date().toISOString(),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    mcpEndpoint: '/mcp',
    restaurantsLoaded: store.datasetStats.restaurantCount,
    dishesLoaded: store.datasetStats.dishCount,
    intentsLoaded: store.datasetStats.intentCount,
  });
});

app.get('/api/dataset/stats', (_req, res) => {
  res.json({ ok: true, data: store.datasetStats });
});

// ---------- Remote Streamable HTTP MCP Endpoint ----------
app.all('/mcp', handleMcpHttpRequest);

// ---------- Evaluator Token Provisioning ----------
const evalTokenSchema = z.object({
  profile: z.object({
    diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']),
    allergens: z.array(z.string()).default([]),
    city: z.string().default('Bengaluru'),
    budget: z.number().nonnegative().optional(),
  }),
});

app.post('/api/eval/token', (req, res) => {
  const parsed = evalTokenSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, message: parsed.error.issues[0]?.message ?? 'Invalid profile payload.' });
    return;
  }
  const { user, token } = store.createEvalUserWithToken(parsed.data.profile);
  res.status(201).json({
    token,
    userId: user.id,
    profile: toPublicProfile(user),
  });
});

// ---------- Auth Endpoints ----------
const signupSchema = z.object({
  name: z.string().min(1).max(80),
  email: z.string().email().max(120),
  password: z.string().min(6).max(128),
  city: z.string().default('Bengaluru'),
  deliveryAddress: z.string().max(240).optional(),
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).default('veg'),
  allergens: z.array(z.string()).default([]),
  budget: z.number().nonnegative().nullable().optional(),
  spicePreference: z.number().int().min(0).max(5).optional(),
});

app.post('/api/auth/signup', (req, res) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, message: parsed.error.issues[0]?.message ?? 'Invalid signup fields.' });
    return;
  }
  try {
    const user = store.createUser(parsed.data);
    const token = store.createSession(user.id);
    res.status(201).json({
      ok: true,
      token,
      user: toPublicProfile(user),
    });
  } catch (err) {
    res.status(409).json({ ok: false, message: err instanceof Error ? err.message : 'Unable to create account.' });
  }
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

app.post('/api/auth/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, message: 'Valid email and password are required.' });
    return;
  }
  const user = store.authenticatePassword(parsed.data.email, parsed.data.password);
  if (!user) {
    res.status(401).json({ ok: false, message: 'Invalid email or password.' });
    return;
  }
  const token = store.createSession(user.id);
  res.json({
    ok: true,
    token,
    user: toPublicProfile(user),
  });
});

// Creates a fresh isolated guest account with strong random credentials so users can explore instantly
app.post('/api/auth/guest', (req, res) => {
  const body = (req.body ?? {}) as { city?: string; diet?: string; allergens?: string[] };
  const city = typeof body.city === 'string' && store.datasetStats.cities.includes(body.city) ? body.city : 'Bengaluru';
  const diet = ['veg', 'jain', 'eggetarian', 'nonveg'].includes(String(body.diet))
    ? (body.diet as 'veg' | 'jain' | 'eggetarian' | 'nonveg')
    : 'veg';
  const nonce = crypto.randomBytes(4).toString('hex');
  const user = store.createUser({
    email: `guest-${nonce}@twiggy.local`,
    password: crypto.randomBytes(24).toString('hex'),
    name: `Guest ${nonce.slice(0, 4).toUpperCase()}`,
    city,
    deliveryAddress: `42 Residency Road, ${city}`,
    diet,
    allergens: Array.isArray(body.allergens) ? body.allergens : ['peanut'],
    budget: 800,
    spicePreference: 2,
  });
  const token = store.createSession(user.id);
  res.status(201).json({ ok: true, token, user: toPublicProfile(user) });
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
  if (req.authToken) store.revokeToken(req.authToken);
  res.json({ ok: true });
});

// ---------- Profile ----------
app.get('/api/profile', requireAuth, (req, res) => {
  res.json({ ok: true, data: toPublicProfile(req.authUser!) });
});

const profilePatchSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  city: z.string().optional(),
  deliveryAddress: z.string().max(240).optional(),
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).optional(),
  jainOptions: z
    .object({
      noOnionGarlic: z.boolean(),
      noRootVeg: z.boolean(),
    })
    .optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().nonnegative().nullable().optional(),
  spicePreference: z.number().int().min(0).max(5).optional(),
  preferences: z
    .object({
      favoriteCuisines: z.array(z.string()).optional(),
      dislikedCuisines: z.array(z.string()).optional(),
      maxSpiceLevel: z.number().int().min(0).max(5).nullable().optional(),
      preferredDeliveryTime: z.number().int().min(10).max(120).nullable().optional(),
      notes: z.array(z.string()).optional(),
    })
    .optional(),
});

app.patch('/api/profile', requireAuth, (req, res) => {
  const parsed = profilePatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, message: parsed.error.issues[0]?.message ?? 'Invalid profile update.' });
    return;
  }
  const updated = store.updateUserProfile(req.authUser!.id, parsed.data);
  const refreshedToken = req.authToken?.startsWith('tws_')
    ? store.createSession(updated.id)
    : undefined;
  res.json({ ok: true, data: toPublicProfile(updated), ...(refreshedToken ? { token: refreshedToken } : {}) });
});

// ---------- Restaurants & Menus (public browse + enhanced safety when authenticated) ----------
app.get('/api/restaurants', optionalAuth, (req, res) => {
  const viewer = req.authUser ?? {
    id: 'anon',
    email: '',
    name: 'Visitor',
    city: String(req.query.city ?? 'Bengaluru'),
    deliveryAddress: '',
    lat: null,
    lng: null,
    diet: 'nonveg' as const,
    allergens: [],
    budget: null,
    spicePreference: 2,
    preferences: { favoriteCuisines: [], dislikedCuisines: [], maxSpiceLevel: null, preferredDeliveryTime: null, notes: [] },
    createdAt: '',
    updatedAt: '',
    passwordHash: '',
    passwordSalt: '',
  };

  const result = toolSearchRestaurants(
    viewer,
    {
      city: req.query.city ? String(req.query.city) : undefined,
      cuisine: req.query.cuisine ? String(req.query.cuisine) : undefined,
      query: req.query.query ? String(req.query.query) : undefined,
      openOnly: req.query.openOnly === 'true',
      maxPriceBand: req.query.maxPriceBand ? Number(req.query.maxPriceBand) : undefined,
      minRating: req.query.minRating ? Number(req.query.minRating) : undefined,
      limit: req.query.limit ? Math.min(40, Math.max(1, Number(req.query.limit))) : 40,
    },
    { forModel: false }
  );
  res.status(result.ok ? 200 : 400).json(result);
});

app.get('/api/restaurants/:id', optionalAuth, (req, res) => {
  const rest = store.restaurantsById.get(String(req.params.id).toUpperCase());
  if (!rest) {
    res.status(404).json({ ok: false, code: 'RESTAURANT_NOT_FOUND', message: 'Restaurant not found.' });
    return;
  }
  res.json({ ok: true, data: rest });
});

app.get('/api/restaurants/:id/menu', optionalAuth, (req, res) => {
  const viewer = req.authUser ?? {
    id: 'anon',
    email: '',
    name: 'Visitor',
    city: 'Bengaluru',
    deliveryAddress: '',
    lat: null,
    lng: null,
    diet: 'nonveg' as const,
    allergens: [],
    budget: null,
    spicePreference: 2,
    preferences: { favoriteCuisines: [], dislikedCuisines: [], maxSpiceLevel: null, preferredDeliveryTime: null, notes: [] },
    createdAt: '',
    updatedAt: '',
    passwordHash: '',
    passwordSalt: '',
  };

  const result = toolGetMenu(
    viewer,
    {
      restaurantId: String(req.params.id),
      safeOnly: req.query.safeOnly === 'true',
      maxPrice: req.query.maxPrice ? Number(req.query.maxPrice) : undefined,
      maxSpiceLevel: req.query.maxSpiceLevel !== undefined ? Number(req.query.maxSpiceLevel) : undefined,
      maxPrepMinutes: req.query.maxPrepMinutes ? Number(req.query.maxPrepMinutes) : undefined,
      search: req.query.search ? String(req.query.search) : undefined,
      groupRoomId: req.query.groupRoomId ? String(req.query.groupRoomId) : undefined,
    },
    { forModel: false }
  );
  res.status(result.ok ? 200 : 404).json(result);
});

// ---------- Cart API ----------
app.get('/api/cart', requireAuth, (req, res) => {
  const result = toolViewCart(req.authUser!, {
    groupRoomId: req.query.groupRoomId ? String(req.query.groupRoomId) : undefined,
  });
  res.status(result.ok ? 200 : 400).json(result);
});

app.post('/api/cart/items', requireAuth, (req, res) => {
  const result = toolAddToCart(req.authUser!, req.body);
  res.status(result.ok ? 200 : result.code === 'FORBIDDEN' ? 403 : 400).json(result);
});

const patchCartItemSchema = z.object({
  quantity: z.number().int().min(0).max(20),
  groupRoomId: z.string().optional(),
});

app.patch('/api/cart/items/:itemId', requireAuth, (req, res) => {
  const parsed = patchCartItemSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, message: parsed.error.issues[0]?.message ?? 'Invalid quantity.' });
    return;
  }

  let cart = store.ensureUserCart(req.authUser!.id);
  if (parsed.data.groupRoomId) {
    const room = store.getGroupRoomById(parsed.data.groupRoomId);
    if (!room) {
      res.status(404).json({ ok: false, message: 'Group room not found.' });
      return;
    }
    if (room.hostUserId !== req.authUser!.id && !room.members.some((m) => m.userId === req.authUser!.id)) {
      res.status(403).json({ ok: false, message: 'Forbidden.' });
      return;
    }
    const groupCart = store.getCartById(room.cartId);
    if (!groupCart) {
      res.status(404).json({ ok: false, message: 'Group cart not found.' });
      return;
    }
    cart = groupCart;
  }

  const itemId = String(req.params.itemId);
  const exists = cart.items.some((i) => i.itemId === itemId);
  if (!exists) {
    res.status(404).json({ ok: false, message: 'Cart item not found.' });
    return;
  }

  store.mutateCart(cart, (c) => {
    if (parsed.data.quantity === 0) {
      c.items = c.items.filter((i) => i.itemId !== itemId);
    } else {
      const target = c.items.find((i) => i.itemId === itemId);
      if (target) {
        target.quantity = parsed.data.quantity;
        target.lineTotal = target.unitPrice * target.quantity;
      }
    }
  });

  res.json({ ok: true, data: { cart: store.toCartDTO(cart, req.authUser!) } });
});

app.delete('/api/cart/items/:itemId', requireAuth, (req, res) => {
  const groupRoomId = req.query.groupRoomId ? String(req.query.groupRoomId) : undefined;
  let cart = store.ensureUserCart(req.authUser!.id);
  if (groupRoomId) {
    const room = store.getGroupRoomById(groupRoomId);
    if (!room) {
      res.status(404).json({ ok: false, message: 'Group room not found.' });
      return;
    }
    if (room.hostUserId !== req.authUser!.id && !room.members.some((m) => m.userId === req.authUser!.id)) {
      res.status(403).json({ ok: false, message: 'Forbidden.' });
      return;
    }
    const groupCart = store.getCartById(room.cartId);
    if (groupCart) cart = groupCart;
  }

  store.mutateCart(cart, (c) => {
    c.items = c.items.filter((i) => i.itemId !== String(req.params.itemId));
  });

  res.json({ ok: true, data: { cart: store.toCartDTO(cart, req.authUser!) } });
});

app.post('/api/cart/clear', requireAuth, (req, res) => {
  const groupRoomId = typeof req.body?.groupRoomId === 'string' ? req.body.groupRoomId : undefined;
  let cart = store.ensureUserCart(req.authUser!.id);
  if (groupRoomId) {
    const room = store.getGroupRoomById(groupRoomId);
    if (!room || (room.hostUserId !== req.authUser!.id && !room.members.some((m) => m.userId === req.authUser!.id))) {
      res.status(403).json({ ok: false, message: 'Forbidden.' });
      return;
    }
    const groupCart = store.getCartById(room.cartId);
    if (groupCart) cart = groupCart;
  }
  store.mutateCart(cart, (c) => {
    c.items = [];
    c.restaurantId = null;
  });
  res.json({ ok: true, data: { cart: store.toCartDTO(cart, req.authUser!) } });
});

// ---------- Group Cart Rooms ----------
app.get('/api/groups', requireAuth, (req, res) => {
  const rooms = store
    .listGroupRoomsForUser(req.authUser!.id)
    .map((r) => store.toGroupRoomDTO(r, req.authUser!));
  res.json({ ok: true, data: rooms });
});

app.post('/api/groups', requireAuth, (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name : `${req.authUser!.name}'s Table`;
  const room = store.createGroupRoom(req.authUser!, name);
  res.status(201).json({ ok: true, data: store.toGroupRoomDTO(room, req.authUser!) });
});

app.post('/api/groups/join', requireAuth, (req, res) => {
  const code = typeof req.body?.code === 'string' ? req.body.code : '';
  const room = store.getGroupRoomByCode(code);
  if (!room) {
    res.status(404).json({ ok: false, message: 'No group room matched that join code.' });
    return;
  }
  store.addOrUpdateGroupMember(room.id, {
    name: req.authUser!.name,
    diet: req.authUser!.diet,
    allergens: req.authUser!.allergens,
    isHost: room.hostUserId === req.authUser!.id,
    userId: req.authUser!.id,
  });
  res.json({ ok: true, data: store.toGroupRoomDTO(room, req.authUser!) });
});

const groupMemberSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1).max(40),
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']),
  allergens: z.array(z.string()).default([]),
});

app.post('/api/groups/:roomId/members', requireAuth, (req, res) => {
  const room = store.getGroupRoomById(String(req.params.roomId));
  if (!room) {
    res.status(404).json({ ok: false, message: 'Group room not found.' });
    return;
  }
  if (room.hostUserId !== req.authUser!.id && !room.members.some((m) => m.userId === req.authUser!.id)) {
    res.status(403).json({ ok: false, message: 'Forbidden.' });
    return;
  }
  const parsed = groupMemberSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, message: parsed.error.issues[0]?.message ?? 'Invalid member profile.' });
    return;
  }
  const updated = store.addOrUpdateGroupMember(room.id, {
    ...parsed.data,
    isHost: false,
  });
  res.json({ ok: true, data: store.toGroupRoomDTO(updated, req.authUser!) });
});

app.delete('/api/groups/:roomId/members/:memberId', requireAuth, (req, res) => {
  const room = store.getGroupRoomById(String(req.params.roomId));
  if (!room) {
    res.status(404).json({ ok: false, message: 'Group room not found.' });
    return;
  }
  if (room.hostUserId !== req.authUser!.id) {
    res.status(403).json({ ok: false, message: 'Only the host can remove members.' });
    return;
  }
  const updated = store.removeGroupMember(room.id, String(req.params.memberId));
  res.json({ ok: true, data: store.toGroupRoomDTO(updated, req.authUser!) });
});

// ---------- Orders & SSE Lifecycle ----------
app.get('/api/orders', requireAuth, (req, res) => {
  res.json({ ok: true, data: store.listOrdersForUser(req.authUser!.id) });
});

app.post('/api/orders/preview', requireAuth, (req, res) => {
  const result = toolPreviewOrder(req.authUser!, req.body ?? {});
  res.status(result.ok ? 200 : 400).json(result);
});

app.post('/api/orders', requireAuth, (req, res) => {
  const result = toolPlaceOrder(req.authUser!, req.body ?? {});
  res.status(result.ok ? 201 : result.code === 'FORBIDDEN' ? 403 : 400).json(result);
});

app.get('/api/orders/:id', requireAuth, (req, res) => {
  const result = toolTrackOrder(req.authUser!, { orderId: String(req.params.id) });
  res.status(result.ok ? 200 : result.code === 'FORBIDDEN' ? 403 : 404).json(result);
});

app.post('/api/orders/:id/cancel', requireAuth, (req, res) => {
  const result = toolCancelOrder(req.authUser!, {
    orderId: String(req.params.id),
    reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
  });
  res.status(result.ok ? 200 : result.code === 'FORBIDDEN' ? 403 : 400).json(result);
});

app.post('/api/orders/:id/advance', requireAuth, (req, res) => {
  const result = advanceOrderStage(req.authUser!, String(req.params.id));
  res.status(result.ok ? 200 : result.code === 'FORBIDDEN' ? 403 : 400).json(result);
});

// Real-time Server-Sent Events stream for live order tracking (auth via Bearer header)
app.get('/api/orders/:id/events', requireAuth, (req, res) => {
  const orderId = String(req.params.id);
  const order = store.getOrderById(orderId);
  if (!order) {
    res.status(404).json({ ok: false, message: 'Order not found.' });
    return;
  }
  if (order.userId !== req.authUser!.id) {
    res.status(403).json({ ok: false, message: 'Forbidden.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const sendEvent = (eventName: string, payload: unknown) => {
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  sendEvent('snapshot', order);

  const unsubscribe = store.subscribeOrderEvents(orderId, (event, updatedOrder) => {
    sendEvent('order_event', { event, order: updatedOrder });
  });

  const heartbeat = setInterval(() => {
    res.write(': ping\n\n');
  }, 15000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
});

// ---------- Gemini Genie Streaming Agent ----------
app.get('/api/agent/history', requireAuth, (req, res) => {
  res.json({ ok: true, data: store.getConversation(req.authUser!.id) });
});

app.delete('/api/agent/history', requireAuth, (req, res) => {
  store.clearConversation(req.authUser!.id);
  res.json({ ok: true });
});

const agentChatSchema = z.object({
  message: z.string().min(1).max(2000),
  groupRoomId: z.string().optional(),
});

app.post('/api/agent/chat', requireAuth, async (req, res) => {
  const parsed = agentChatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, message: parsed.error.issues[0]?.message ?? 'Message is required.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const emit = (event: { type: string; data: Record<string, unknown> }) => {
    if (!res.writableEnded) {
      res.write(`event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`);
    }
  };

  try {
    await runGenieAgentTurn({
      user: req.authUser!,
      message: parsed.data.message,
      groupRoomId: parsed.data.groupRoomId,
      emit,
    });
  } finally {
    if (!res.writableEnded) res.end();
  }
});

// ---------- MCP Developer Console Helpers ----------
app.get('/api/mcp/tools', requireAuth, (_req, res) => {
  res.json({
    ok: true,
    endpoint: '/mcp',
    transport: 'Streamable HTTP (stateless JSON-RPC POST)',
    authScheme: 'Authorization: Bearer <token>',
    tools: MCP_TOOL_SCHEMAS,
  });
});

app.post('/api/mcp/execute', requireAuth, (req, res) => {
  const toolName = typeof req.body?.name === 'string' ? req.body.name : '';
  const args = req.body?.arguments && typeof req.body.arguments === 'object' ? req.body.arguments : {};
  const t0 = Date.now();
  const result = executeSharedTool(toolName, req.authUser!, args, { forModel: false });
  res.json({
    ok: result.ok,
    tool: toolName,
    durationMs: Date.now() - t0,
    result,
  });
});

// ---------- Evaluation Dashboard Endpoints ----------
app.get('/api/eval/intents', requireAuth, (_req, res) => {
  res.json({ ok: true, data: store.intents });
});

app.get('/api/eval/runs', requireAuth, (_req, res) => {
  res.json({ ok: true, data: store.listEvalRuns() });
});

app.post('/api/eval/run', requireAuth, async (req, res) => {
  const mode = req.body?.mode === 'full_agent' ? 'full_agent' : 'deterministic';
  const maxAgentCases = typeof req.body?.maxAgentCases === 'number'
    ? Math.min(10, Math.max(1, Math.round(req.body.maxAgentCases)))
    : 5;
  const run = await runEvaluationSuite(mode, maxAgentCases);
  res.status(run.status === 'failed' ? 500 : 200).json({ ok: run.status === 'completed', data: run });
});

// ---------- Intelligence Suite (Food DNA, Budget Optimizer, What-If, Ingredient Detective, Firewall) ----------
app.get('/api/intelligence/food-dna', requireAuth, (req, res) => {
  res.json({ ok: true, data: buildFoodDna(req.authUser!) });
});

app.get('/api/intelligence/firewall', requireAuth, (_req, res) => {
  res.json({ ok: true, data: buildFirewallAudit() });
});

app.get('/api/intelligence/dishes/search', requireAuth, (req, res) => {
  const q = String(req.query.q ?? '').trim().toLowerCase();
  const limit = Math.min(30, Math.max(1, Number(req.query.limit ?? 16)));
  const matches = store.dishes
    .filter((d) => {
      if (!q) return true;
      const rest = store.restaurantsById.get(d.restaurant_id);
      return (
        d.name.toLowerCase().includes(q) ||
        d.id.toLowerCase().includes(q) ||
        (rest?.name.toLowerCase().includes(q) ?? false)
      );
    })
    .slice(0, limit)
    .map((d) => {
      const rest = store.restaurantsById.get(d.restaurant_id);
      return {
        id: d.id,
        name: d.name,
        restaurantId: d.restaurant_id,
        restaurantName: rest?.name ?? d.restaurant_id,
        city: rest?.city ?? '',
        vegType: d.veg_type,
        jainFriendly: d.jain_friendly,
        allergens: d.allergens,
        price: d.price,
      };
    });
  res.json({ ok: true, data: matches });
});

const budgetSchema = z.object({
  budget: z.number().min(50).max(15000),
  city: z.string().optional(),
  cuisine: z.string().optional(),
  groupRoomId: z.string().optional(),
});

app.post('/api/intelligence/budget-optimizer', requireAuth, (req, res) => {
  const parsed = budgetSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, message: parsed.error.issues[0]?.message ?? 'Invalid budget request.' });
    return;
  }
  const combos = optimizeBudgetMeals({
    user: req.authUser!,
    ...parsed.data,
    maxResults: 6,
  });
  res.json({ ok: true, data: combos });
});

const whatIfSchema = z.object({
  budgetDelta: z.number().optional(),
  simulatedBudget: z.number().optional(),
  simulatedDiet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).optional(),
  simulatedAllergens: z.array(z.string()).optional(),
  city: z.string().optional(),
});

app.post('/api/intelligence/what-if', requireAuth, (req, res) => {
  const parsed = whatIfSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ ok: false, message: parsed.error.issues[0]?.message ?? 'Invalid simulation input.' });
    return;
  }
  res.json({
    ok: true,
    data: runWhatIfSimulation({ user: req.authUser!, ...parsed.data }),
  });
});

const detectiveSchema = z.object({
  dishId: z.string().min(1),
  question: z.string().max(400).default(''),
});

app.post('/api/intelligence/ingredient-detective', requireAuth, (req, res) => {
  const parsed = detectiveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, message: parsed.error.issues[0]?.message ?? 'Select a dish to inspect.' });
    return;
  }
  const dish = store.dishesById.get(parsed.data.dishId.trim().toUpperCase());
  if (!dish) {
    res.status(404).json({ ok: false, message: 'Dish not found.' });
    return;
  }
  const rest = store.restaurantsById.get(dish.restaurant_id);
  if (!rest) {
    res.status(404).json({ ok: false, message: 'Restaurant not found.' });
    return;
  }
  res.json({
    ok: true,
    data: inspectDishIngredients(
      dish,
      rest,
      { diet: req.authUser!.diet, allergens: req.authUser!.allergens },
      parsed.data.question
    ),
  });
});

// ---------- Frontend Serving (Vite Dev Middleware vs Production Dist) ----------
async function start() {
  if (!IS_PROD && !IS_VERCEL) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: null,
      },
      appType: 'spa',
    });

    // Vite 8 injects @vite/client even when hmr: false; neutralize its WS connect
    // loop so preview proxies with HMR disabled produce zero WebSocket console errors
    // while keeping CSS updateStyle/removeStyle helpers intact.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const patched = result.code.replace(
          /async connect\(handlers\)\s*\{/,
          'async connect() { return;'
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get(/^\/(?!api\/|mcp$).*/, (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Twiggy Genie server ready on http://0.0.0.0:${PORT} (${store.datasetStats.restaurantCount} restaurants, ${store.datasetStats.dishCount} dishes, /mcp active)`
    );
  });
}

const isDirectExecution =
  !IS_VERCEL &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  start().catch((err) => {
    console.error('Failed to start Twiggy Genie server:', err);
    process.exit(1);
  });
}

export { app };
export default app;
