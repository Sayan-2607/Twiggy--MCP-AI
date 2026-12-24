import type {
  BudgetComboDTO,
  CartDTO,
  ChatMessageDTO,
  DatasetStatsDTO,
  DietType,
  Dish,
  EvalRunDTO,
  FirewallAuditDTO,
  FoodDnaDTO,
  GroupRoomDTO,
  IngredientDetectiveDTO,
  JainModeOptions,
  McpToolSchema,
  OrderDTO,
  OrderEventDTO,
  OrderPreviewDTO,
  Restaurant,
  UserPreferences,
  UserProfile,
  WhatIfResultDTO,
} from '../shared/types';

// Keep auth Bearer token strictly in memory (never in localStorage or URLs)
let memoryToken: string | null = null;
let onUnauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorizedHandler = handler;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export function getMaskedTokenPreview(): string {
  if (!memoryToken) return 'Not signed in';
  return `${memoryToken.slice(0, 7)}••••••••${memoryToken.slice(-4)}`;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) ?? {}),
  };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }
  const res = await fetch(path, { ...options, headers });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    throw new ApiError('Unexpected server response.', res.status);
  }
  if (!res.ok) {
    if (res.status === 401 && memoryToken && !path.startsWith('/api/auth/')) {
      memoryToken = null;
      onUnauthorizedHandler?.();
    }
    throw new ApiError(
      typeof json.message === 'string' ? json.message : `Request failed (${res.status})`,
      res.status,
      typeof json.code === 'string' ? json.code : undefined
    );
  }
  return json as T;
}

