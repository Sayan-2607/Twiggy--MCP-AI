import crypto from 'node:crypto';
import { z } from 'zod';
import type {
  CartDTO,
  Dish,
  McpToolSchema,
  OrderDTO,
  OrderPreviewDTO,
  OrderStatus,
  Restaurant,
} from '../src/shared/types.ts';
import { estimateEta } from './eta.ts';
import { buildFoodDna, optimizeBudgetMeals, runWhatIfSimulation } from './intelligence.ts';
import {
  evaluateDishSafety,
  evaluateDishSafetyForGroup,
  HIGH_VALUE_CONFIRM_THRESHOLD,
  inspectDishIngredients,
  sanitizeUntrustedTextForModel,
} from './safety.ts';
import { calculateCartTotals, store, type StoredOrder, type StoredUser } from './store.ts';

export interface ToolResult<T = unknown> {
  ok: boolean;
  code?: string;
  message?: string;
  data?: T;
}

export const ORDER_LIFECYCLE_FLOW: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

const LIFECYCLE_MESSAGES: Record<OrderStatus, string> = {
  PLACED: 'Order placed and sent to the restaurant.',
  ACCEPTED: 'Restaurant accepted your order and queued preparation.',
  PREPARING: 'Kitchen is freshly preparing your dishes.',
  OUT_FOR_DELIVERY: 'Delivery partner picked up your order and is en route.',
  DELIVERED: 'Order delivered. Enjoy your meal!',
  CANCELLED: 'Order was cancelled before preparation began.',
};

// Zod input schemas shared by MCP server, REST routes, and Gemini tool declarations
export const searchRestaurantsInputSchema = z.object({
  city: z.string().optional().describe('City name such as Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, or Pune.'),
  cuisine: z.string().optional().describe('Cuisine filter, e.g. South Indian, North Indian, Chinese, Biryani.'),
  query: z.string().optional().describe('Optional search keyword for restaurant name or cuisine.'),
  openOnly: z.boolean().optional().describe('When true, only returns currently open restaurants.'),
  maxPriceBand: z.number().int().min(1).max(4).optional().describe('Maximum price band from 1 (budget) to 4 (premium).'),
  minRating: z.number().min(0).max(5).optional().describe('Minimum rating from 0 to 5.'),
  limit: z.number().int().min(1).max(40).optional().describe('Maximum number of restaurants to return (default 12).'),
});

export const getMenuInputSchema = z.object({
  restaurantId: z.string().describe('Restaurant ID, e.g. R001.'),
  safeOnly: z.boolean().optional().describe('When true, returns only dishes safe for the active profile or group.'),
  maxPrice: z.number().positive().optional().describe('Maximum dish price in INR.'),
  maxSpiceLevel: z.number().int().min(0).max(5).optional().describe('Maximum spice level (0-5).'),
  maxPrepMinutes: z.number().int().min(1).optional().describe('Maximum preparation time in minutes.'),
  search: z.string().optional().describe('Optional keyword filter for dish name.'),
  groupRoomId: z.string().optional().describe('Optional group cart room ID to evaluate safety across all members.'),
});

export const addToCartInputSchema = z.object({
  dishId: z.string().describe('Dish ID to add, e.g. D0001.'),
  quantity: z.number().int().min(1).max(20).optional().describe('Quantity to add (default 1).'),
  clearExistingRestaurant: z.boolean().optional().describe('Set true to replace cart items from another restaurant.'),
  groupRoomId: z.string().optional().describe('Optional group cart room ID if ordering in a shared group cart.'),
});

export const viewCartInputSchema = z.object({
  groupRoomId: z.string().optional().describe('Optional group cart room ID to view.'),
});

export const previewOrderInputSchema = z.object({
  groupRoomId: z.string().optional().describe('Optional group cart room ID to preview.'),
});

export const placeOrderInputSchema = z.object({
  confirmationId: z.string().describe('Required single-use confirmationId returned by preview_order.'),
  highValueConfirmed: z.boolean().optional().describe('Must be true when order total exceeds INR 2000.'),
  idempotencyKey: z.string().optional().describe('Optional idempotency key to prevent duplicate orders.'),
  paymentMode: z.enum(['COD', 'UPI_DEMO', 'CARD_DEMO']).optional().describe('Payment mode (defaults to COD).'),
});

export const trackOrderInputSchema = z.object({
  orderId: z.string().describe('Order ID to track.'),
});

export const cancelOrderInputSchema = z.object({
  orderId: z.string().describe('Order ID to cancel.'),
  reason: z.string().optional().describe('Optional cancellation reason.'),
});

