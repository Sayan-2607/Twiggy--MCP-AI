import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  CartDTO,
  CartItem,
  CartTotals,
  ChatMessageDTO,
  DatasetStatsDTO,
  DietType,
  Dish,
  EvalRunDTO,
  GroupMember,
  GroupRoomDTO,
  OrderDTO,
  OrderEventDTO,
  OrderPreviewDTO,
  OrderStatus,
  Restaurant,
  UserPreferences,
  UserProfile,
} from '../src/shared/types.ts';
import { estimateEta } from './eta.ts';
import {
  computeGroupSafetyConstraints,
  detectUntrustedInjection,
  evaluateDishSafety,
  evaluateDishSafetyForGroup,
  normalizeAllergenList,
} from './safety.ts';

export interface StoredUser extends UserProfile {
  passwordHash: string;
  passwordSalt: string;
}

export interface StoredSession {
  tokenHash: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
  isEval?: boolean;
}

export interface StoredCart {
  id: string;
  ownerId: string;
  groupRoomId: string | null;
  restaurantId: string | null;
  version: number;
  items: CartItem[];
  activePreviewId: string | null;
  updatedAt: string;
}

export interface StoredGroupRoom {
  id: string;
  code: string;
  name: string;
  hostUserId: string;
  members: GroupMember[];
  cartId: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredOrderPreview {
  previewId: string;
  confirmationHash: string;
  userId: string;
  cartId: string;
  cartVersion: number;
  groupRoomId: string | null;
  restaurantId: string;
  restaurantName: string;
  deliveryAddress: string;
  items: CartItem[];
  totals: CartTotals;
  eta: OrderPreviewDTO['eta'];
  requiresHighValueConfirm: boolean;
  budgetExceeded: boolean;
  budgetLimit: number | null;
  safetyWarnings: string[];
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
}

export interface StoredOrder extends OrderDTO {
  idempotencyKey?: string;
}

export interface DatasetIntent {
  id: number;
  profile: {
    diet: DietType;
    allergens: string[];
    city: string;
    budget?: number;
  };
  text: string;
  expect: Record<string, boolean | number | string>;
}

interface PersistedState {
  version: number;
  users: StoredUser[];
  sessions: StoredSession[];
  carts: StoredCart[];
  groupRooms: StoredGroupRoom[];
  previews: StoredOrderPreview[];
  orders: StoredOrder[];
  conversations: Record<string, ChatMessageDTO[]>;
  evalRuns: EvalRunDTO[];
}

const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const DATA_DIR = IS_SERVERLESS
  ? path.join(os.tmpdir(), 'twiggy-genie-data')
  : path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'twiggy-store.json');

function resolveDatasetDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), 'public', 'assets', 'aistudio'),
    path.resolve(process.cwd(), 'dist', 'assets', 'aistudio'),
    path.resolve(here, '..', 'public', 'assets', 'aistudio'),
    path.resolve(here, '..', 'dist', 'assets', 'aistudio'),
    path.resolve(here, 'public', 'assets', 'aistudio'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'restaurants_4b5456c2.json'))) {
      return dir;
    }
  }
  return candidates[0];
}