export const api = {
  async health() {
    return apiRequest<{
      ok: boolean;
      geminiConfigured: boolean;
      restaurantsLoaded: number;
      dishesLoaded: number;
      intentsLoaded: number;
    }>('/api/health');
  },

  async datasetStats() {
    const r = await apiRequest<{ ok: boolean; data: DatasetStatsDTO }>('/api/dataset/stats');
    return r.data;
  },

  async signup(payload: {
    name: string;
    email: string;
    password: string;
    city: string;
    deliveryAddress?: string;
    diet: DietType;
    allergens: string[];
    budget: number | null;
    spicePreference: number;
  }) {
    const r = await apiRequest<{ ok: boolean; token: string; user: UserProfile }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setAuthToken(r.token);
    return r.user;
  },

  async login(email: string, password: string) {
    const r = await apiRequest<{ ok: boolean; token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setAuthToken(r.token);
    return r.user;
  },

  async startGuestSession(opts?: { city?: string; diet?: DietType; allergens?: string[] }) {
    const r = await apiRequest<{ ok: boolean; token: string; user: UserProfile }>('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify(opts ?? {}),
    });
    setAuthToken(r.token);
    return r.user;
  },

  async logout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } finally {
      setAuthToken(null);
    }
  },

  async getProfile() {
    const r = await apiRequest<{ ok: boolean; data: UserProfile }>('/api/profile');
    return r.data;
  },

  async updateProfile(patch: Partial<{
    name: string;
    city: string;
    deliveryAddress: string;
    diet: DietType;
    jainOptions: JainModeOptions;
    allergens: string[];
    budget: number | null;
    spicePreference: number;
    preferences: Partial<UserPreferences>;
  }>) {
    const r = await apiRequest<{ ok: boolean; data: UserProfile; token?: string }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    if (r.token) setAuthToken(r.token);
    return r.data;
  },

  async searchRestaurants(params: {
    city?: string;
    cuisine?: string;
    query?: string;
    openOnly?: boolean;
    maxPriceBand?: number;
    minRating?: number;
    limit?: number;
  }) {
    const qs = new URLSearchParams();
    if (params.city) qs.set('city', params.city);
    if (params.cuisine) qs.set('cuisine', params.cuisine);
    if (params.query) qs.set('query', params.query);
    if (params.openOnly) qs.set('openOnly', 'true');
    if (params.maxPriceBand) qs.set('maxPriceBand', String(params.maxPriceBand));
    if (params.minRating) qs.set('minRating', String(params.minRating));
    if (params.limit) qs.set('limit', String(params.limit));
    const r = await apiRequest<{
      ok: boolean;
      data: { totalMatches: number; returnedCount: number; restaurants: Array<Restaurant & { estimatedMinutesFrom15mPrep: number; distanceKm: number; untrustedTextFlagged?: boolean }> };
    }>(`/api/restaurants?${qs.toString()}`);
    return r.data;
  },

  async getMenu(restaurantId: string, opts?: { safeOnly?: boolean; maxPrice?: number; maxSpiceLevel?: number; maxPrepMinutes?: number; search?: string; groupRoomId?: string }) {
    const qs = new URLSearchParams();
    if (opts?.safeOnly) qs.set('safeOnly', 'true');
    if (opts?.maxPrice) qs.set('maxPrice', String(opts.maxPrice));
    if (opts?.maxSpiceLevel !== undefined) qs.set('maxSpiceLevel', String(opts.maxSpiceLevel));
    if (opts?.maxPrepMinutes) qs.set('maxPrepMinutes', String(opts.maxPrepMinutes));
    if (opts?.search) qs.set('search', opts.search);
    if (opts?.groupRoomId) qs.set('groupRoomId', opts.groupRoomId);
    const r = await apiRequest<{
      ok: boolean;
      data: {
        restaurant: Restaurant & { estimatedMinutesFrom15mPrep: number; distanceKm: number; untrustedTextFlagged?: boolean };
        activeSafetyProfile: { diet: string; allergens: string[]; scope: 'individual' | 'group' };
        totalDishes: number;
        safeCount: number;
        blockedCount: number;
        dishes: Dish[];
      };
    }>(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu?${qs.toString()}`);
    return r.data;
  },

  async getCart(groupRoomId?: string) {
    const qs = groupRoomId ? `?groupRoomId=${encodeURIComponent(groupRoomId)}` : '';
    const r = await apiRequest<{ ok: boolean; data: { cart: CartDTO } }>(`/api/cart${qs}`);
    return r.data.cart;
  },

  async addToCart(payload: { dishId: string; quantity?: number; clearExistingRestaurant?: boolean; groupRoomId?: string }) {
    const r = await apiRequest<{ ok: boolean; data: { cart: CartDTO; addedDish: string; quantity: number; invalidatedPreview: boolean } }>('/api/cart/items', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return r.data;
  },

  async updateCartItem(itemId: string, quantity: number, groupRoomId?: string) {
    const r = await apiRequest<{ ok: boolean; data: { cart: CartDTO } }>(`/api/cart/items/${encodeURIComponent(itemId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity, groupRoomId }),
    });
    return r.data.cart;
  },

  async removeCartItem(itemId: string, groupRoomId?: string) {
    const qs = groupRoomId ? `?groupRoomId=${encodeURIComponent(groupRoomId)}` : '';
    const r = await apiRequest<{ ok: boolean; data: { cart: CartDTO } }>(`/api/cart/items/${encodeURIComponent(itemId)}${qs}`, {
      method: 'DELETE',
    });
    return r.data.cart;
  },

  async clearCart(groupRoomId?: string) {
    const r = await apiRequest<{ ok: boolean; data: { cart: CartDTO } }>('/api/cart/clear', {
      method: 'POST',
      body: JSON.stringify({ groupRoomId }),
    });
    return r.data.cart;
  },

  async listGroups() {
    const r = await apiRequest<{ ok: boolean; data: GroupRoomDTO[] }>('/api/groups');
    return r.data;
  },

  async createGroup(name: string) {
    const r = await apiRequest<{ ok: boolean; data: GroupRoomDTO }>('/api/groups', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
    return r.data;
  },

  async joinGroup(code: string) {
    const r = await apiRequest<{ ok: boolean; data: GroupRoomDTO }>('/api/groups/join', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
    return r.data;
  },

  async addGroupMember(roomId: string, member: { name: string; diet: DietType; allergens: string[] }) {
    const r = await apiRequest<{ ok: boolean; data: GroupRoomDTO }>(`/api/groups/${encodeURIComponent(roomId)}/members`, {
      method: 'POST',
      body: JSON.stringify(member),
    });
    return r.data;
  },

  async removeGroupMember(roomId: string, memberId: string) {
    const r = await apiRequest<{ ok: boolean; data: GroupRoomDTO }>(`/api/groups/${encodeURIComponent(roomId)}/members/${encodeURIComponent(memberId)}`, {
      method: 'DELETE',
    });
    return r.data;
  },

  async previewOrder(groupRoomId?: string) {
    const r = await apiRequest<{ ok: boolean; data: OrderPreviewDTO }>('/api/orders/preview', {
      method: 'POST',
      body: JSON.stringify({ groupRoomId }),
    });
    return r.data;
  },

  async placeOrder(payload: { confirmationId: string; highValueConfirmed?: boolean; idempotencyKey?: string; paymentMode?: 'COD' | 'UPI_DEMO' | 'CARD_DEMO' }) {
    const r = await apiRequest<{ ok: boolean; data: OrderDTO }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return r.data;
  },

  async listOrders() {
    const r = await apiRequest<{ ok: boolean; data: OrderDTO[] }>('/api/orders');
    return r.data;
  },

  async cancelOrder(orderId: string, reason?: string) {
    const r = await apiRequest<{ ok: boolean; data: OrderDTO }>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    return r.data;
  },

  async advanceOrder(orderId: string) {
    const r = await apiRequest<{ ok: boolean; data: OrderDTO }>(`/api/orders/${encodeURIComponent(orderId)}/advance`, {
      method: 'POST',
    });
    return r.data;
  },

  async getChatHistory() {
    const r = await apiRequest<{ ok: boolean; data: ChatMessageDTO[] }>('/api/agent/history');
    return r.data;
  },

  async clearChatHistory() {
    await apiRequest('/api/agent/history', { method: 'DELETE' });
  },

  async getMcpTools() {
    return apiRequest<{
      ok: boolean;
      endpoint: string;
      transport: string;
      authScheme: string;
      tools: McpToolSchema[];
    }>('/api/mcp/tools');
  },

  async executeMcpTool(name: string, args: Record<string, unknown>) {
    return apiRequest<{
      ok: boolean;
      tool: string;
      durationMs: number;
      result: unknown;
    }>('/api/mcp/execute', {
      method: 'POST',
      body: JSON.stringify({ name, arguments: args }),
    });
  },

  async listEvalRuns() {
    const r = await apiRequest<{ ok: boolean; data: EvalRunDTO[] }>('/api/eval/runs');
    return r.data;
  },

  async runEval(mode: 'deterministic' | 'full_agent', maxAgentCases = 5) {
    const r = await apiRequest<{ ok: boolean; data: EvalRunDTO }>('/api/eval/run', {
      method: 'POST',
      body: JSON.stringify({ mode, maxAgentCases }),
    });
    return r.data;
  },

  async getFoodDna() {
    const r = await apiRequest<{ ok: boolean; data: FoodDnaDTO }>('/api/intelligence/food-dna');
    return r.data;
  },

  async getFirewallAudit() {
    const r = await apiRequest<{ ok: boolean; data: FirewallAuditDTO }>('/api/intelligence/firewall');
    return r.data;
  },

  async searchDishes(q: string, limit = 16) {
    const qs = new URLSearchParams();
    if (q.trim()) qs.set('q', q.trim());
    qs.set('limit', String(limit));
    const r = await apiRequest<{
      ok: boolean;
      data: Array<{
        id: string;
        name: string;
        restaurantId: string;
        restaurantName: string;
        city: string;
        vegType: 'veg' | 'egg' | 'nonveg';
        jainFriendly: boolean;
        allergens: string[];
        price: number;
      }>;
    }>(`/api/intelligence/dishes/search?${qs.toString()}`);
    return r.data;
  },

  async optimizeBudget(payload: {
    budget: number;
    city?: string;
    cuisine?: string;
    groupRoomId?: string;
  }) {
    const r = await apiRequest<{ ok: boolean; data: BudgetComboDTO[] }>(
      '/api/intelligence/budget-optimizer',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return r.data;
  },

  async simulateWhatIf(payload: {
    budgetDelta?: number;
    simulatedBudget?: number;
    simulatedDiet?: DietType;
    simulatedAllergens?: string[];
    city?: string;
  }) {
    const r = await apiRequest<{ ok: boolean; data: WhatIfResultDTO }>(
      '/api/intelligence/what-if',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return r.data;
  },

  async inspectIngredients(dishId: string, question = '') {
    const r = await apiRequest<{ ok: boolean; data: IngredientDetectiveDTO }>(
      '/api/intelligence/ingredient-detective',
      {
        method: 'POST',
        body: JSON.stringify({ dishId, question }),
      }
    );
    return r.data;
  },

  // Fetch-based SSE streaming for Genie AI Agent (keeps Bearer token in Authorization header)
  async streamAgentChat(
    payload: { message: string; groupRoomId?: string },
    onEvent: (type: string, data: Record<string, unknown>) => void,
    signal?: AbortSignal
  ): Promise<void> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (memoryToken) headers.Authorization = `Bearer ${memoryToken}`;

    const res = await fetch('/api/agent/chat', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal,
    });
    if (!res.ok || !res.body) {
      let msg = `Stream failed (${res.status})`;
      try {
        const j = await res.json();
        if (j?.message) msg = j.message;
      } catch {
        // ignore
      }
      throw new ApiError(msg, res.status);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        let eventType = 'message';
        let dataStr = '';
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) eventType = line.slice(6).trim();
          else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
        }
        if (dataStr) {
          try {
            onEvent(eventType, JSON.parse(dataStr) as Record<string, unknown>);
          } catch {
            // skip malformed frame
          }
        }
      }
    }
  },

  // Fetch-based SSE stream for live order tracking with Authorization header
  subscribeOrderStream(
    orderId: string,
    onSnapshot: (order: OrderDTO) => void,
    onEvent: (event: OrderEventDTO, order: OrderDTO) => void,
    onStatusChange?: (connected: boolean) => void
  ): () => void {
    const controller = new AbortController();
    let closed = false;
    let attempt = 0;

    async function connect() {
      while (!closed) {
        try {
          const headers: Record<string, string> = {};
          if (memoryToken) headers.Authorization = `Bearer ${memoryToken}`;
          const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/events`, {
            headers,
            signal: controller.signal,
          });
          if (!res.ok || !res.body) {
            onStatusChange?.(false);
            if (res.status === 401 || res.status === 403 || res.status === 404) return;
            throw new Error(`HTTP ${res.status}`);
          }
          attempt = 0;
          onStatusChange?.(true);

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';

          while (!closed) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const blocks = buffer.split('\n\n');
            buffer = blocks.pop() ?? '';
            for (const block of blocks) {
              if (block.startsWith(':')) continue;
              let eventType = 'message';
              let dataStr = '';
              for (const line of block.split('\n')) {
                if (line.startsWith('event:')) eventType = line.slice(6).trim();
                else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
              }
              if (!dataStr) continue;
              const parsed = JSON.parse(dataStr);
              if (eventType === 'snapshot') onSnapshot(parsed as OrderDTO);
              else if (eventType === 'order_event') onEvent(parsed.event as OrderEventDTO, parsed.order as OrderDTO);
            }
          }
        } catch {
          if (closed) return;
          onStatusChange?.(false);
          attempt++;
          const wait = Math.min(10000, 1000 * 2 ** Math.min(attempt, 4));
          await new Promise((r) => setTimeout(r, wait));
        }
      }
    }

    connect();
    return () => {
      closed = true;
      controller.abort();
    };
  },
};