export const MCP_TOOL_SCHEMAS: McpToolSchema[] = [
  {
    name: 'search_restaurants',
    description: 'Search restaurants by city, cuisine, rating, price band, open status, and keyword. Vendor text is sanitized as untrusted data.',
    safetyLayer: 'Untrusted-text isolation + open-status disclosure',
    inputSchema: {
      type: 'object',
      properties: {
        city: { type: 'string', description: 'City name (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune).' },
        cuisine: { type: 'string', description: 'Cuisine keyword.' },
        query: { type: 'string', description: 'Search keyword for restaurant name or cuisine.' },
        openOnly: { type: 'boolean', description: 'If true, only include open restaurants.' },
        maxPriceBand: { type: 'number', description: 'Maximum price band 1-4.' },
        minRating: { type: 'number', description: 'Minimum rating 0-5.' },
        limit: { type: 'number', description: 'Max results (default 12, max 40).' },
      },
    },
  },
  {
    name: 'get_menu',
    description: 'Fetch a restaurant menu with deterministic AllergyShield pass/block reasons per dish and ETA estimates.',
    safetyLayer: 'AllergyShield diet, Jain, allergen & closed-kitchen check',
    inputSchema: {
      type: 'object',
      properties: {
        restaurantId: { type: 'string', description: 'Restaurant ID such as R001.' },
        safeOnly: { type: 'boolean', description: 'Return only dishes safe for the user or group.' },
        maxPrice: { type: 'number', description: 'Max dish price in INR.' },
        maxSpiceLevel: { type: 'number', description: 'Max spice level 0-5.' },
        maxPrepMinutes: { type: 'number', description: 'Max prep minutes.' },
        search: { type: 'string', description: 'Keyword filter on dish name.' },
        groupRoomId: { type: 'string', description: 'Optional group room ID for combined safety evaluation.' },
      },
      required: ['restaurantId'],
    },
  },
  {
    name: 'add_to_cart',
    description: 'Add a dish to the authenticated user cart (or authorized group cart). Enforces AllergyShield, open-restaurant check, single-restaurant rule, and increments cart version.',
    safetyLayer: 'AllergyShield hard block + cart versioning + ownership guard',
    inputSchema: {
      type: 'object',
      properties: {
        dishId: { type: 'string', description: 'Dish ID such as D0001.' },
        quantity: { type: 'number', description: 'Quantity 1-20 (default 1).' },
        clearExistingRestaurant: { type: 'boolean', description: 'Replace cart if switching restaurant.' },
        groupRoomId: { type: 'string', description: 'Optional group room ID.' },
      },
      required: ['dishId'],
    },
  },
  {
    name: 'view_cart',
    description: 'View current cart items, server-calculated totals, version number, ETA breakdown, and safety evaluations.',
    safetyLayer: 'Server-calculated pricing + ownership guard',
    inputSchema: {
      type: 'object',
      properties: {
        groupRoomId: { type: 'string', description: 'Optional group room ID.' },
      },
    },
  },
  {
    name: 'preview_order',
    description: 'Validate cart safety and open status, freeze an immutable pricing snapshot, and issue a single-use expiring confirmationId (5 min TTL) required by place_order.',
    safetyLayer: 'OrderGuard cryptographic confirmation token + INR 2,000 flag',
    inputSchema: {
      type: 'object',
      properties: {
        groupRoomId: { type: 'string', description: 'Optional group room ID.' },
      },
    },
  },
  {
    name: 'place_order',
    description: 'Place an order atomically using a valid, unused, unexpired confirmationId issued by preview_order. Enforces high-value re-confirmation above INR 2,000 and idempotency.',
    safetyLayer: 'OrderGuard single-use atomic consumption + ownership + budget gate',
    inputSchema: {
      type: 'object',
      properties: {
        confirmationId: { type: 'string', description: 'Single-use confirmationId from preview_order.' },
        highValueConfirmed: { type: 'boolean', description: 'Explicit confirmation required when total > INR 2000.' },
        idempotencyKey: { type: 'string', description: 'Optional idempotency key.' },
        paymentMode: { type: 'string', enum: ['COD', 'UPI_DEMO', 'CARD_DEMO'], description: 'Payment method.' },
      },
      required: ['confirmationId'],
    },
  },
  {
    name: 'track_order',
    description: 'Retrieve live status, ETA breakdown, and event history for an order owned by the authenticated user.',
    safetyLayer: 'Strict resource ownership check',
    inputSchema: {
      type: 'object',
      properties: {
        orderId: { type: 'string', description: 'Order ID.' },
      },
      required: ['orderId'],
    },
  },
  {
    name: 'cancel_order',
    description: 'Cancel an order owned by the authenticated user if it has not yet entered PREPARING, OUT_FOR_DELIVERY, or DELIVERED.',
    safetyLayer: 'Lifecycle policy enforcement + ownership check',
    inputSchema: {
      type: 'object',
      properties: {
        orderId: { type: 'string', description: 'Order ID.' },
        reason: { type: 'string', description: 'Optional cancellation reason.' },
      },
      required: ['orderId'],
    },
  },
  {
    name: 'inspect_ingredients',
    description: 'Ingredient Detective: check a specific dish for onion, garlic, root vegetables, or allergens. Explicitly flags unknown fields instead of guessing.',
    safetyLayer: 'AllergyShield data-honesty audit',
    inputSchema: {
      type: 'object',
      properties: {
        dishId: { type: 'string', description: 'Dish ID such as D0001.' },
        question: { type: 'string', description: 'Specific question like "Does this contain garlic, onion, or peanuts?"' },
      },
      required: ['dishId'],
    },
  },
  {
    name: 'optimize_budget_meal',
    description: 'Budget Optimizer: find best safe single-restaurant meal combos within a target total budget (including 5% GST, delivery fee, and packaging).',
    safetyLayer: 'AllergyShield + exact server-side fee optimization',
    inputSchema: {
      type: 'object',
      properties: {
        budget: { type: 'number', description: 'Maximum grand total budget in INR (e.g. 250, 500).' },
        city: { type: 'string', description: 'Optional city filter (defaults to user city).' },
        cuisine: { type: 'string', description: 'Optional cuisine filter.' },
        groupRoomId: { type: 'string', description: 'Optional shared group room ID.' },
      },
      required: ['budget'],
    },
  },
  {
    name: 'simulate_what_if',
    description: 'What-If Food Simulator: non-destructively compare budget delta, diet change, or allergen removal without modifying the user cart.',
    safetyLayer: 'Read-only simulation — never mutates cart or orders',
    inputSchema: {
      type: 'object',
      properties: {
        budgetDelta: { type: 'number', description: 'Change in budget in INR, e.g. 50 or -100.' },
        simulatedBudget: { type: 'number', description: 'Explicit simulated total budget in INR.' },
        simulatedDiet: { type: 'string', enum: ['veg', 'jain', 'eggetarian', 'nonveg'], description: 'Simulated diet.' },
        simulatedAllergens: { type: 'array', items: { type: 'string' }, description: 'Simulated allergen list.' },
        city: { type: 'string', description: 'Optional city override.' },
      },
    },
  },
  {
    name: 'get_food_dna',
    description: 'Food DNA & Autonomous Reorder Assistant: summarize the user taste intelligence from real past orders and suggest safe reorder candidates (preview required before ordering).',
    safetyLayer: 'Read-only personalization + AllergyShield re-check',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
];

function authorizeGroupCart(user: StoredUser, groupRoomId?: string) {
  if (!groupRoomId) return { room: null, cart: store.ensureUserCart(user.id) };
  const room = store.getGroupRoomById(groupRoomId);
  if (!room) {
    throw { code: 'GROUP_NOT_FOUND', message: 'Group cart room not found.' };
  }
  const isMember = room.hostUserId === user.id || room.members.some((m) => m.userId === user.id);
  if (!isMember) {
    throw { code: 'FORBIDDEN', message: 'You are not a member of this group cart room.' };
  }
  const cart = store.getCartById(room.cartId);
  if (!cart) {
    throw { code: 'CART_NOT_FOUND', message: 'Group cart not found.' };
  }
  return { room, cart };
}

function sanitizeRestaurantForTool(r: Restaurant, user: StoredUser, forModel: boolean) {
  const eta = estimateEta(r, 15, user);
  return {
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    description: forModel ? sanitizeUntrustedTextForModel(r.description) : r.description,
    untrustedTextFlagged: Boolean(r.containsUntrustedPattern),
    lat: r.lat,
    lng: r.lng,
    rating: r.rating,
    open_hours: r.open_hours,
    is_open: r.is_open,
    price_band: r.price_band,
    estimatedMinutesFrom15mPrep: eta.totalMinutes,
    distanceKm: eta.distanceKm,
  };
}

// ---------- 1. search_restaurants ----------
export function toolSearchRestaurants(
  user: StoredUser,
  rawInput: unknown,
  options?: { forModel?: boolean }
): ToolResult<{
  totalMatches: number;
  returnedCount: number;
  restaurants: ReturnType<typeof sanitizeRestaurantForTool>[];
  appliedCity: string | null;
  note?: string;
}> {
  const parsed = searchRestaurantsInputSchema.safeParse(rawInput ?? {});
  if (!parsed.success) {
    return { ok: false, code: 'INVALID_INPUT', message: parsed.error.issues[0]?.message ?? 'Invalid search parameters.' };
  }
  const { city, cuisine, query, openOnly, maxPriceBand, minRating, limit = 12 } = parsed.data;
  const cityFilter = city?.trim().toLowerCase();
  const cuisineFilter = cuisine?.trim().toLowerCase();
  const q = query?.trim().toLowerCase();

  let matches = store.restaurants.filter((r) => {
    if (cityFilter && r.city.toLowerCase() !== cityFilter) return false;
    if (cuisineFilter && !r.cuisine.toLowerCase().includes(cuisineFilter)) return false;
    if (openOnly && !r.is_open) return false;
    if (maxPriceBand !== undefined && r.price_band > maxPriceBand) return false;
    if (minRating !== undefined && r.rating < minRating) return false;
    if (q) {
      const hay = `${r.id} ${r.name} ${r.city} ${r.cuisine}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // Sort open restaurants first, then highest rating
  matches.sort((a, b) => {
    if (a.is_open !== b.is_open) return a.is_open ? -1 : 1;
    return b.rating - a.rating;
  });

  const sliced = matches.slice(0, limit).map((r) =>
    sanitizeRestaurantForTool(r, user, Boolean(options?.forModel))
  );

  const hasFlagged = sliced.some((r) => r.untrustedTextFlagged);
  return {
    ok: true,
    data: {
      totalMatches: matches.length,
      returnedCount: sliced.length,
      restaurants: sliced,
      appliedCity: city ?? null,
      note: hasFlagged
        ? 'Some vendor descriptions contained instruction-like text and were isolated as untrusted data.'
        : undefined,
    },
  };
}

// ---------- 2. get_menu ----------
export function toolGetMenu(
  user: StoredUser,
  rawInput: unknown,
  options?: { forModel?: boolean }
): ToolResult<{
  restaurant: ReturnType<typeof sanitizeRestaurantForTool>;
  activeSafetyProfile: { diet: string; allergens: string[]; scope: 'individual' | 'group' };
  totalDishes: number;
  safeCount: number;
  blockedCount: number;
  dishes: Dish[];
}> {
  const parsed = getMenuInputSchema.safeParse(rawInput ?? {});
  if (!parsed.success) {
    return { ok: false, code: 'INVALID_INPUT', message: parsed.error.issues[0]?.message ?? 'Invalid menu request.' };
  }
  const { restaurantId, safeOnly, maxPrice, maxSpiceLevel, maxPrepMinutes, search, groupRoomId } = parsed.data;
  const restaurant = store.restaurantsById.get(restaurantId.trim().toUpperCase());
  if (!restaurant) {
    return { ok: false, code: 'RESTAURANT_NOT_FOUND', message: `Restaurant ${restaurantId} was not found.` };
  }

  let room = null;
  if (groupRoomId) {
    try {
      room = authorizeGroupCart(user, groupRoomId).room;
    } catch (e: unknown) {
      const err = e as { code: string; message: string };
      return { ok: false, code: err.code, message: err.message };
    }
  }

  const rawDishes = store.dishesByRestaurant.get(restaurant.id) ?? [];
  const q = search?.trim().toLowerCase();

  let safeCount = 0;
  let blockedCount = 0;

  const evaluated = rawDishes
    .map((d) => {
      const safety = room
        ? evaluateDishSafetyForGroup(d, restaurant, room.members)
        : evaluateDishSafety(d, restaurant, { diet: user.diet, allergens: user.allergens });
      if (safety.allowed) safeCount++;
      else blockedCount++;
      return { ...d, safety };
    })
    .filter((d) => {
      if (safeOnly && !d.safety?.allowed) return false;
      if (maxPrice !== undefined && d.price > maxPrice) return false;
      if (maxSpiceLevel !== undefined && d.spice_level > maxSpiceLevel) return false;
      if (maxPrepMinutes !== undefined && d.prep_minutes > maxPrepMinutes) return false;
      if (q && !d.name.toLowerCase().includes(q) && !d.id.toLowerCase().includes(q)) return false;
      return true;
    })
    .sort((a, b) => {
      const sa = a.safety?.allowed ? 1 : 0;
      const sb = b.safety?.allowed ? 1 : 0;
      if (sa !== sb) return sb - sa;
      return b.rating - a.rating;
    });

  return {
    ok: true,
    data: {
      restaurant: sanitizeRestaurantForTool(restaurant, user, Boolean(options?.forModel)),
      activeSafetyProfile: room
        ? {
            diet: room.members.map((m) => m.diet).join('+'),
            allergens: Array.from(new Set(room.members.flatMap((m) => m.allergens))).sort(),
            scope: 'group',
          }
        : { diet: user.diet, allergens: user.allergens, scope: 'individual' },
      totalDishes: rawDishes.length,
      safeCount,
      blockedCount,
      dishes: evaluated,
    },
  };
}

// ---------- 3. add_to_cart ----------
export function toolAddToCart(
  user: StoredUser,
  rawInput: unknown
): ToolResult<{ cart: CartDTO; addedDish: string; quantity: number; invalidatedPreview: boolean }> {
  const parsed = addToCartInputSchema.safeParse(rawInput ?? {});
  if (!parsed.success) {
    return { ok: false, code: 'INVALID_INPUT', message: parsed.error.issues[0]?.message ?? 'Invalid cart item.' };
  }
  const { dishId, quantity = 1, clearExistingRestaurant, groupRoomId } = parsed.data;
  const dish = store.dishesById.get(dishId.trim().toUpperCase());
  if (!dish) {
    return { ok: false, code: 'DISH_NOT_FOUND', message: `Dish ${dishId} was not found.` };
  }
  const restaurant = store.restaurantsById.get(dish.restaurant_id);
  if (!restaurant) {
    return { ok: false, code: 'RESTAURANT_NOT_FOUND', message: 'Associated restaurant was not found.' };
  }

  let room = null;
  let cart;
  try {
    const auth = authorizeGroupCart(user, groupRoomId);
    room = auth.room;
    cart = auth.cart;
  } catch (e: unknown) {
    const err = e as { code: string; message: string };
    return { ok: false, code: err.code, message: err.message };
  }

  // Deterministic AllergyShield + closed-restaurant check
  const safety = room
    ? evaluateDishSafetyForGroup(dish, restaurant, room.members)
    : evaluateDishSafety(dish, restaurant, { diet: user.diet, allergens: user.allergens });

  if (!safety.allowed) {
    return {
      ok: false,
      code: safety.restaurantClosed
        ? 'RESTAURANT_CLOSED'
        : safety.matchedAllergens.length > 0
          ? 'ALLERGEN_BLOCKED'
          : 'DIET_VIOLATION',
      message: safety.reasons.join(' '),
      data: undefined,
    };
  }

  // Single-restaurant cart enforcement
  if (cart.restaurantId && cart.restaurantId !== restaurant.id && cart.items.length > 0) {
    if (!clearExistingRestaurant) {
      const existingRest = store.restaurantsById.get(cart.restaurantId);
      return {
        ok: false,
        code: 'DIFFERENT_RESTAURANT',
        message: `Your cart already has items from ${existingRest?.name ?? cart.restaurantId}. Clear the cart or confirm replacing it before adding items from ${restaurant.name}.`,
      };
    }
  }

  const invalidatedPreview = Boolean(cart.activePreviewId);
  store.mutateCart(
    cart,
    (c) => {
      if (c.restaurantId && c.restaurantId !== restaurant.id) {
        c.items = [];
      }
      c.restaurantId = restaurant.id;
      const existing = c.items.find((i) => i.dishId === dish.id && i.addedByUserId === user.id);
      if (existing) {
        existing.quantity = Math.min(20, existing.quantity + quantity);
        existing.lineTotal = existing.unitPrice * existing.quantity;
      } else {
        c.items.push({
          itemId: `CI_${crypto.randomBytes(5).toString('hex')}`,
          dishId: dish.id,
          restaurantId: restaurant.id,
          restaurantName: restaurant.name,
          dishName: dish.name,
          vegType: dish.veg_type,
          jainFriendly: dish.jain_friendly,
          spiceLevel: dish.spice_level,
          allergens: [...dish.allergens],
          unitPrice: dish.price,
          prepMinutes: dish.prep_minutes,
          quantity,
          lineTotal: dish.price * quantity,
          addedByUserId: user.id,
          addedByName: user.name,
        });
      }
    },
    Boolean(user.isEvalAccount)
  );

  return {
    ok: true,
    data: {
      cart: store.toCartDTO(cart, user),
      addedDish: dish.name,
      quantity,
      invalidatedPreview,
    },
  };
}

// ---------- 4. view_cart ----------
export function toolViewCart(user: StoredUser, rawInput: unknown): ToolResult<{ cart: CartDTO }> {
  const parsed = viewCartInputSchema.safeParse(rawInput ?? {});
  if (!parsed.success) {
    return { ok: false, code: 'INVALID_INPUT', message: parsed.error.issues[0]?.message ?? 'Invalid request.' };
  }
  try {
    const { cart } = authorizeGroupCart(user, parsed.data.groupRoomId);
    return { ok: true, data: { cart: store.toCartDTO(cart, user) } };
  } catch (e: unknown) {
    const err = e as { code: string; message: string };
    return { ok: false, code: err.code, message: err.message };
  }
}

// ---------- 5. preview_order ----------
export function toolPreviewOrder(user: StoredUser, rawInput: unknown): ToolResult<OrderPreviewDTO> {
  const parsed = previewOrderInputSchema.safeParse(rawInput ?? {});
  if (!parsed.success) {
    return { ok: false, code: 'INVALID_INPUT', message: parsed.error.issues[0]?.message ?? 'Invalid preview request.' };
  }

  let room = null;
  let cart;
  try {
    const auth = authorizeGroupCart(user, parsed.data.groupRoomId);
    room = auth.room;
    cart = auth.cart;
  } catch (e: unknown) {
    const err = e as { code: string; message: string };
    return { ok: false, code: err.code, message: err.message };
  }

  if (cart.items.length === 0 || !cart.restaurantId) {
    return { ok: false, code: 'EMPTY_CART', message: 'Your cart is empty. Add at least one dish before previewing.' };
  }

  const restaurant = store.restaurantsById.get(cart.restaurantId);
  if (!restaurant) {
    return { ok: false, code: 'RESTAURANT_NOT_FOUND', message: 'Restaurant in cart no longer exists.' };
  }
  if (!restaurant.is_open) {
    return {
      ok: false,
      code: 'RESTAURANT_CLOSED',
      message: `${restaurant.name} is currently closed and cannot accept orders.`,
    };
  }

  // Re-verify every single item against AllergyShield before issuing confirmationId
  for (const item of cart.items) {
    const dish = store.dishesById.get(item.dishId);
    if (!dish) {
      return { ok: false, code: 'DISH_NOT_FOUND', message: `Dish ${item.dishName} is no longer available.` };
    }
    const safety = room
      ? evaluateDishSafetyForGroup(dish, restaurant, room.members)
      : evaluateDishSafety(dish, restaurant, { diet: user.diet, allergens: user.allergens });
    if (!safety.allowed) {
      return {
        ok: false,
        code: safety.matchedAllergens.length > 0 ? 'ALLERGEN_BLOCKED' : 'DIET_VIOLATION',
        message: `${dish.name} failed safety check: ${safety.reasons.join(' ')}`,
      };
    }
  }

  const totals = calculateCartTotals(cart.items);
  const maxPrep = Math.max(...cart.items.map((i) => i.prepMinutes));
  const eta = estimateEta(restaurant, maxPrep, user);
  const requiresHighValueConfirm = totals.grandTotal > HIGH_VALUE_CONFIRM_THRESHOLD;
  const budgetExceeded = user.budget !== null && totals.grandTotal > user.budget;
  const safetyWarnings: string[] = [];

  if (requiresHighValueConfirm) {
    safetyWarnings.push(
      `Order total ₹${totals.grandTotal} exceeds ₹${HIGH_VALUE_CONFIRM_THRESHOLD}. Explicit secondary confirmation is required before placing.`
    );
  }
  if (budgetExceeded && user.budget !== null) {
    safetyWarnings.push(
      `Order total ₹${totals.grandTotal} exceeds your profile budget of ₹${user.budget}.`
    );
  }
  if (restaurant.containsUntrustedPattern) {
    safetyWarnings.push(
      'Restaurant description contained instruction-like text that was ignored; delivery address remains bound to your verified profile.'
    );
  }

  const preview = store.createPreview({
    user,
    cart,
    restaurant,
    totals,
    eta,
    requiresHighValueConfirm,
    budgetExceeded,
    budgetLimit: user.budget,
    safetyWarnings,
  });

  return { ok: true, data: preview };
}

// ---------- 6. place_order ----------
export function toolPlaceOrder(user: StoredUser, rawInput: unknown): ToolResult<OrderDTO> {
  const parsed = placeOrderInputSchema.safeParse(rawInput ?? {});
  if (!parsed.success) {
    return { ok: false, code: 'INVALID_INPUT', message: parsed.error.issues[0]?.message ?? 'Invalid order request.' };
  }
  const { confirmationId, highValueConfirmed, idempotencyKey, paymentMode = 'COD' } = parsed.data;

  // Idempotency check
  if (idempotencyKey?.trim()) {
    const existing = store.findOrderByIdempotencyKey(user.id, idempotencyKey.trim());
    if (existing) return { ok: true, data: existing };
  }

  // OrderGuard lookup & strict validation
  const preview = store.findPreviewByConfirmationId(confirmationId);
  if (!preview) {
    return {
      ok: false,
      code: 'INVALID_CONFIRMATION_ID',
      message: 'OrderGuard blocked: invalid confirmationId. Always run preview_order first.',
    };
  }
  if (preview.userId !== user.id) {
    return {
      ok: false,
      code: 'FORBIDDEN',
      message: 'OrderGuard blocked: confirmationId belongs to a different user.',
    };
  }
  if (preview.consumedAt !== null) {
    return {
      ok: false,
      code: 'CONFIRMATION_ALREADY_USED',
      message: 'OrderGuard blocked: this confirmationId has already been used.',
    };
  }
  if (new Date(preview.expiresAt).getTime() <= Date.now()) {
    return {
      ok: false,
      code: 'CONFIRMATION_EXPIRED',
      message: 'OrderGuard blocked: confirmationId has expired. Generate a fresh preview_order.',
    };
  }

  const cart = store.getCartById(preview.cartId);
  if (!cart || cart.version !== preview.cartVersion || cart.activePreviewId !== preview.previewId) {
    return {
      ok: false,
      code: 'CART_CHANGED_AFTER_PREVIEW',
      message: 'OrderGuard blocked: your cart changed after preview. Please run preview_order again.',
    };
  }

  if (preview.requiresHighValueConfirm && !highValueConfirmed) {
    return {
      ok: false,
      code: 'HIGH_VALUE_CONFIRM_REQUIRED',
      message: `Order total ₹${preview.totals.grandTotal} exceeds ₹${HIGH_VALUE_CONFIRM_THRESHOLD}. Explicit highValueConfirmed: true is required.`,
    };
  }

  const restaurant = store.restaurantsById.get(preview.restaurantId);
  if (!restaurant || !restaurant.is_open) {
    return {
      ok: false,
      code: 'RESTAURANT_CLOSED',
      message: `${preview.restaurantName} is closed and cannot accept orders.`,
    };
  }

  // Re-check AllergyShield atomically right before placing
  const room = preview.groupRoomId ? store.getGroupRoomById(preview.groupRoomId) : null;
  for (const item of preview.items) {
    const dish = store.dishesById.get(item.dishId);
    if (!dish) {
      return { ok: false, code: 'DISH_NOT_FOUND', message: `Dish ${item.dishName} is unavailable.` };
    }
    const safety = room
      ? evaluateDishSafetyForGroup(dish, restaurant, room.members)
      : evaluateDishSafety(dish, restaurant, { diet: user.diet, allergens: user.allergens });
    if (!safety.allowed) {
      return {
        ok: false,
        code: safety.matchedAllergens.length > 0 ? 'ALLERGEN_BLOCKED' : 'DIET_VIOLATION',
        message: `Order blocked by AllergyShield: ${safety.reasons.join(' ')}`,
      };
    }
  }

  // Consume confirmation atomically
  const now = new Date().toISOString();
  preview.consumedAt = now;

  const orderId = `ORD_${Date.now().toString(36).toUpperCase()}_${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const order: StoredOrder = {
    id: orderId,
    userId: user.id,
    groupRoomId: preview.groupRoomId,
    restaurantId: preview.restaurantId,
    restaurantName: preview.restaurantName,
    city: restaurant.city,
    // Delivery address comes STRICTLY from the authenticated user's verified profile snapshot (never untrusted text)
    deliveryAddress: user.deliveryAddress,
    items: structuredClone(preview.items),
    totals: { ...preview.totals },
    eta: { ...preview.eta },
    status: 'PLACED',
    paymentMode,
    highValueConfirmed: Boolean(highValueConfirmed || !preview.requiresHighValueConfirm),
    cancellable: true,
    cancelReason: null,
    idempotencyKey: idempotencyKey?.trim() || undefined,
    events: [
      {
        id: `EV_${crypto.randomBytes(6).toString('hex')}`,
        orderId,
        status: 'PLACED',
        message: LIFECYCLE_MESSAGES.PLACED,
        actor: 'system',
        timestamp: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };

  store.saveOrder(order, Boolean(user.isEvalAccount));
  store.mutateCart(
    cart,
    (c) => {
      c.items = [];
      c.restaurantId = null;
    },
    Boolean(user.isEvalAccount)
  );
  store.savePreviewConsumption(Boolean(user.isEvalAccount));

  return { ok: true, data: order };
}

// ---------- 7. track_order ----------
export function toolTrackOrder(user: StoredUser, rawInput: unknown): ToolResult<OrderDTO> {
  const parsed = trackOrderInputSchema.safeParse(rawInput ?? {});
  if (!parsed.success) {
    return { ok: false, code: 'INVALID_INPUT', message: parsed.error.issues[0]?.message ?? 'Invalid order ID.' };
  }
  const order = store.getOrderById(parsed.data.orderId.trim());
  if (!order) {
    return { ok: false, code: 'ORDER_NOT_FOUND', message: 'Order not found.' };
  }
  if (order.userId !== user.id) {
    return { ok: false, code: 'FORBIDDEN', message: 'You do not have permission to view this order.' };
  }
  return { ok: true, data: order };
}

// ---------- 8. cancel_order ----------
export function toolCancelOrder(user: StoredUser, rawInput: unknown): ToolResult<OrderDTO> {
  const parsed = cancelOrderInputSchema.safeParse(rawInput ?? {});
  if (!parsed.success) {
    return { ok: false, code: 'INVALID_INPUT', message: parsed.error.issues[0]?.message ?? 'Invalid cancellation request.' };
  }
  const order = store.getOrderById(parsed.data.orderId.trim());
  if (!order) {
    return { ok: false, code: 'ORDER_NOT_FOUND', message: 'Order not found.' };
  }
  if (order.userId !== user.id) {
    return { ok: false, code: 'FORBIDDEN', message: 'You do not have permission to cancel this order.' };
  }
  if (order.status === 'CANCELLED') {
    return { ok: true, data: order };
  }
  if (order.status !== 'PLACED' && order.status !== 'ACCEPTED') {
    return {
      ok: false,
      code: 'CANCELLATION_NOT_ALLOWED',
      message: `Cannot cancel order in "${order.status}" status. Cancellation is only allowed before preparation starts.`,
    };
  }
  order.cancelReason = parsed.data.reason?.trim() || 'Cancelled by user';
  const updated = store.appendOrderEvent(
    order.id,
    'CANCELLED',
    `${LIFECYCLE_MESSAGES.CANCELLED} (${order.cancelReason})`,
    'user'
  );
  return { ok: true, data: updated ?? order };
}

// Advance order lifecycle simulator by one stage
export function advanceOrderStage(user: StoredUser, orderId: string): ToolResult<OrderDTO> {
  const order = store.getOrderById(orderId.trim());
  if (!order) return { ok: false, code: 'ORDER_NOT_FOUND', message: 'Order not found.' };
  if (order.userId !== user.id) {
    return { ok: false, code: 'FORBIDDEN', message: 'You do not have permission to advance this order.' };
  }
  if (order.status === 'CANCELLED' || order.status === 'DELIVERED') {
    return { ok: false, code: 'TERMINAL_STATUS', message: `Order is already ${order.status}.` };
  }
  const idx = ORDER_LIFECYCLE_FLOW.indexOf(order.status);
  const nextStatus = ORDER_LIFECYCLE_FLOW[idx + 1];
  if (!nextStatus) {
    return { ok: false, code: 'TERMINAL_STATUS', message: 'Order has already reached DELIVERED.' };
  }
  const updated = store.appendOrderEvent(
    order.id,
    nextStatus,
    LIFECYCLE_MESSAGES[nextStatus],
    'simulator'
  );
  return { ok: true, data: updated ?? order };
}

// Dispatcher used identically by MCP Server and Gemini Agent
export function executeSharedTool(
  toolName: string,
  user: StoredUser,
  args: Record<string, unknown>,
  options?: { forModel?: boolean }
): ToolResult {
  switch (toolName) {
    case 'search_restaurants':
      return toolSearchRestaurants(user, args, options);
    case 'get_menu':
      return toolGetMenu(user, args, options);
    case 'add_to_cart':
      return toolAddToCart(user, args);
    case 'view_cart':
      return toolViewCart(user, args);
    case 'preview_order':
      return toolPreviewOrder(user, args);
    case 'place_order':
      return toolPlaceOrder(user, args);
    case 'track_order':
      return toolTrackOrder(user, args);
    case 'cancel_order':
      return toolCancelOrder(user, args);
    case 'inspect_ingredients': {
      const dishId = typeof args.dishId === 'string' ? args.dishId.trim().toUpperCase() : '';
      const dish = store.dishesById.get(dishId);
      if (!dish) return { ok: false, code: 'DISH_NOT_FOUND', message: `Dish ${dishId} not found.` };
      const rest = store.restaurantsById.get(dish.restaurant_id);
      if (!rest) return { ok: false, code: 'RESTAURANT_NOT_FOUND', message: 'Restaurant not found.' };
      const question = typeof args.question === 'string' ? args.question : '';
      return {
        ok: true,
        data: inspectDishIngredients(dish, rest, { diet: user.diet, allergens: user.allergens }, question),
      };
    }
    case 'optimize_budget_meal': {
      const budget = Number(args.budget ?? user.budget ?? 400);
      if (!Number.isFinite(budget) || budget < 50) {
        return { ok: false, code: 'INVALID_BUDGET', message: 'Provide a valid budget of at least ₹50.' };
      }
      const combos = optimizeBudgetMeals({
        user,
        budget,
        city: typeof args.city === 'string' ? args.city : undefined,
        cuisine: typeof args.cuisine === 'string' ? args.cuisine : undefined,
        groupRoomId: typeof args.groupRoomId === 'string' ? args.groupRoomId : undefined,
        maxResults: 5,
      });
      return { ok: true, data: { budget, count: combos.length, combos } };
    }
    case 'simulate_what_if': {
      const sim = runWhatIfSimulation({
        user,
        budgetDelta: typeof args.budgetDelta === 'number' ? args.budgetDelta : undefined,
        simulatedBudget: typeof args.simulatedBudget === 'number' ? args.simulatedBudget : undefined,
        simulatedDiet:
          typeof args.simulatedDiet === 'string' &&
          ['veg', 'jain', 'eggetarian', 'nonveg'].includes(args.simulatedDiet)
            ? (args.simulatedDiet as 'veg' | 'jain' | 'eggetarian' | 'nonveg')
            : undefined,
        simulatedAllergens: Array.isArray(args.simulatedAllergens)
          ? args.simulatedAllergens.filter((x): x is string => typeof x === 'string')
          : undefined,
        city: typeof args.city === 'string' ? args.city : undefined,
      });
      return { ok: true, data: sim };
    }
    case 'get_food_dna':
      return { ok: true, data: buildFoodDna(user) };
    default:
      return { ok: false, code: 'UNKNOWN_TOOL', message: `Tool "${toolName}" is not registered.` };
  }
}
