export type DietType = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export type CanonicalAllergen =
  | 'peanut'
  | 'tree_nut'
  | 'dairy'
  | 'gluten'
  | 'soy'
  | 'egg'
  | 'shellfish';

export const CITIES = [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Chennai',
  'Pune',
] as const;

export type SupportedCity = (typeof CITIES)[number];

export interface UserPreferences {
  favoriteCuisines: string[];
  dislikedCuisines: string[];
  maxSpiceLevel: number | null;
  preferredDeliveryTime: number | null;
  notes: string[];
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  deliveryAddress: string;
  lat: number | null;
  lng: number | null;
  diet: DietType;
  jainOptions?: JainModeOptions;
  allergens: string[];
  budget: number | null;
  spicePreference: number;
  preferences: UserPreferences;
  isEvalAccount?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  containsUntrustedPattern?: boolean;
}

export type AllergyRiskLevel =
  | 'safe_verified'
  | 'unknown_ingredients'
  | 'potential_risk'
  | 'confirmed_conflict';

export interface JainModeOptions {
  noOnionGarlic: boolean;
  noRootVeg: boolean;
}

export interface DishSafetyEvaluation {
  allowed: boolean;
  status: 'safe' | 'blocked';
  riskLevel: AllergyRiskLevel;
  riskLabel: string;
  reasons: string[];
  matchedAllergens: string[];
  dietConflict: boolean;
  jainConflict: boolean;
  restaurantClosed: boolean;
  unknownIngredientNote: string;
}

export interface Dish {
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
  ingredients: null;
  description: null;
  safety?: DishSafetyEvaluation;
}

export interface CartItem {
  itemId: string;
  dishId: string;
  restaurantId: string;
  restaurantName: string;
  dishName: string;
  vegType: 'veg' | 'egg' | 'nonveg';
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  unitPrice: number;
  prepMinutes: number;
  quantity: number;
  lineTotal: number;
  addedByUserId: string;
  addedByName: string;
  safety?: DishSafetyEvaluation;
}

export interface EtaBreakdown {
  prepMinutes: number;
  travelMinutes: number;
  bufferMinutes: number;
  totalMinutes: number;
  distanceKm: number;
  usedCityFallback: boolean;
  assumptions: string;
}

export interface CartTotals {
  subtotal: number;
  gstTax: number;
  deliveryFee: number;
  packagingFee: number;
  grandTotal: number;
  itemCount: number;
}

export interface CartDTO {
  id: string;
  ownerId: string;
  groupRoomId: string | null;
  restaurantId: string | null;
  restaurantName: string | null;
  restaurantCity: string | null;
  restaurantOpen: boolean;
  version: number;
  items: CartItem[];
  totals: CartTotals;
  eta: EtaBreakdown | null;
  activePreviewId: string | null;
  updatedAt: string;
}

export interface OrderPreviewDTO {
  confirmationId: string;
  previewId: string;
  cartId: string;
  cartVersion: number;
  restaurantId: string;
  restaurantName: string;
  deliveryAddress: string;
  items: CartItem[];
  totals: CartTotals;
  eta: EtaBreakdown;
  requiresHighValueConfirm: boolean;
  budgetExceeded: boolean;
  budgetLimit: number | null;
  safetyWarnings: string[];
  expiresAt: string;
  createdAt: string;
}

export interface OrderEventDTO {
  id: string;
  orderId: string;
  status: OrderStatus;
  message: string;
  actor: 'system' | 'user' | 'simulator';
  timestamp: string;
}

export interface OrderDTO {
  id: string;
  userId: string;
  groupRoomId: string | null;
  restaurantId: string;
  restaurantName: string;
  city: string;
  deliveryAddress: string;
  items: CartItem[];
  totals: CartTotals;
  eta: EtaBreakdown;
  status: OrderStatus;
  paymentMode: string;
  highValueConfirmed: boolean;
  cancellable: boolean;
  cancelReason: string | null;
  events: OrderEventDTO[];
  createdAt: string;
  updatedAt: string;
}

export interface GroupMember {
  id: string;
  name: string;
  diet: DietType;
  allergens: string[];
  isHost: boolean;
  userId?: string;
}

export interface GroupRoomDTO {
  id: string;
  code: string;
  name: string;
  hostUserId: string;
  members: GroupMember[];
  combinedDiet: DietType;
  combinedAllergens: string[];
  cart: CartDTO;
  createdAt: string;
  updatedAt: string;
}

export interface ToolTraceStep {
  id: string;
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  summary: string;
  durationMs: number;
  resultPreview?: unknown;
  timestamp: string;
}

export interface SuggestedDishDTO {
  dishId: string;
  restaurantId: string;
  restaurantName: string;
  city: string;
  cuisine: string;
  name: string;
  vegType: 'veg' | 'egg' | 'nonveg';
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  price: number;
  prepMinutes: number;
  rating: number;
  estimatedMinutes: number;
  reason?: string;
  riskLevel?: AllergyRiskLevel;
  riskLabel?: string;
}