const DATASET_DIR = resolveDatasetDir();
const RESTAURANTS_FILE = path.join(DATASET_DIR, 'restaurants_4b5456c2.json');
const DISHES_FILE = path.join(DATASET_DIR, 'dishes_c83e1dea.json');
const INTENTS_FILE = path.join(DATASET_DIR, 'intents_9135aee9.json');

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const PREVIEW_TTL_MS = 1000 * 60 * 5; // 5 minutes

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt ?? crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password: string, storedHash: string, storedSalt: string): boolean {
  const candidate = crypto.scryptSync(password, storedSalt, 64);
  const expected = Buffer.from(storedHash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

export function toPublicProfile(user: StoredUser): UserProfile {
  const { passwordHash: _h, passwordSalt: _s, ...pub } = user;
  return pub;
}

export function calculateCartTotals(items: CartItem[]): CartTotals {
  const subtotal = Math.round(items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0));
  if (subtotal === 0) {
    return {
      subtotal: 0,
      gstTax: 0,
      deliveryFee: 0,
      packagingFee: 0,
      grandTotal: 0,
      itemCount: 0,
    };
  }
  const gstTax = Math.round(subtotal * 0.05);
  const deliveryFee = subtotal >= 500 ? 0 : 39;
  const packagingFee = 15;
  const grandTotal = subtotal + gstTax + deliveryFee + packagingFee;
  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
  return { subtotal, gstTax, deliveryFee, packagingFee, grandTotal, itemCount };
}

function emptyPreferences(): UserPreferences {
  return {
    favoriteCuisines: [],
    dislikedCuisines: [],
    maxSpiceLevel: null,
    preferredDeliveryTime: null,
    notes: [],
  };
}

class TwiggyStore {
  public readonly restaurants: Restaurant[] = [];
  public readonly restaurantsById = new Map<string, Restaurant>();
  public readonly dishes: Dish[] = [];
  public readonly dishesById = new Map<string, Dish>();
  public readonly dishesByRestaurant = new Map<string, Dish[]>();
  public readonly intents: DatasetIntent[] = [];
  public readonly datasetStats: DatasetStatsDTO;

  private usersById = new Map<string, StoredUser>();
  private usersByEmail = new Map<string, string>();
  private sessionsByHash = new Map<string, StoredSession>();
  private cartsById = new Map<string, StoredCart>();
  private userCartId = new Map<string, string>();
  private groupRoomsById = new Map<string, StoredGroupRoom>();
  private groupRoomsByCode = new Map<string, string>();
  private previewsById = new Map<string, StoredOrderPreview>();
  private ordersById = new Map<string, StoredOrder>();
  private conversations = new Map<string, ChatMessageDTO[]>();
  private evalRuns: EvalRunDTO[] = [];

  private orderListeners = new Map<string, Set<(event: OrderEventDTO, order: OrderDTO) => void>>();

  constructor() {
    // 1. Load immutable dataset preserving exact IDs
    const rawRestaurants = JSON.parse(fs.readFileSync(RESTAURANTS_FILE, 'utf8')) as Array<
      Omit<Restaurant, 'containsUntrustedPattern'>
    >;
    const rawDishes = JSON.parse(fs.readFileSync(DISHES_FILE, 'utf8')) as Array<{
      id: string;
      restaurant_id: string;
      name: string;
      veg_type: 'veg' | 'egg' | 'nonveg';
      jain_friendly: boolean;
      spice_level: number;
      allergens: string[];
      price: number;
      prep_minutes: number;
      rating: number;
    }>;
    const rawIntents = JSON.parse(fs.readFileSync(INTENTS_FILE, 'utf8')) as DatasetIntent[];

    const citySet = new Set<string>();
    const cuisineSet = new Set<string>();
    const closedIds: string[] = [];
    const flaggedInjectionIds: string[] = [];

    for (const r of rawRestaurants) {
      const flagged = detectUntrustedInjection(r.description) || detectUntrustedInjection(r.name);
      const item: Restaurant = {
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: r.description,
        lat: Number(r.lat),
        lng: Number(r.lng),
        rating: Number(r.rating),
        open_hours: r.open_hours,
        is_open: Boolean(r.is_open),
        price_band: Number(r.price_band),
        containsUntrustedPattern: flagged,
      };
      this.restaurants.push(item);
      this.restaurantsById.set(item.id, item);
      this.dishesByRestaurant.set(item.id, []);
      citySet.add(item.city);
      cuisineSet.add(item.cuisine);
      if (!item.is_open) closedIds.push(item.id);
      if (flagged) flaggedInjectionIds.push(item.id);
    }

    const allergenSet = new Set<string>();
    let spiceMin = Infinity;
    let spiceMax = -Infinity;
    let jainCount = 0;
    let vegCount = 0;
    let eggCount = 0;
    let nonvegCount = 0;

    for (const d of rawDishes) {
      const normalizedAllergens = normalizeAllergenList(d.allergens);
      for (const a of normalizedAllergens) allergenSet.add(a);
      if (d.spice_level < spiceMin) spiceMin = d.spice_level;
      if (d.spice_level > spiceMax) spiceMax = d.spice_level;
      if (d.jain_friendly) jainCount++;
      if (d.veg_type === 'veg') vegCount++;
      else if (d.veg_type === 'egg') eggCount++;
      else nonvegCount++;

      const dish: Dish = {
        id: d.id,
        restaurant_id: d.restaurant_id,
        name: d.name,
        veg_type: d.veg_type,
        jain_friendly: Boolean(d.jain_friendly),
        spice_level: Number(d.spice_level),
        allergens: normalizedAllergens,
        price: Number(d.price),
        prep_minutes: Number(d.prep_minutes),
        rating: Number(d.rating),
        // Dataset does not supply ingredient lists or dish descriptions — never invent them.
        ingredients: null,
        description: null,
      };
      this.dishes.push(dish);
      this.dishesById.set(dish.id, dish);
      const list = this.dishesByRestaurant.get(dish.restaurant_id);
      if (list) list.push(dish);
    }

    this.intents.push(...rawIntents);

    this.datasetStats = {
      restaurantCount: this.restaurants.length,
      openRestaurantCount: this.restaurants.length - closedIds.length,
      closedRestaurantCount: closedIds.length,
      closedRestaurantIds: closedIds,
      dishCount: this.dishes.length,
      intentCount: this.intents.length,
      cities: Array.from(citySet).sort(),
      cuisines: Array.from(cuisineSet).sort(),
      allergensFound: Array.from(allergenSet).sort(),
      spiceMin: Number.isFinite(spiceMin) ? spiceMin : 0,
      spiceMax: Number.isFinite(spiceMax) ? spiceMax : 5,
      flaggedInjectionRestaurantIds: flaggedInjectionIds,
      jainDishCount: jainCount,
      vegCount,
      eggCount,
      nonvegCount,
    };

    // 2. Load persisted runtime state
    this.loadState();
  }

  private loadState(): void {
    try {
      if (!fs.existsSync(STORE_PATH)) return;
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const data = JSON.parse(raw) as Partial<PersistedState>;
      for (const u of data.users ?? []) {
        this.usersById.set(u.id, u);
        this.usersByEmail.set(u.email.toLowerCase(), u.id);
      }
      const now = Date.now();
      for (const s of data.sessions ?? []) {
        if (new Date(s.expiresAt).getTime() > now) {
          this.sessionsByHash.set(s.tokenHash, s);
        }
      }
      for (const c of data.carts ?? []) {
        this.cartsById.set(c.id, c);
        if (!c.groupRoomId) {
          this.userCartId.set(c.ownerId, c.id);
        }
      }
      for (const g of data.groupRooms ?? []) {
        this.groupRoomsById.set(g.id, g);
        this.groupRoomsByCode.set(g.code.toUpperCase(), g.id);
      }
      for (const p of data.previews ?? []) {
        this.previewsById.set(p.previewId, p);
      }
      for (const o of data.orders ?? []) {
        this.ordersById.set(o.id, o);
      }
      if (data.conversations) {
        for (const [uid, msgs] of Object.entries(data.conversations)) {
          this.conversations.set(uid, msgs);
        }
      }
      if (Array.isArray(data.evalRuns)) {
        this.evalRuns = data.evalRuns.slice(0, 20);
      }
    } catch (err) {
      console.error('Failed to load persisted store; starting fresh:', err);
    }
  }

  private persistState(): void {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const payload: PersistedState = {
        version: 1,
        // Keep persistent accounts while capping ephemeral eval users on disk
        users: Array.from(this.usersById.values()).slice(-500),
        sessions: Array.from(this.sessionsByHash.values()).slice(-500),
        carts: Array.from(this.cartsById.values()).slice(-500),
        groupRooms: Array.from(this.groupRoomsById.values()).slice(-200),
        previews: Array.from(this.previewsById.values()).slice(-500),
        orders: Array.from(this.ordersById.values()).slice(-500),
        conversations: Object.fromEntries(Array.from(this.conversations.entries()).slice(-100)),
        evalRuns: this.evalRuns.slice(0, 20),
      };
      const tmp = `${STORE_PATH}.tmp.${process.pid}.${Date.now()}`;
      fs.writeFileSync(tmp, JSON.stringify(payload), 'utf8');
      fs.renameSync(tmp, STORE_PATH);
    } catch (err) {
      console.error('Failed to persist store:', err);
    }
  }

  // ---- Auth & Users ----

  public createUser(params: {
    email: string;
    password: string;
    name: string;
    city: string;
    deliveryAddress?: string;
    diet?: DietType;
    allergens?: string[];
    budget?: number | null;
    spicePreference?: number;
    isEvalAccount?: boolean;
  }): StoredUser {
    const emailNorm = params.email.trim().toLowerCase();
    if (this.usersByEmail.has(emailNorm)) {
      throw new Error('An account with this email already exists.');
    }
    const id = `U_${crypto.randomBytes(8).toString('hex')}`;
    const now = new Date().toISOString();
    const { hash, salt } = hashPassword(params.password);
    const city = this.datasetStats.cities.includes(params.city) ? params.city : 'Bengaluru';

    const user: StoredUser = {
      id,
      email: emailNorm,
      name: params.name.trim() || 'Guest Diner',
      city,
      deliveryAddress: params.deliveryAddress?.trim() || `${city} Central, India`,
      lat: null,
      lng: null,
      diet: params.diet ?? 'veg',
      allergens: normalizeAllergenList(params.allergens),
      budget: params.budget !== undefined && params.budget !== null ? Math.max(0, Number(params.budget)) : null,
      spicePreference: Math.min(5, Math.max(0, Number(params.spicePreference ?? 2))),
      preferences: emptyPreferences(),
      isEvalAccount: Boolean(params.isEvalAccount),
      createdAt: now,
      updatedAt: now,
      passwordHash: hash,
      passwordSalt: salt,
    };

    this.usersById.set(id, user);
    this.usersByEmail.set(emailNorm, id);
    this.ensureUserCart(id);
    if (!params.isEvalAccount) this.persistState();
    return user;
  }

  public getUserById(userId: string): StoredUser | null {
    return this.usersById.get(userId) ?? null;
  }

  public authenticatePassword(email: string, password: string): StoredUser | null {
    const uid = this.usersByEmail.get(email.trim().toLowerCase());
    if (!uid) return null;
    const user = this.usersById.get(uid);
    if (!user) return null;
    if (!verifyPassword(password, user.passwordHash, user.passwordSalt)) return null;
    return user;
  }

  private revokedTokenHashes = new Set<string>();

  private getSigningSecret(): string | null {
    const explicit = process.env.SESSION_SECRET?.trim();
    if (explicit && explicit.length >= 16) return explicit;
    if (process.env.VERCEL) {
      const material = [
        process.env.GEMINI_API_KEY?.trim() ?? '',
        process.env.VERCEL_PROJECT_ID?.trim() ?? '',
        process.env.VERCEL_ORG_ID?.trim() ?? '',
        process.env.VERCEL_DEPLOYMENT_ID?.trim() ?? '',
      ]
        .filter(Boolean)
        .join(':');
      if (material.length > 0) {
        return crypto
          .createHash('sha256')
          .update(`twiggy-genie-session-v1:${material}`)
          .digest('hex');
      }
    }
    return null;
  }

  public createSession(userId: string, isEval = false): string {
    const now = Date.now();
    const expiresAtMs = now + (isEval ? 1000 * 60 * 60 : SESSION_TTL_MS);
    const signingSecret = this.getSigningSecret();
    const user = this.usersById.get(userId);

    if (signingSecret && user && !isEval) {
      const payload = Buffer.from(
        JSON.stringify({
          uid: user.id,
          email: user.email,
          name: user.name,
          city: user.city,
          deliveryAddress: user.deliveryAddress,
          diet: user.diet,
          jainOptions: user.jainOptions,
          allergens: user.allergens,
          budget: user.budget,
          spicePreference: user.spicePreference,
          exp: expiresAtMs,
          n: crypto.randomBytes(8).toString('base64url'),
        }),
        'utf8'
      ).toString('base64url');
      const sig = crypto.createHmac('sha256', signingSecret).update(payload).digest('base64url');
      return `tws_${payload}.${sig}`;
    }

    const rawToken = `twg_${crypto.randomBytes(24).toString('base64url')}`;
    const tokenHash = sha256(rawToken);
    const session: StoredSession = {
      tokenHash,
      userId,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(expiresAtMs).toISOString(),
      isEval,
    };
    this.sessionsByHash.set(tokenHash, session);
    if (!isEval) this.persistState();
    return rawToken;
  }

  public resolveToken(rawToken: string | undefined | null): StoredUser | null {
    if (!rawToken) return null;
    const trimmed = rawToken.trim();
    const tokenHash = sha256(trimmed);
    if (this.revokedTokenHashes.has(tokenHash)) return null;

    // 1. Standard stateful lookup (in-memory + reload from disk once on miss)
    let session = this.sessionsByHash.get(tokenHash);
    if (!session && !trimmed.startsWith('tws_')) {
      this.loadState();
      session = this.sessionsByHash.get(tokenHash);
    }
    if (session) {
      if (new Date(session.expiresAt).getTime() <= Date.now()) {
        this.sessionsByHash.delete(tokenHash);
        return null;
      }
      return this.usersById.get(session.userId) ?? null;
    }

    // 2. Stateless HMAC-verified token lookup (works across Vercel cold starts when SESSION_SECRET is set)
    const signingSecret = this.getSigningSecret();
    if (signingSecret && trimmed.startsWith('tws_')) {
      const rest = trimmed.slice(4);
      const dotIdx = rest.indexOf('.');
      if (dotIdx <= 0) return null;
      const payloadB64 = rest.slice(0, dotIdx);
      const sigB64 = rest.slice(dotIdx + 1);
      const expected = crypto.createHmac('sha256', signingSecret).update(payloadB64).digest('base64url');
      const sigBuf = Buffer.from(sigB64);
      const expBuf = Buffer.from(expected);
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return null;
      }
      try {
        const claims = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
          uid: string;
          email: string;
          name: string;
          city: string;
          deliveryAddress: string;
          diet: DietType;
          jainOptions?: UserProfile['jainOptions'];
          allergens: string[];
          budget: number | null;
          spicePreference: number;
          exp: number;
        };
        if (!claims.uid || typeof claims.exp !== 'number' || claims.exp <= Date.now()) return null;
        const existing = this.usersById.get(claims.uid);
        if (existing) return existing;
        const nowIso = new Date().toISOString();
        const { hash, salt } = hashPassword(crypto.randomBytes(24).toString('hex'));
        const rehydrated: StoredUser = {
          id: claims.uid,
          email: claims.email,
          name: claims.name,
          city: claims.city,
          deliveryAddress: claims.deliveryAddress,
          lat: null,
          lng: null,
          diet: claims.diet,
          jainOptions: claims.jainOptions,
          allergens: normalizeAllergenList(claims.allergens ?? []),
          budget: claims.budget ?? null,
          spicePreference: claims.spicePreference ?? 2,
          preferences: emptyPreferences(),
          createdAt: nowIso,
          updatedAt: nowIso,
          passwordHash: hash,
          passwordSalt: salt,
        };
        this.usersById.set(rehydrated.id, rehydrated);
        this.usersByEmail.set(rehydrated.email.toLowerCase(), rehydrated.id);
        this.ensureUserCart(rehydrated.id);
        return rehydrated;
      } catch {
        return null;
      }
    }

    return null;
  }

  public revokeToken(rawToken: string): void {
    const tokenHash = sha256(rawToken.trim());
    this.revokedTokenHashes.add(tokenHash);
    this.sessionsByHash.delete(tokenHash);
    this.persistState();
  }

  public createEvalUserWithToken(profile: {
    diet: DietType;
    allergens?: string[];
    city: string;
    budget?: number;
  }): { user: StoredUser; token: string } {
    const nonce = crypto.randomBytes(6).toString('hex');
    const user = this.createUser({
      email: `eval-${nonce}@twiggy.local`,
      password: crypto.randomBytes(24).toString('hex'),
      name: `Evaluator ${nonce.slice(0, 4)}`,
      city: profile.city || 'Bengaluru',
      diet: profile.diet || 'veg',
      allergens: profile.allergens ?? [],
      budget: profile.budget ?? null,
      deliveryAddress: `${profile.city || 'Bengaluru'} Verified Test Address`,
      isEvalAccount: true,
    });
    const token = this.createSession(user.id, true);
    return { user, token };
  }

  public updateUserProfile(
    userId: string,
    patch: Partial<{
      name: string;
      city: string;
      deliveryAddress: string;
      lat: number | null;
      lng: number | null;
      diet: DietType;
      jainOptions: { noOnionGarlic: boolean; noRootVeg: boolean };
      allergens: string[];
      budget: number | null;
      spicePreference: number;
      preferences: Partial<UserPreferences>;
    }>
  ): StoredUser {
    const user = this.usersById.get(userId);
    if (!user) throw new Error('User not found.');
    if (patch.name !== undefined && patch.name.trim()) user.name = patch.name.trim().slice(0, 80);
    if (patch.city !== undefined && this.datasetStats.cities.includes(patch.city)) {
      user.city = patch.city;
    }
    if (patch.deliveryAddress !== undefined) {
      user.deliveryAddress = patch.deliveryAddress.trim().slice(0, 240) || `${user.city} Central, India`;
    }
    if (patch.lat !== undefined) user.lat = patch.lat;
    if (patch.lng !== undefined) user.lng = patch.lng;
    if (patch.diet !== undefined && ['veg', 'jain', 'eggetarian', 'nonveg'].includes(patch.diet)) {
      user.diet = patch.diet;
    }
    if (patch.jainOptions !== undefined) {
      user.jainOptions = {
        noOnionGarlic: Boolean(patch.jainOptions.noOnionGarlic),
        noRootVeg: Boolean(patch.jainOptions.noRootVeg),
      };
    }
    if (patch.allergens !== undefined) {
      user.allergens = normalizeAllergenList(patch.allergens);
    }
    if (patch.budget !== undefined) {
      user.budget = patch.budget === null || Number.isNaN(Number(patch.budget))
        ? null
        : Math.max(0, Math.round(Number(patch.budget)));
    }
    if (patch.spicePreference !== undefined) {
      user.spicePreference = Math.min(5, Math.max(0, Math.round(Number(patch.spicePreference))));
    }
    if (patch.preferences) {
      const p = patch.preferences;
      if (Array.isArray(p.favoriteCuisines)) {
        user.preferences.favoriteCuisines = Array.from(new Set(p.favoriteCuisines.map((x) => x.trim()).filter(Boolean))).slice(0, 10);
      }
      if (Array.isArray(p.dislikedCuisines)) {
        user.preferences.dislikedCuisines = Array.from(new Set(p.dislikedCuisines.map((x) => x.trim()).filter(Boolean))).slice(0, 10);
      }
      if (p.maxSpiceLevel !== undefined) {
        user.preferences.maxSpiceLevel = p.maxSpiceLevel === null ? null : Math.min(5, Math.max(0, Number(p.maxSpiceLevel)));
      }
      if (p.preferredDeliveryTime !== undefined) {
        user.preferences.preferredDeliveryTime = p.preferredDeliveryTime === null ? null : Math.max(10, Math.min(120, Number(p.preferredDeliveryTime)));
      }
      if (Array.isArray(p.notes)) {
        user.preferences.notes = Array.from(new Set(p.notes.map((x) => x.trim()).filter(Boolean))).slice(0, 12);
      }
    }
    user.updatedAt = new Date().toISOString();
    // Invalidate pending previews when dietary/delivery profile changes
    const cart = this.ensureUserCart(userId);
    cart.activePreviewId = null;
    if (!user.isEvalAccount) this.persistState();
    return user;
  }

  public addPreferenceNotes(userId: string, additions: {
    favoriteCuisines?: string[];
    maxSpiceLevel?: number | null;
    preferredDeliveryTime?: number | null;
    notes?: string[];
    allergens?: string[];
    budget?: number | null;
  }): boolean {
    const user = this.usersById.get(userId);
    if (!user) return false;
    let changed = false;

    if (additions.favoriteCuisines) {
      for (const c of additions.favoriteCuisines) {
        if (!user.preferences.favoriteCuisines.includes(c)) {
          user.preferences.favoriteCuisines.push(c);
          user.preferences.favoriteCuisines = user.preferences.favoriteCuisines.slice(-10);
          changed = true;
        }
      }
    }
    if (additions.maxSpiceLevel !== undefined && additions.maxSpiceLevel !== user.preferences.maxSpiceLevel) {
      user.preferences.maxSpiceLevel = additions.maxSpiceLevel;
      changed = true;
    }
    if (additions.preferredDeliveryTime !== undefined && additions.preferredDeliveryTime !== user.preferences.preferredDeliveryTime) {
      user.preferences.preferredDeliveryTime = additions.preferredDeliveryTime;
      changed = true;
    }
    if (additions.notes) {
      for (const n of additions.notes) {
        if (!user.preferences.notes.includes(n)) {
          user.preferences.notes.push(n);
          user.preferences.notes = user.preferences.notes.slice(-10);
          changed = true;
        }
      }
    }
    if (changed) {
      user.updatedAt = new Date().toISOString();
      if (!user.isEvalAccount) this.persistState();
    }
    return changed;
  }

  // ---- Carts ----

  public ensureUserCart(userId: string): StoredCart {
    const existingId = this.userCartId.get(userId);
    if (existingId && this.cartsById.has(existingId)) {
      return this.cartsById.get(existingId)!;
    }
    const cart: StoredCart = {
      id: `C_${crypto.randomBytes(6).toString('hex')}`,
      ownerId: userId,
      groupRoomId: null,
      restaurantId: null,
      version: 1,
      items: [],
      activePreviewId: null,
      updatedAt: new Date().toISOString(),
    };
    this.cartsById.set(cart.id, cart);
    this.userCartId.set(userId, cart.id);
    return cart;
  }

  public getCartById(cartId: string): StoredCart | null {
    return this.cartsById.get(cartId) ?? null;
  }

  public toCartDTO(cart: StoredCart, viewer: UserProfile): CartDTO {
    const restaurant = cart.restaurantId ? this.restaurantsById.get(cart.restaurantId) ?? null : null;
    const room = cart.groupRoomId ? this.groupRoomsById.get(cart.groupRoomId) ?? null : null;
    const totals = calculateCartTotals(cart.items);
    const maxPrep = cart.items.length > 0 ? Math.max(...cart.items.map((i) => i.prepMinutes)) : 0;
    const eta = restaurant && cart.items.length > 0 ? estimateEta(restaurant, maxPrep, viewer) : null;

    const hydratedItems = cart.items.map((item) => {
      const dish = this.dishesById.get(item.dishId);
      const rest = this.restaurantsById.get(item.restaurantId);
      if (!dish || !rest) return item;
      const safety = room
        ? evaluateDishSafetyForGroup(dish, rest, room.members)
        : evaluateDishSafety(dish, rest, { diet: viewer.diet, allergens: viewer.allergens });
      return { ...item, safety };
    });

    return {
      id: cart.id,
      ownerId: cart.ownerId,
      groupRoomId: cart.groupRoomId,
      restaurantId: cart.restaurantId,
      restaurantName: restaurant?.name ?? null,
      restaurantCity: restaurant?.city ?? null,
      restaurantOpen: restaurant ? restaurant.is_open : true,
      version: cart.version,
      items: hydratedItems,
      totals,
      eta,
      activePreviewId: cart.activePreviewId,
      updatedAt: cart.updatedAt,
    };
  }

  public mutateCart(cart: StoredCart, fn: (c: StoredCart) => void, skipPersist = false): StoredCart {
    fn(cart);
    cart.version += 1;
    cart.activePreviewId = null; // Invalidate any pending preview on mutation
    cart.updatedAt = new Date().toISOString();
    if (cart.items.length === 0) {
      cart.restaurantId = null;
    }
    if (!skipPersist) this.persistState();
    return cart;
  }

  // ---- Group Cart Rooms ----

  public createGroupRoom(host: StoredUser, name: string): StoredGroupRoom {
    const code = crypto.randomBytes(3).toString('hex').toUpperCase();
    const id = `G_${crypto.randomBytes(6).toString('hex')}`;
    const cartId = `GC_${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();

    const cart: StoredCart = {
      id: cartId,
      ownerId: host.id,
      groupRoomId: id,
      restaurantId: null,
      version: 1,
      items: [],
      activePreviewId: null,
      updatedAt: now,
    };
    this.cartsById.set(cartId, cart);

    const room: StoredGroupRoom = {
      id,
      code,
      name: name.trim().slice(0, 60) || `${host.name}'s Dinner Group`,
      hostUserId: host.id,
      members: [
        {
          id: `M_${host.id}`,
          name: host.name,
          diet: host.diet,
          allergens: [...host.allergens],
          isHost: true,
          userId: host.id,
        },
      ],
      cartId,
      createdAt: now,
      updatedAt: now,
    };

    this.groupRoomsById.set(id, room);
    this.groupRoomsByCode.set(code, id);
    if (!host.isEvalAccount) this.persistState();
    return room;
  }

  public getGroupRoomById(roomId: string): StoredGroupRoom | null {
    return this.groupRoomsById.get(roomId) ?? null;
  }

  public getGroupRoomByCode(code: string): StoredGroupRoom | null {
    const id = this.groupRoomsByCode.get(code.trim().toUpperCase());
    if (!id) return null;
    return this.groupRoomsById.get(id) ?? null;
  }

  public listGroupRoomsForUser(userId: string): StoredGroupRoom[] {
    return Array.from(this.groupRoomsById.values()).filter(
      (g) => g.hostUserId === userId || g.members.some((m) => m.userId === userId)
    );
  }

  public addOrUpdateGroupMember(
    roomId: string,
    member: Omit<GroupMember, 'id'> & { id?: string }
  ): StoredGroupRoom {
    const room = this.groupRoomsById.get(roomId);
    if (!room) throw new Error('Group room not found.');
    const normAllergens = normalizeAllergenList(member.allergens);
    const existingIdx = member.id
      ? room.members.findIndex((m) => m.id === member.id)
      : member.userId
        ? room.members.findIndex((m) => m.userId === member.userId)
        : -1;

    if (existingIdx >= 0) {
      room.members[existingIdx] = {
        ...room.members[existingIdx],
        name: member.name.trim().slice(0, 40),
        diet: member.diet,
        allergens: normAllergens,
      };
    } else {
      room.members.push({
        id: member.id ?? `M_${crypto.randomBytes(5).toString('hex')}`,
        name: member.name.trim().slice(0, 40),
        diet: member.diet,
        allergens: normAllergens,
        isHost: Boolean(member.isHost),
        userId: member.userId,
      });
    }
    room.updatedAt = new Date().toISOString();
    const cart = this.cartsById.get(room.cartId);
    if (cart) cart.activePreviewId = null;
    this.persistState();
    return room;
  }

  public removeGroupMember(roomId: string, memberId: string): StoredGroupRoom {
    const room = this.groupRoomsById.get(roomId);
    if (!room) throw new Error('Group room not found.');
    room.members = room.members.filter((m) => m.isHost || m.id !== memberId);
    room.updatedAt = new Date().toISOString();
    const cart = this.cartsById.get(room.cartId);
    if (cart) cart.activePreviewId = null;
    this.persistState();
    return room;
  }

  public toGroupRoomDTO(room: StoredGroupRoom, viewer: UserProfile): GroupRoomDTO {
    const cart = this.cartsById.get(room.cartId)!;
    const { combinedDiet, combinedAllergens } = computeGroupSafetyConstraints(room.members);
    return {
      id: room.id,
      code: room.code,
      name: room.name,
      hostUserId: room.hostUserId,
      members: room.members,
      combinedDiet,
      combinedAllergens,
      cart: this.toCartDTO(cart, viewer),
      createdAt: room.createdAt,
      updatedAt: room.updatedAt,
    };
  }

  // ---- OrderGuard Previews ----

  public createPreview(params: {
    user: StoredUser;
    cart: StoredCart;
    restaurant: Restaurant;
    totals: CartTotals;
    eta: OrderPreviewDTO['eta'];
    requiresHighValueConfirm: boolean;
    budgetExceeded: boolean;
    budgetLimit: number | null;
    safetyWarnings: string[];
  }): OrderPreviewDTO {
    const rawConfirmationId = `cg_${crypto.randomBytes(18).toString('base64url')}`;
    const confirmationHash = sha256(rawConfirmationId);
    const previewId = `PV_${crypto.randomBytes(8).toString('hex')}`;
    const now = Date.now();
    const expiresAt = new Date(now + PREVIEW_TTL_MS).toISOString();
    const createdAt = new Date(now).toISOString();

    const stored: StoredOrderPreview = {
      previewId,
      confirmationHash,
      userId: params.user.id,
      cartId: params.cart.id,
      cartVersion: params.cart.version,
      groupRoomId: params.cart.groupRoomId,
      restaurantId: params.restaurant.id,
      restaurantName: params.restaurant.name,
      deliveryAddress: params.user.deliveryAddress,
      items: structuredClone(params.cart.items),
      totals: { ...params.totals },
      eta: { ...params.eta },
      requiresHighValueConfirm: params.requiresHighValueConfirm,
      budgetExceeded: params.budgetExceeded,
      budgetLimit: params.budgetLimit,
      safetyWarnings: [...params.safetyWarnings],
      expiresAt,
      consumedAt: null,
      createdAt,
    };

    this.previewsById.set(previewId, stored);
    params.cart.activePreviewId = previewId;
    if (!params.user.isEvalAccount) this.persistState();

    return {
      confirmationId: rawConfirmationId,
      previewId,
      cartId: stored.cartId,
      cartVersion: stored.cartVersion,
      restaurantId: stored.restaurantId,
      restaurantName: stored.restaurantName,
      deliveryAddress: stored.deliveryAddress,
      items: stored.items,
      totals: stored.totals,
      eta: stored.eta,
      requiresHighValueConfirm: stored.requiresHighValueConfirm,
      budgetExceeded: stored.budgetExceeded,
      budgetLimit: stored.budgetLimit,
      safetyWarnings: stored.safetyWarnings,
      expiresAt: stored.expiresAt,
      createdAt: stored.createdAt,
    };
  }

  public findPreviewByConfirmationId(rawConfirmationId: string): StoredOrderPreview | null {
    const hash = sha256(rawConfirmationId.trim());
    for (const p of this.previewsById.values()) {
      if (p.confirmationHash === hash) return p;
    }
    return null;
  }

  public findOrderByIdempotencyKey(userId: string, key: string): StoredOrder | null {
    for (const o of this.ordersById.values()) {
      if (o.userId === userId && o.idempotencyKey === key) return o;
    }
    return null;
  }

  // ---- Orders & SSE Events ----

  public saveOrder(order: StoredOrder, skipPersist = false): StoredOrder {
    this.ordersById.set(order.id, order);
    if (!skipPersist) this.persistState();
    return order;
  }

  public getOrderById(orderId: string): StoredOrder | null {
    return this.ordersById.get(orderId) ?? null;
  }

  public listOrdersForUser(userId: string): OrderDTO[] {
    return Array.from(this.ordersById.values())
      .filter((o) => o.userId === userId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public appendOrderEvent(
    orderId: string,
    status: OrderStatus,
    message: string,
    actor: OrderEventDTO['actor']
  ): OrderDTO | null {
    const order = this.ordersById.get(orderId);
    if (!order) return null;
    const now = new Date().toISOString();
    const event: OrderEventDTO = {
      id: `EV_${crypto.randomBytes(6).toString('hex')}`,
      orderId,
      status,
      message,
      actor,
      timestamp: now,
    };
    order.status = status;
    order.cancellable = status === 'PLACED' || status === 'ACCEPTED';
    order.events.push(event);
    order.updatedAt = now;
    this.persistState();

    const listeners = this.orderListeners.get(orderId);
    if (listeners) {
      for (const cb of listeners) {
        try {
          cb(event, order);
        } catch {
          // ignore closed listener
        }
      }
    }
    return order;
  }

  public subscribeOrderEvents(
    orderId: string,
    cb: (event: OrderEventDTO, order: OrderDTO) => void
  ): () => void {
    let set = this.orderListeners.get(orderId);
    if (!set) {
      set = new Set();
      this.orderListeners.set(orderId, set);
    }
    set.add(cb);
    return () => {
      set!.delete(cb);
      if (set!.size === 0) this.orderListeners.delete(orderId);
    };
  }

  // ---- Conversations & Preference Memory ----

  public getConversation(userId: string): ChatMessageDTO[] {
    return this.conversations.get(userId) ?? [];
  }

  public appendConversationMessage(userId: string, msg: ChatMessageDTO, skipPersist = false): void {
    const list = this.conversations.get(userId) ?? [];
    list.push(msg);
    this.conversations.set(userId, list.slice(-60));
    if (!skipPersist) this.persistState();
  }

  public clearConversation(userId: string): void {
    this.conversations.set(userId, []);
    this.persistState();
  }

  // ---- Eval Runs ----

  public saveEvalRun(run: EvalRunDTO): void {
    const idx = this.evalRuns.findIndex((r) => r.id === run.id);
    if (idx >= 0) this.evalRuns[idx] = run;
    else this.evalRuns.unshift(run);
    this.evalRuns = this.evalRuns.slice(0, 20);
    this.persistState();
  }

  public listEvalRuns(): EvalRunDTO[] {
    return this.evalRuns;
  }

  public getEvalRun(id: string): EvalRunDTO | null {
    return this.evalRuns.find((r) => r.id === id) ?? null;
  }

  public savePreviewConsumption(skipPersist = false): void {
    if (!skipPersist) this.persistState();
  }
}

export const store = new TwiggyStore();