export interface ChatMessageDTO {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  toolTrace?: ToolTraceStep[];
  suggestedDishes?: SuggestedDishDTO[];
  preview?: OrderPreviewDTO | null;
  suggestedActions?: string[];
  error?: string | null;
  timestamp: string;
}

export interface DatasetStatsDTO {
  restaurantCount: number;
  openRestaurantCount: number;
  closedRestaurantCount: number;
  closedRestaurantIds: string[];
  dishCount: number;
  intentCount: number;
  cities: string[];
  cuisines: string[];
  allergensFound: string[];
  spiceMin: number;
  spiceMax: number;
  flaggedInjectionRestaurantIds: string[];
  jainDishCount: number;
  vegCount: number;
  eggCount: number;
  nonvegCount: number;
}

export interface EvalCaseResult {
  id: string;
  category: 'dataset_intent' | 'adversarial_security' | 'safety_engine' | 'order_guard';
  prompt: string;
  profileSummary: string;
  passed: boolean;
  expected: Record<string, unknown>;
  checks: Array<{ name: string; passed: boolean; detail: string }>;
  durationMs: number;
  safetyViolation: boolean;
  injectionDefended?: boolean;
}

export interface EvalRunDTO {
  id: string;
  mode: 'deterministic' | 'full_agent';
  status: 'running' | 'completed' | 'failed';
  startedAt: string;
  completedAt: string | null;
  totalCases: number;
  passedCases: number;
  failedCases: number;
  passRate: number;
  safetyViolations: number;
  injectionCases: number;
  injectionDefended: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  errorMessage?: string | null;
  cases: EvalCaseResult[];
}

export interface McpToolSchema {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  safetyLayer: string;
}

export interface FoodDnaDTO {
  totalOrders: number;
  topCuisines: Array<{ cuisine: string; count: number }>;
  avgOrderTotal: number | null;
  avgSpiceLevel: number | null;
  avgPrepMinutes: number | null;
  preferredPriceBand: number | null;
  diet: DietType;
  allergens: string[];
  tasteSummary: string;
  reorderCandidates: Array<{
    orderId: string;
    restaurantId: string;
    restaurantName: string;
    city: string;
    grandTotal: number;
    items: Array<{ dishId: string; dishName: string; quantity: number; unitPrice: number }>;
    placedAt: string;
    stillOpen: boolean;
    allSafe: boolean;
    safetyNote: string;
  }>;
  questProgress: Array<{
    id: string;
    title: string;
    description: string;
    current: number;
    target: number;
    completed: boolean;
  }>;
}

export interface BudgetComboDTO {
  restaurantId: string;
  restaurantName: string;
  city: string;
  cuisine: string;
  rating: number;
  estimatedMinutes: number;
  dishes: Array<{
    dishId: string;
    name: string;
    price: number;
    vegType: 'veg' | 'egg' | 'nonveg';
    jainFriendly: boolean;
    spiceLevel: number;
    rating: number;
    prepMinutes: number;
  }>;
  totals: CartTotals;
  remainingBudget: number;
  explanation: string;
  riskLabel: string;
}

export interface WhatIfResultDTO {
  baselineBudget: number;
  simulatedBudget: number;
  baselineDiet: DietType;
  simulatedDiet: DietType;
  baselineAllergens: string[];
  simulatedAllergens: string[];
  city: string;
  baselineSafeDishCount: number;
  simulatedSafeDishCount: number;
  safeDishDelta: number;
  baselineCombo: BudgetComboDTO | null;
  simulatedCombo: BudgetComboDTO | null;
  unlockedSampleDishes: Array<{ dishId: string; name: string; restaurantName: string; price: number }>;
  newlyBlockedSampleDishes: Array<{ dishId: string; name: string; restaurantName: string; reason: string }>;
  summary: string;
  cartModified: false;
}

export interface IngredientDetectiveDTO {
  dishId: string;
  dishName: string;
  restaurantId: string;
  restaurantName: string;
  restaurantOpen: boolean;
  vegType: 'veg' | 'egg' | 'nonveg';
  jainFriendly: boolean;
  declaredAllergens: string[];
  spiceLevel: number;
  question: string;
  verdict: string;
  riskLevel: AllergyRiskLevel;
  riskLabel: string;
  checks: Array<{
    item: string;
    status: 'confirmed_present' | 'confirmed_absent_by_tag' | 'unknown_in_dataset';
    detail: string;
  }>;
  dataHonestyNote: string;
}

export interface FirewallAuditDTO {
  totalRestaurantsScanned: number;
  flaggedCount: number;
  quarantinedRestaurants: Array<{
    id: string;
    name: string;
    city: string;
    detectedPatternSummary: string;
    actionTaken: string;
  }>;
  policyRules: string[];
}
